/**
 * @jest-environment jsdom
 */

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { act, renderHook, waitFor } from "@testing-library/react";
import React from "react";
import { PlatformProvider } from "../platform";
import type { PlatformAdapter } from "../platform";
import { createPlatformAdapter } from "../../test/platformTestAdapter";
import {
  databaseLoaderInternals,
  EMBEDDINGS_DATABASE_URL,
  refreshDatabasePair,
  SEARCH_DATABASE_URL,
  useDatabase,
  useEmbeddingsDatabase,
} from "./useDatabase";

jest.mock("@sqlite.org/sqlite-wasm", () => ({
  __esModule: true,
  default: jest.fn(),
}));

const fakeSqlite3 = {
  version: { libVersion: "mock" },
  wasm: { allocFromTypedArray: jest.fn().mockReturnValue(1) },
  oo1: {
    DB: jest.fn().mockImplementation(() => ({
      pointer: 1,
      checkRc: jest.fn(),
      close: jest.fn(),
    })),
  },
  capi: {
    sqlite3_deserialize: jest.fn().mockReturnValue(0),
    SQLITE_DESERIALIZE_FREEONCLOSE: 1,
  },
};

const okFetchResponse = () => ({
  ok: true,
  status: 200,
  body: null,
  headers: { get: () => null },
  arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(0)),
});

const failFetchResponse = () => ({
  ok: false,
  status: 503,
  statusText: "Service Unavailable",
  body: null,
  headers: { get: () => null },
});

describe("useDatabase", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    databaseLoaderInternals.resetForTesting();
    (sqlite3InitModule as jest.Mock).mockResolvedValue(fakeSqlite3);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("exposes an error when database fails to load", async () => {
    global.fetch = jest.fn().mockResolvedValue(failFetchResponse()) as typeof fetch;

    const { result } = renderHook(() => useDatabase());

    await waitFor(() => {
      expect(result.current[3]).toBeInstanceOf(Error);
    });

    expect(result.current[0]).toBeNull();
    expect(result.current[3]?.message).toBe("Failed to initialise SQLite");
  });

  it("resets error and retries when retry is called", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(failFetchResponse())
      .mockResolvedValueOnce(okFetchResponse());
    global.fetch = fetchMock as typeof fetch;

    const { result } = renderHook(() => useDatabase());

    await waitFor(() => {
      expect(result.current[3]).toBeInstanceOf(Error);
    });

    act(() => {
      result.current[4]();
    });

    await waitFor(() => {
      expect(result.current[0]).not.toBeNull();
    });

    expect(result.current[3]).toBeNull();
  });

  it("force refreshes the database with a no-store request", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(okFetchResponse())
      .mockResolvedValueOnce(okFetchResponse());
    global.fetch = fetchMock as typeof fetch;

    const { result } = renderHook(() => useDatabase());

    await waitFor(() => {
      expect(result.current[0]).not.toBeNull();
    });

    act(() => {
      result.current[4](true);
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/search.sqlite",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/search.sqlite",
      expect.objectContaining({
        cache: "no-store",
      }),
    );
  });

  it("keeps a replaced database alive until its last mounted reader moves on", async () => {
    global.fetch = jest.fn().mockResolvedValue(okFetchResponse()) as typeof fetch;
    const first = renderHook(() => useDatabase());
    const second = renderHook<ReturnType<typeof useDatabase>, ReturnType<typeof useDatabase>[0]>(
      (replacement) => useDatabase(replacement),
      { initialProps: null },
    );
    await waitFor(() => expect(second.result.current[0]).not.toBeNull());
    const old = second.result.current[0] as unknown as { close: jest.Mock };
    const next = await refreshDatabasePair(SEARCH_DATABASE_URL, EMBEDDINGS_DATABASE_URL, false);
    second.rerender(next.database);
    expect(second.result.current[0]).toBe(next.database);
    expect(first.result.current[0]).toBe(old);
    expect(old.close).not.toHaveBeenCalled();
    first.unmount();
    expect(old.close).toHaveBeenCalledTimes(1);
  });

  it("does not initialise the embeddings database while disabled", () => {
    global.fetch = jest.fn() as typeof fetch;
    const { result } = renderHook(() => useEmbeddingsDatabase(false));
    expect(result.current).toEqual([null, 0, { loaded: 0, total: 0 }, null, expect.any(Function)]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("loads the embeddings database by default with the main URL as fallback", async () => {
    global.fetch = jest.fn().mockResolvedValue(okFetchResponse()) as typeof fetch;
    const { result } = renderHook(() => useEmbeddingsDatabase());
    await waitFor(() => expect(result.current[0]).not.toBeNull());
    expect(global.fetch).toHaveBeenCalledWith(
      EMBEDDINGS_DATABASE_URL,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(SEARCH_DATABASE_URL).toBe("/search.sqlite");
  });

  it("loads renderer-provided database URLs", async () => {
    global.fetch = jest.fn().mockResolvedValue(okFetchResponse()) as typeof fetch;
    const adapter: PlatformAdapter = createPlatformAdapter({
      Link: React.forwardRef(({ children, ...props }, ref) => (
        <a {...props} ref={ref}>
          {children}
        </a>
      )),
      Head: ({ children }) => children,
      navigation: {
        ready: true,
        searchParams: new URLSearchParams(),
        getSearchParam: () => null,
        hasSearchParam: () => false,
        replaceSearchParams: () => {},
        subscribeAfterNavigation: () => () => {},
      },
      publicConfig: {
        siteOrigin: "https://renderer.example.com",
        searchDatabaseUrl: "/renderer-search.sqlite",
        searchEmbeddingsDatabaseUrl: "/renderer-embeddings.sqlite",
      },
    });
    const wrapper = ({ children }: React.PropsWithChildren) => (
      <PlatformProvider value={adapter}>{children}</PlatformProvider>
    );

    const { result } = renderHook(() => useEmbeddingsDatabase(), { wrapper });

    await waitFor(() => expect(result.current[0]).not.toBeNull());
    expect(global.fetch).toHaveBeenCalledWith(
      "/renderer-embeddings.sqlite",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it.each(["resolve", "reject"])("ignores a late database %s after unmount", async (outcome) => {
    let settle!: (value?: unknown) => void;
    const pending = new Promise((resolve, reject) => {
      settle = outcome === "resolve" ? resolve : reject;
    });
    global.fetch = jest.fn().mockReturnValue(pending) as typeof fetch;
    const view = renderHook(() => useDatabase());
    view.unmount();
    await act(async () => {
      settle(outcome === "resolve" ? okFetchResponse() : new Error("late network failure"));
      try {
        await pending;
      } catch {}
      await Promise.resolve();
      await Promise.resolve();
    });
  });
});
