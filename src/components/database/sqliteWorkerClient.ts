import type { Database } from "@sqlite.org/sqlite-wasm";
import { registerDatabaseExecutor } from "./databaseExecution";
import type { DatabaseRequest, DatabaseResponse } from "./sqliteWorkerProtocol";

// Synchronous compatibility probes only need the schema array. Keeping the
// probe outside the message handler avoids capturing its event or worker.
const schemaProbe =
  (columns: string[]) =>
  ({ sql, callback }: { sql: string; callback: (row: unknown[]) => void }) => {
    const column =
      /^SELECT 1 FROM pragma_table_info\('metadata'\) WHERE name = '([^']+)' LIMIT 1$/.exec(
        sql,
      )?.[1];
    if (!column) throw new Error("Synchronous queries are unavailable on a worker database");
    if (columns.includes(column)) callback([1]);
  };

/** One worker owns one immutable database generation; only rows cross the port. */
export const openWorkerDatabase = (
  url: string,
  fallbackUrl?: string,
  onProgress?: (percent: number, details: { loaded: number; total: number }) => void,
  forceRefresh = false,
  // Called once if the worker dies after the handle was handed out: every later
  // query on it rejects, so whoever cached it must let it go.
  onDead?: (database: Database) => void,
): Promise<Database> =>
  new Promise((resolve, reject) => {
    let worker: Worker | null = new Worker(new URL("./sqlite.worker.ts", import.meta.url));
    let listeners: AbortController | null = new AbortController();
    const listenerOptions = { signal: listeners.signal };
    let nextId = 0;
    let failure: string | null = null;
    let opened: Database | null = null;
    let reportProgress = onProgress;
    const pending = new Map<
      number,
      { resolve: (rows: unknown[][]) => void; reject: (error: Error) => void }
    >();
    const fail = (message: string, notify = true) => {
      if (failure !== null) return;
      failure = message;
      reportProgress = undefined;
      clearTimeout(deadline);
      listeners?.abort(null);
      listeners = null;
      worker?.terminate();
      worker = null;
      if (!opened) reject(new Error(message));
      for (const request of pending.values()) request.reject(new Error(message));
      pending.clear();
      if (opened && notify) onDead?.(opened);
      opened = null;
    };
    // Progress resets an inactivity deadline, allowing large databases to download.
    let deadline: ReturnType<typeof setTimeout>;
    const armDeadline = () => {
      clearTimeout(deadline);
      deadline = setTimeout(() => fail("Database worker stopped responding"), 60_000);
    };
    const send = (request: DatabaseRequest) => worker?.postMessage(request);
    const close = () => fail("Database generation was closed", false);
    const execute = (sql: string, bind: (string | number)[]) =>
      new Promise<unknown[][]>((resolveRows, rejectRows) => {
        if (failure !== null) {
          rejectRows(new Error(failure));
          return;
        }
        const id = ++nextId;
        pending.set(id, { resolve: resolveRows, reject: rejectRows });
        // Only a reply proves the worker is still making progress.
        if (pending.size === 1) armDeadline();
        send({ type: "exec", id, sql, bind });
      });

    armDeadline();
    worker.addEventListener("error", () => fail("Database worker could not load"), listenerOptions);
    worker.addEventListener(
      "messageerror",
      () => fail("Database worker returned an unreadable response"),
      listenerOptions,
    );
    worker.addEventListener(
      "message",
      (event: MessageEvent<DatabaseResponse>) => {
        if (failure !== null) return;
        const response = event.data;
        if (response.type === "progress") {
          armDeadline();
          reportProgress?.(response.percent, response.details);
        } else if (response.type === "ready") {
          clearTimeout(deadline);
          reportProgress = undefined;
          // Application data queries must go through executeDatabase.
          const database = {
            close,
            exec: schemaProbe(response.metadataColumns),
          } as unknown as Database;
          registerDatabaseExecutor(database, execute);
          opened = database;
          resolve(database);
        } else if (response.type === "error" && response.id === undefined) {
          fail(response.message);
        } else if (response.type === "result" || response.type === "error") {
          const request = response.id === undefined ? undefined : pending.get(response.id);
          if (!request) return;
          pending.delete(response.id!);
          if (pending.size === 0) clearTimeout(deadline);
          else armDeadline();
          if (response.type === "error") request.reject(new Error(response.message));
          else request.resolve(response.rows);
        }
      },
      listenerOptions,
    );
    send({ type: "open", url, ...(fallbackUrl ? { fallbackUrl } : {}), forceRefresh });
  });
