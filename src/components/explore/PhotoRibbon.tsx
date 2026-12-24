import React from "react";
import { useBulkLinkHandlers } from "../platform";

export type RibbonLink = {
  href: string;
  label: string;
  title?: string;
  style: React.CSSProperties;
};

const TOOLTIP_MARGIN_PX = 4;

/**
 * A track with a link for every photograph on it.
 *
 * The links are bare anchors under one set of handlers, and which one is
 * pointed at is this track's own business: there are thousands on the page, and
 * a component and a closure for each was most of what drawing them cost. The
 * tooltip is built once, over the link pointed at, so previews are fetched one
 * at a time.
 */
export const PhotoRibbon = ({
  className,
  linkClassName,
  links,
  tooltipOf,
}: {
  className: string | undefined;
  linkClassName: string | undefined;
  links: readonly RibbonLink[];
  tooltipOf: (index: number) => React.ReactNode;
}) => {
  const bulk = useBulkLinkHandlers();
  const [active, setActive] = React.useState<number | null>(null);
  const anchors = React.useMemo(
    () =>
      links.map((link, index) => (
        <a
          key={index}
          href={link.href}
          className={linkClassName}
          aria-label={link.label}
          {...(link.title ? { title: link.title } : {})}
          style={link.style}
        />
      )),
    [links, linkClassName],
  );
  const point = (event: React.SyntheticEvent<HTMLElement>) => {
    const index = Array.prototype.indexOf.call(event.currentTarget.children, event.target);
    setActive(index >= 0 && index < links.length ? index : null);
  };
  const tooltip = React.useRef<HTMLSpanElement>(null);
  // Centred on its link, a preview at either end of the year hangs off the
  // screen. It is slid back by however much, and its arrow by the opposite.
  React.useLayoutEffect(() => {
    const box = tooltip.current?.firstElementChild?.getBoundingClientRect();
    if (!box) return;
    const room = document.documentElement.clientWidth - TOOLTIP_MARGIN_PX;
    const shift =
      Math.max(0, TOOLTIP_MARGIN_PX - box.left) - Math.max(0, Math.ceil(box.right) - room);
    if (shift) tooltip.current?.style.setProperty("--tooltip-shift", `${shift}px`);
  }, [active, links]);
  const shown = active === null ? undefined : links[active];
  return (
    <div
      className={className}
      {...bulk}
      onMouseOver={(event) => {
        bulk.onMouseOver?.(event);
        point(event);
      }}
      onMouseLeave={() => setActive(null)}
      onFocus={point}
      onBlur={() => setActive(null)}
    >
      {anchors}
      {active !== null && shown ? (
        <span
          key={active}
          ref={tooltip}
          className={linkClassName}
          style={{ ...shown.style, pointerEvents: "none" }}
          aria-hidden="true"
        >
          {tooltipOf(active)}
        </span>
      ) : null}
    </div>
  );
};
