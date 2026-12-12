import type { Database } from "@sqlite.org/sqlite-wasm";
import { useState, useEffect, useCallback, useReducer, useRef } from "react";
import { publicConfig, usePublicConfig } from "../platform";

export const SEARCH_DATABASE_URL = publicConfig.searchDatabaseUrl;
export const EMBEDDINGS_DATABASE_URL = publicConfig.searchEmbeddingsDatabaseUrl;

type ProgressDetails = {
  loaded: number;
  total: number;
};

type UseDatabaseState = {
  database: Database | null;
  progress: number;
  progressDetails: ProgressDetails;
  error: Error | null;
};

type Action =
  | { type: "load:start" }
  | { type: "load:progress"; percent: number; details: ProgressDetails }
  | { type: "load:success"; database: Database }
  | { type: "load:error"; error: Error };

const initialState: UseDatabaseState = {
  database: null,
  progress: 0,
  progressDetails: {
    loaded: 0,
    total: 0,
  },
  error: null,
};

const reducer = (state: UseDatabaseState, action: Action): UseDatabaseState => {
  switch (action.type) {
    case "load:start":
      return {
        ...state,
        error: null,
        progress: 0,
        progressDetails: { loaded: 0, total: 0 },
      };
    case "load:progress":
      return {
        ...state,
        progress: action.percent,
        progressDetails: action.details,
      };
    case "load:success":
      return {
        ...state,
        database: action.database,
        progress: 100,
        error: null,
      };
    case "load:error":
      return {
        ...state,
        error: action.error,
      };
  }
};

const cachedDatabases = new Map<string, Database>();
const databasePromises = new Map<string, Promise<Database>>();
const activeReaders = new WeakMap<Database, number>();
const deadDatabases = new WeakSet<Database>();

const closeUnusedDatabase = (database: Database): void => {
  if (!activeReaders.has(database) && !Array.from(cachedDatabases.values()).includes(database)) {
    database.close?.();
  }
};

const replaceCachedDatabase = (url: string, database?: Database) => {
  const previous = cachedDatabases.get(url);
  if (database) cachedDatabases.set(url, database);
  else cachedDatabases.delete(url);
  if (previous && previous !== database) closeUnusedDatabase(previous);
};

const retainDatabase = (database: Database): (() => void) => {
  activeReaders.set(database, (activeReaders.get(database) ?? 0) + 1);
  return () => {
    const count = activeReaders.get(database) ?? 0;
    if (count > 1) activeReaders.set(database, count - 1);
    else {
      activeReaders.delete(database);
      closeUnusedDatabase(database);
    }
  };
};

// A handle whose worker died rejects every query. Dropped from the cache, the
// next load opens a fresh worker instead of handing the dead one back until
// the page is reloaded.
const evictDatabase = (database: Database): void => {
  deadDatabases.add(database);
  for (const [url, cached] of cachedDatabases) {
    if (cached !== database) continue;
    cachedDatabases.delete(url);
    databasePromises.delete(url);
  }
};

const fetchWithProgress: typeof import("./sqliteLoader").fetchWithProgress = async (...args) =>
  (await import("./sqliteLoader")).fetchWithProgress(...args);

const initializeSQLite: typeof import("./sqliteLoader").initializeSQLite = async (...args) => {
  if (typeof window !== "undefined" && typeof Worker !== "undefined") {
    const { openWorkerDatabase } = await import("./sqliteWorkerClient");
    const [url, fallbackUrl, onProgress, forceRefresh] = args;
    return openWorkerDatabase(url, fallbackUrl, onProgress, forceRefresh, evictDatabase);
  }
  return (await import("./sqliteLoader")).initializeSQLite(...args);
};

export const databaseLoaderInternals = {
  fetchWithProgress,
  initializeSQLite,
  getDatabase: (
    url: string,
    fallbackUrl?: string,
    setProgress?: (percent: number, details: ProgressDetails) => void,
    forceRefresh?: boolean,
  ) => getDatabase(url, fallbackUrl, setProgress, forceRefresh),
  evictDatabase,
  resetForTesting: () => {
    cachedDatabases.clear();
    databasePromises.clear();
  },
};

const getDatabase = (
  url: string,
  fallbackUrl?: string,
  setProgress?: (percent: number, details: ProgressDetails) => void,
  forceRefresh = false,
): Promise<Database> => {
  const cachedDatabase = cachedDatabases.get(url);
  if (cachedDatabase && !forceRefresh) {
    setProgress?.(100, { loaded: 0, total: 0 });
    return Promise.resolve(cachedDatabase);
  }

  const existingPromise = databasePromises.get(url);
  if (existingPromise && !forceRefresh) {
    return existingPromise;
  }

  if (forceRefresh) {
    databasePromises.delete(url);
  }

  const databasePromise = initializeSQLite(url, fallbackUrl, setProgress, forceRefresh)
    .then((database) => {
      if (databasePromises.get(url) === databasePromise) {
        databasePromises.delete(url);
        replaceCachedDatabase(url, database);
      } else {
        closeUnusedDatabase(database);
      }
      return database;
    })
    .catch((err) => {
      if (databasePromises.get(url) === databasePromise) {
        databasePromises.delete(url);
      }
      throw err;
    });

  databasePromises.set(url, databasePromise);
  return databasePromise;
};

export type DatabasePair = { database: Database; embeddingsDatabase: Database | null };

// A live catalogue is one promotion: never return fresh rows with old vectors.
// Dormant vectors stay lazy, but their cached generation must be invalidated.
export const refreshDatabasePair = async (
  coreUrl: string,
  embeddingsUrl: string,
  includeEmbeddings: boolean,
): Promise<DatabasePair> => {
  const [core, vectors] = await Promise.allSettled([
    initializeSQLite(coreUrl, undefined, undefined, true),
    includeEmbeddings && embeddingsUrl !== coreUrl
      ? initializeSQLite(embeddingsUrl, coreUrl, undefined, true)
      : null,
  ]);
  if (core.status === "rejected") {
    if (vectors.status === "fulfilled" && vectors.value) closeUnusedDatabase(vectors.value);
    throw core.reason;
  }
  if (vectors.status === "rejected") {
    closeUnusedDatabase(core.value);
    throw vectors.reason;
  }
  if (deadDatabases.has(core.value) || (vectors.value && deadDatabases.has(vectors.value))) {
    closeUnusedDatabase(core.value);
    if (vectors.value) closeUnusedDatabase(vectors.value);
    throw new Error("A catalogue database stopped responding during refresh");
  }
  databasePromises.delete(coreUrl);
  databasePromises.delete(embeddingsUrl);
  replaceCachedDatabase(coreUrl, core.value);
  if (embeddingsUrl !== coreUrl) replaceCachedDatabase(embeddingsUrl, vectors.value ?? undefined);
  return {
    database: core.value,
    embeddingsDatabase: includeEmbeddings && embeddingsUrl === coreUrl ? core.value : vectors.value,
  };
};

const useSqliteDatabase = (
  url: string,
  options?: { enabled?: boolean; fallbackUrl?: string; replacement?: Database | null },
): [Database | null, number, ProgressDetails, Error | null, (forceRefresh?: boolean) => void] => {
  const enabled = options?.enabled ?? true;
  const fallbackUrl = options?.fallbackUrl;
  const replacement = options?.replacement ?? null;
  const [{ database, progress, progressDetails, error }, dispatch] = useReducer(
    reducer,
    initialState,
  );
  const [retryCount, setRetryCount] = useState(0);
  const forceRefreshRef = useRef(false);

  const activeDatabase = replacement ?? database;
  useEffect(() => {
    if (activeDatabase) return retainDatabase(activeDatabase);
  }, [activeDatabase]);

  useEffect(() => {
    if (replacement) {
      dispatch({ type: "load:success", database: replacement });
      return;
    }
    if (!enabled) {
      return;
    }

    let isCancelled = false;
    dispatch({ type: "load:start" });

    const forceRefresh = forceRefreshRef.current;
    forceRefreshRef.current = false;

    getDatabase(
      url,
      fallbackUrl,
      (percent, details) => {
        if (isCancelled) {
          return;
        }

        dispatch({ type: "load:progress", percent, details });
      },
      forceRefresh,
    )
      .then(async () => {
        if (isCancelled) return;
        // A catalogue refresh may have superseded this load while it was in flight.
        const current = cachedDatabases.get(url) ?? (await getDatabase(url, fallbackUrl));
        if (!isCancelled) dispatch({ type: "load:success", database: current });
      })
      .catch((err) => {
        if (isCancelled) {
          return;
        }

        console.error("Failed to load database", err);
        dispatch({
          type: "load:error",
          error: err as Error,
        });
      });

    return () => {
      isCancelled = true;
    };
  }, [enabled, fallbackUrl, replacement, retryCount, url]);

  const retry = useCallback((forceRefresh = false) => {
    forceRefreshRef.current = forceRefresh;
    setRetryCount((c) => c + 1);
  }, []);

  return [activeDatabase, progress, progressDetails, error, retry];
};

export const useDatabase = (replacement: Database | null = null) => {
  const { searchDatabaseUrl } = usePublicConfig();
  return useSqliteDatabase(searchDatabaseUrl, { replacement });
};

export const useEmbeddingsDatabase = (enabled = true, replacement: Database | null = null) => {
  const { searchDatabaseUrl, searchEmbeddingsDatabaseUrl } = usePublicConfig();
  return useSqliteDatabase(searchEmbeddingsDatabaseUrl, {
    enabled,
    fallbackUrl: searchDatabaseUrl,
    replacement,
  });
};
