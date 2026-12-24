import React from "react";
import { PlatformContext } from "./context";

/** Whether a click is a plain one, which the application answers itself. */
export const isPlainNavigation = (event: React.MouseEvent, target?: string | null): boolean =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey &&
  (!target || target === "_self");

const linkOf = (event: React.SyntheticEvent): HTMLAnchorElement | null =>
  event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;

/**
 * `BulkLink`'s navigation for a whole container of plain anchors, as one set of
 * handlers on the container. A link per photograph is thousands of components
 * and closures otherwise, which was most of what building Explore cost.
 */
export const useBulkLinkHandlers = (): Pick<
  React.DOMAttributes<HTMLElement>,
  "onMouseOver" | "onTouchStart" | "onClick"
> => {
  const navigation = React.useContext(PlatformContext)?.bulkNavigation;
  return React.useMemo(() => {
    if (!navigation) return {};
    const prefetch = (event: React.SyntheticEvent) => {
      const href = linkOf(event)?.getAttribute("href");
      if (href) navigation.prefetch(href);
    };
    return {
      onMouseOver: prefetch,
      onTouchStart: prefetch,
      onClick: (event: React.MouseEvent) => {
        const link = linkOf(event);
        const href = link?.getAttribute("href");
        if (!href || !isPlainNavigation(event, link?.target)) return;
        event.preventDefault();
        navigation.push(href);
      },
    };
  }, [navigation]);
};
