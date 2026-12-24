import Head from "next/head";
import NextLink from "next/link";
import Router, { useRouter } from "next/router";
import React from "react";
import { isPlainNavigation } from "../bulkLinks";
import { PlatformProvider } from "../context";
import type { PlatformAdapter, PlatformHead, PlatformLink } from "../types";
import { holdScroll } from "../../../util/holdScroll";
import { queryToSearchParams, splitHref } from "../urlSearchParams";
import { nextClientComponents } from "./nextClientComponents";
import { getSiteOrigin } from "../../../lib/seo";

const EMPTY_QUERY = {};

const NextAppLink: PlatformLink = React.forwardRef(function NextAppLink(
  { onMouseEnter, onTouchStart, onClick, ...rest },
  ref,
) {
  // Next's LinkProps types these handlers without `| undefined`, so omit them
  // when absent rather than forwarding an explicit undefined (exactOptionalPropertyTypes).
  return (
    <NextLink
      {...rest}
      {...(onMouseEnter ? { onMouseEnter } : {})}
      {...(onTouchStart ? { onTouchStart } : {})}
      {...(onClick ? { onClick } : {})}
      ref={ref}
    />
  );
});

const bulkNavigation: NonNullable<PlatformAdapter["bulkNavigation"]> = {
  push: (href) => void Router.push(href),
  // The router skips this in development, and a failed prefetch costs nothing.
  prefetch: (href) => void Router.prefetch(href).catch(() => {}),
};

/** An anchor that navigates like `NextAppLink` without its observer, URL parsing
 * and effects, which charts holding a link per photograph pay thousands of
 * times over. It prefetches on hover only, never for being in view. */
export const NextBulkLink: PlatformLink = React.forwardRef(function NextBulkLink(
  { href, children, onClick, onMouseEnter, onTouchStart, ...rest },
  ref,
) {
  const prefetch = () => bulkNavigation.prefetch(href);
  return (
    <a
      {...rest}
      ref={ref}
      href={href}
      onMouseEnter={(event) => {
        prefetch();
        onMouseEnter?.(event);
      }}
      onTouchStart={(event) => {
        prefetch();
        onTouchStart?.(event);
      }}
      onClick={(event) => {
        onClick?.(event);
        if (!isPlainNavigation(event, rest.target)) return;
        event.preventDefault();
        bulkNavigation.push(href);
      }}
    >
      {children}
    </a>
  );
});

/** Where Next's scroll restoration left the reader on a history entry. */
const savedScrollTop = (key: unknown): number => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`__next_scroll_${String(key)}`) ?? "null");
    return typeof saved?.y === "number" ? saved.y : 0;
  } catch {
    return 0;
  }
};

/** Next restores the position once, before a page's late data has arrived. */
const useHeldScrollRestoration = (
  // Absent where a router is stood in for, and there is no history there either.
  events: ReturnType<typeof useRouter>["events"] | undefined,
) => {
  React.useEffect(() => {
    if (!events) return;
    let returningTo: unknown = null;
    let release = () => {};
    // Not a popstate listener: the router can finish a return to a page it still
    // holds before a later listener has run. The singleton, because useRouter's
    // functions are new for every navigation and would restart this effect.
    Router.beforePopState((state) => {
      returningTo = (state as { key?: unknown }).key ?? null;
      return true;
    });
    const onStart = () => release();
    const onComplete = () => {
      // A link followed before the return finished is not a return.
      const top =
        returningTo !== null && window.history.state?.key === returningTo
          ? savedScrollTop(returningTo)
          : 0;
      returningTo = null;
      release();
      if (top > 0) release = holdScroll(top);
    };
    events.on("routeChangeStart", onStart);
    events.on("routeChangeComplete", onComplete);
    return () => {
      release();
      Router.beforePopState(() => true);
      events.off("routeChangeStart", onStart);
      events.off("routeChangeComplete", onComplete);
    };
  }, [events]);
};

const NextDocumentHead: PlatformHead = ({ children }) => <Head>{children}</Head>;
export const NextPlatformProvider = ({ children }: React.PropsWithChildren): React.ReactElement => {
  const { asPath, events, isReady, pathname, query, replace } = useRouter();
  useHeldScrollRestoration(events);
  const routePathname = typeof pathname === "string" && pathname ? pathname : "/";
  const routeQuery = query ?? EMPTY_QUERY;
  const hasConcretePath = typeof asPath === "string" && asPath.length > 0;
  const querySearchParams = React.useMemo(
    () => queryToSearchParams(routeQuery, routePathname),
    [routePathname, routeQuery],
  );
  const pathSearchParams = React.useMemo(
    () => (hasConcretePath ? new URLSearchParams(splitHref(asPath).search) : null),
    [asPath, hasConcretePath],
  );
  const searchParams = pathSearchParams ?? querySearchParams;
  const getSearchParam = React.useCallback(
    (name: string) => {
      const values = searchParams.getAll(name);
      // invariant: length check guarantees the single value is present
      return values.length === 1 ? values[0]! : null;
    },
    [searchParams],
  );
  const hasSearchParam = React.useCallback(
    (name: string) => searchParams.has(name),
    [searchParams],
  );
  const replaceSearchParams = React.useCallback(
    (next: URLSearchParams) => {
      const current = splitHref(hasConcretePath ? asPath : routePathname);
      const nextSearch = next.toString();
      const nextHref = `${current.path}${nextSearch ? `?${nextSearch}` : ""}${current.hash}`;
      void replace(nextHref, undefined, { shallow: true });
    },
    [asPath, hasConcretePath, replace, routePathname],
  );
  const subscribeAfterNavigation = React.useCallback(
    (callback: () => void) => {
      events.on("routeChangeComplete", callback);
      return () => events.off("routeChangeComplete", callback);
    },
    [events],
  );
  const platform = React.useMemo<PlatformAdapter>(
    () => ({
      Link: NextAppLink,
      BulkLink: NextBulkLink,
      bulkNavigation,
      Head: NextDocumentHead,
      publicConfig: {
        siteOrigin: getSiteOrigin(process.env.NEXT_PUBLIC_SITE_URL),
        searchDatabaseUrl: process.env.NEXT_PUBLIC_SEARCH_DATABASE_URL ?? "/search.sqlite",
        searchEmbeddingsDatabaseUrl:
          process.env.NEXT_PUBLIC_SEARCH_EMBEDDINGS_DATABASE_URL ?? "/search-embeddings.sqlite",
      },
      clientComponents: nextClientComponents,
      navigation: {
        ready: isReady,
        searchParams,
        getSearchParam,
        hasSearchParam,
        replaceSearchParams,
        subscribeAfterNavigation,
      },
    }),
    [
      getSearchParam,
      hasSearchParam,
      isReady,
      replaceSearchParams,
      searchParams,
      subscribeAfterNavigation,
    ],
  );

  return <PlatformProvider value={platform}>{children}</PlatformProvider>;
};
