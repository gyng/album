import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

jest.mock("@sqlite.org/sqlite-wasm", () => ({
  __esModule: true,
  default: jest.fn(),
}));

import { databaseLoaderInternals, refreshDatabasePair } from "./useDatabase";

describe("fetchWithProgress", () => {
  const originalFetch = global.fetch;
  const originalResponse = global.Response;
  const originalReadableStream = global.ReadableStream;

  class MockReadableStream {
    private queue: Uint8Array[] = [];
    private waiters: Array<(result: { done: boolean; value?: Uint8Array }) => void> = [];
    private closed = false;

    constructor({
      start,
    }: {
      start: (controller: { enqueue: (chunk: Uint8Array) => void; close: () => void }) => void;
    }) {
      start({
        enqueue: (chunk) => {
          const waiter = this.waiters.shift();
          if (waiter) {
            waiter({ done: false, value: chunk });
            return;
          }

          this.queue.push(chunk);
        },
        close: () => {
          this.closed = true;
          while (this.waiters.length > 0) {
            const waiter = this.waiters.shift();
            waiter?.({ done: true });
          }
        },
      });
    }

    getReader() {
      return {
        read: async () => {
          if (this.queue.length > 0) {
            return { done: false, value: this.queue.shift() };
          }

          if (this.closed) {
            return { done: true, value: undefined };
          }

          return await new Promise<{ done: boolean; value?: Uint8Array }>((resolve) => {
            this.waiters.push(resolve);
          });
        },
      };
    }
  }

  class MockResponse {
    body: {
      getReader: () => { read: () => Promise<{ done: boolean; value?: Uint8Array }> };
    } | null;
    headers: { get: (name: string) => string | null };
    ok: boolean;
    status: number;
    statusText: string;

    constructor(
      body: {
        getReader: () => { read: () => Promise<{ done: boolean; value?: Uint8Array }> };
      } | null,
      init: { status?: number; statusText?: string; headers?: Record<string, string> } = {},
    ) {
      this.body = body;
      this.status = init.status ?? 200;
      this.statusText = init.statusText ?? "OK";
      this.ok = this.status >= 200 && this.status < 300;

      const headerMap = new Map(
        Object.entries(init.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
      );
      this.headers = {
        get: (name: string) => headerMap.get(name.toLowerCase()) ?? null,
      };
    }

    async arrayBuffer() {
      if (!this.body) {
        return new ArrayBuffer(0);
      }

      const reader = this.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        if (!value) {
          continue;
        }

        chunks.push(value);
        total += value.byteLength;
      }

      const combined = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }

      return combined.buffer;
    }
  }

  afterEach(() => {
    global.fetch = originalFetch;
    global.Response = originalResponse;
    global.ReadableStream = originalReadableStream;
    jest.restoreAllMocks();
  });

  it("reports ongoing downloads to the worker even without a content length", async () => {
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]));
          controller.enqueue(new Uint8Array([3]));
          controller.close();
        },
      }),
    );
    const fetchMock = jest.fn().mockResolvedValue(response);
    global.fetch = fetchMock as typeof fetch;
    const onProgress = jest.fn();

    const result = await databaseLoaderInternals.fetchWithProgress("/search.sqlite", onProgress);

    expect(fetchMock).toHaveBeenCalledWith("/search.sqlite");
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(onProgress).toHaveBeenCalledWith(0, { loaded: 2, total: 0 });
    expect(onProgress).toHaveBeenLastCalledWith(0, { loaded: 3, total: 0 });
  });

  it("reports loaded and total bytes when content-length is available", async () => {
    global.ReadableStream = MockReadableStream as unknown as typeof ReadableStream;
    global.Response = MockResponse as unknown as typeof Response;

    const chunks = [new Uint8Array([97, 98, 99]), new Uint8Array([100, 101, 102, 103])];
    const response = {
      ok: true,
      body: {
        getReader() {
          let index = 0;
          return {
            read: async () => {
              if (index >= chunks.length) {
                return { done: true, value: undefined };
              }

              const value = chunks[index];
              index += 1;
              return { done: false, value };
            },
          };
        },
      },
      headers: {
        get: jest.fn((name: string) => (name.toLowerCase() === "content-length" ? "7" : null)),
      },
      status: 200,
      statusText: "OK",
    } as any;

    const fetchMock = jest.fn().mockResolvedValue(response);
    global.fetch = fetchMock as typeof fetch;
    const onProgress = jest.fn();

    const result = await databaseLoaderInternals.fetchWithProgress("/search.sqlite", onProgress);

    await result.arrayBuffer();

    expect(fetchMock).toHaveBeenCalledWith("/search.sqlite");
    expect(onProgress).toHaveBeenNthCalledWith(1, expect.any(Number), {
      loaded: 3,
      total: 7,
    });
    expect(onProgress).toHaveBeenNthCalledWith(2, 100, {
      loaded: 7,
      total: 7,
    });
  });

  it("surfaces a mid-download reader failure", async () => {
    const failure = new Error("connection reset");
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: { getReader: () => ({ read: () => Promise.reject(failure) }) },
      headers: { get: () => "10" },
    }) as typeof fetch;

    const response = await databaseLoaderInternals.fetchWithProgress("/search.sqlite", jest.fn());
    await expect(response.arrayBuffer()).rejects.toBe(failure);
  });
});

describe("initializeSQLite", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("throws 'Failed to initialise SQLite' when loadRemoteDatabase rejects", async () => {
    (sqlite3InitModule as jest.Mock).mockResolvedValue({
      version: { libVersion: "mock" },
    });

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      body: null,
      headers: { get: () => null },
    }) as typeof fetch;

    await expect(databaseLoaderInternals.initializeSQLite("/search.sqlite")).rejects.toThrow(
      "Failed to initialise SQLite",
    );
  });

  it("falls back to the main database when the embeddings database is missing", async () => {
    (sqlite3InitModule as jest.Mock).mockResolvedValue({
      ...({
        version: { libVersion: "mock" },
      } as object),
      version: { libVersion: "mock" },
      wasm: { allocFromTypedArray: jest.fn().mockReturnValue(1) },
      oo1: {
        DB: jest.fn().mockImplementation(() => ({
          pointer: 1,
          checkRc: jest.fn(),
        })),
      },
      capi: {
        sqlite3_deserialize: jest.fn().mockReturnValue(0),
        SQLITE_DESERIALIZE_FREEONCLOSE: 1,
      },
    });

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: "Not Found",
        body: null,
        headers: { get: () => null },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: null,
        headers: { get: () => null },
        arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(0)),
      }) as typeof fetch;

    await expect(
      databaseLoaderInternals.initializeSQLite("/search-embeddings.sqlite", "/search.sqlite"),
    ).resolves.toBeTruthy();

    expect(global.fetch).toHaveBeenNthCalledWith(
      1,
      "/search-embeddings.sqlite",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(global.fetch).toHaveBeenNthCalledWith(
      2,
      "/search.sqlite",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("fails cleanly when SQLite cannot provide a database pointer", async () => {
    (sqlite3InitModule as jest.Mock).mockResolvedValue({
      version: { libVersion: "mock" },
      wasm: { allocFromTypedArray: jest.fn().mockReturnValue(1) },
      oo1: { DB: jest.fn(() => ({ pointer: 0 })) },
      capi: { SQLITE_DESERIALIZE_FREEONCLOSE: 1 },
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: null,
      headers: { get: () => null },
      arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(0)),
    }) as typeof fetch;

    await expect(databaseLoaderInternals.initializeSQLite("/pointerless.sqlite")).rejects.toThrow(
      "Failed to initialise SQLite",
    );
  });

  it("normalises a non-Error module initialisation failure", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    (sqlite3InitModule as jest.Mock).mockRejectedValue("module unavailable");

    await expect(databaseLoaderInternals.initializeSQLite("/search.sqlite")).rejects.toThrow(
      "Failed to initialise SQLite",
    );
    expect(error).toHaveBeenCalledWith("Initialization error:", "module unavailable");
  });
});

describe("database cache", () => {
  const originalFetch = global.fetch;
  const closeOf = (database: unknown) => (database as { close: jest.Mock }).close;
  const sqlite = {
    version: { libVersion: "mock" },
    wasm: { allocFromTypedArray: jest.fn().mockReturnValue(1) },
    oo1: { DB: jest.fn(() => ({ pointer: 1, checkRc: jest.fn(), close: jest.fn() })) },
    capi: { sqlite3_deserialize: jest.fn(() => 0), SQLITE_DESERIALIZE_FREEONCLOSE: 1 },
  };

  beforeEach(() => {
    databaseLoaderInternals.resetForTesting();
    (sqlite3InitModule as jest.Mock).mockReset().mockResolvedValue(sqlite);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      body: null,
      headers: { get: () => null },
      arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(0)),
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("does not recache an old load that completes after a forced refresh", async () => {
    let finishOld!: (value: typeof sqlite) => void;
    (sqlite3InitModule as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOld = resolve;
        }),
    );
    const old = databaseLoaderInternals.getDatabase("/race.sqlite");
    const refreshed = await databaseLoaderInternals.getDatabase(
      "/race.sqlite",
      undefined,
      undefined,
      true,
    );
    finishOld(sqlite);
    expect(await old).not.toBe(refreshed);
    await expect(databaseLoaderInternals.getDatabase("/race.sqlite")).resolves.toBe(refreshed);
  });

  it("does not evict a newer in-flight refresh when the older load rejects", async () => {
    let failOld!: (error: Error) => void;
    let finishNew!: (value: typeof sqlite) => void;
    (sqlite3InitModule as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            failOld = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishNew = resolve;
          }),
      );
    const old = databaseLoaderInternals.getDatabase("/race.sqlite");
    const failed = expect(old).rejects.toThrow();
    const refreshed = databaseLoaderInternals.getDatabase(
      "/race.sqlite",
      undefined,
      undefined,
      true,
    );
    // Loading the WASM module is lazy; wait until both initialisations start.
    while (!failOld || !finishNew) await Promise.resolve();
    failOld(new Error("old download failed"));
    await failed;
    const concurrent = databaseLoaderInternals.getDatabase("/race.sqlite");
    finishNew(sqlite);
    expect(concurrent).toBe(refreshed);
    await refreshed;
  });

  it("coalesces in-flight loads and serves the completed database from cache", async () => {
    const first = databaseLoaderInternals.getDatabase("/cached.sqlite");
    const second = databaseLoaderInternals.getDatabase("/cached.sqlite");
    expect(second).toBe(first);
    const database = await first;
    expect(global.fetch).toHaveBeenCalledTimes(1);

    const progress = jest.fn();
    await expect(
      databaseLoaderInternals.getDatabase("/cached.sqlite", undefined, progress),
    ).resolves.toBe(database);
    expect(progress).toHaveBeenCalledWith(100, { loaded: 0, total: 0 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  // A dead worker's handle rejects every query; left in the cache it was
  // handed back until a full reload.
  it("reloads a database whose handle was evicted as dead", async () => {
    const database = await databaseLoaderInternals.getDatabase("/dead.sqlite");
    databaseLoaderInternals.evictDatabase(database);
    const reloaded = await databaseLoaderInternals.getDatabase("/dead.sqlite");
    expect(reloaded).not.toBe(database);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("promotes a refreshed catalogue only after both core and vectors finish", async () => {
    let finishVectors!: (value: typeof sqlite) => void;
    (sqlite3InitModule as jest.Mock).mockResolvedValueOnce(sqlite).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishVectors = resolve;
        }),
    );
    const promoted = jest.fn();
    const pair = refreshDatabasePair("/core.sqlite", "/vectors.sqlite", true).then(promoted);
    await Promise.resolve();
    await Promise.resolve();
    expect(promoted).not.toHaveBeenCalled();
    finishVectors(sqlite);
    await pair;
    expect(promoted).toHaveBeenCalledWith({
      database: expect.any(Object),
      embeddingsDatabase: expect.any(Object),
    });
    expect(global.fetch).toHaveBeenCalledWith(
      "/core.sqlite",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(global.fetch).toHaveBeenCalledWith(
      "/vectors.sqlite",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("invalidates dormant vectors so enabling them after a catalogue update loads fresh data", async () => {
    const old = await databaseLoaderInternals.getDatabase("/vectors.sqlite");
    await refreshDatabasePair("/core.sqlite", "/vectors.sqlite", false);
    expect(closeOf(old)).toHaveBeenCalledTimes(1);
    expect(await databaseLoaderInternals.getDatabase("/vectors.sqlite")).not.toBe(old);
  });

  it("closes a partial refresh and keeps the last working pair after a failed update", async () => {
    const first = await refreshDatabasePair("/core.sqlite", "/vectors.sqlite", true);
    const stagedClose = jest.fn();
    sqlite.oo1.DB.mockImplementationOnce(() => ({
      pointer: 1,
      checkRc: jest.fn(),
      close: stagedClose,
    }));
    (global.fetch as jest.Mock).mockImplementation(async (url: string) =>
      url === "/vectors.sqlite"
        ? { ok: false, status: 503 }
        : { ok: true, body: null, arrayBuffer: async () => new ArrayBuffer(0) },
    );
    await expect(refreshDatabasePair("/core.sqlite", "/vectors.sqlite", true)).rejects.toThrow();
    expect(stagedClose).toHaveBeenCalledTimes(1);
    expect(closeOf(first.database)).not.toHaveBeenCalled();
    expect(closeOf(first.embeddingsDatabase)).not.toHaveBeenCalled();
    await expect(databaseLoaderInternals.getDatabase("/core.sqlite")).resolves.toBe(first.database);
    await expect(databaseLoaderInternals.getDatabase("/vectors.sqlite")).resolves.toBe(
      first.embeddingsDatabase,
    );
  });

  it("evicts a failed promise so a retry refetches", async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: "Broken",
        body: null,
        headers: { get: () => null },
      })
      .mockResolvedValueOnce({
        ok: true,
        body: null,
        headers: { get: () => null },
        arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(0)),
      });
    await expect(databaseLoaderInternals.getDatabase("/retry.sqlite")).rejects.toThrow();
    await expect(databaseLoaderInternals.getDatabase("/retry.sqlite")).resolves.toBeTruthy();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});
