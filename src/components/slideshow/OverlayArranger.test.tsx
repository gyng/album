/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import {
  DEFAULT_OVERLAY,
  type OverlayPosition,
  type SlideshowOverlaySettings,
} from "../../util/slideshowOverlay";
import { OverlayArranger } from "./OverlayArranger";

const NAMES: Record<OverlayPosition, string> = {
  "top-left": "Top left",
  top: "Top",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  bottom: "Bottom",
  "bottom-right": "Bottom right",
};

function Arranged(props: { start: Partial<SlideshowOverlaySettings> }) {
  const [overlay, setOverlay] = React.useState({ ...DEFAULT_OVERLAY, ...props.start });
  return (
    <OverlayArranger
      overlay={overlay}
      names={NAMES}
      onChange={(change) => setOverlay((now) => ({ ...now, ...change }))}
    />
  );
}
const names = () =>
  screen.queryAllByRole("button").map((piece) => piece.getAttribute("aria-label"));

describe("OverlayArranger", () => {
  it("offers only what is on the photograph", () => {
    const { container, unmount } = render(<Arranged start={{}} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    render(<Arranged start={{ map: "round", clock: "dial", details: "full" }} />);
    expect(names()).toEqual(["Map, clock: Bottom, 1 of 2", "Details: Bottom, 2 of 2"]);
  });

  it("is worked with the arrow keys, which do not reach the slides", () => {
    const onKey = jest.fn();
    window.addEventListener("keydown", onKey);
    render(<Arranged start={{ clock: "digital", details: "full" }} />);
    const details = screen.getByRole("button", { name: /^Details/ });
    fireEvent.keyDown(details, { key: "ArrowDown" });
    expect(names()).toEqual(["Clock: Bottom, 1 of 2", "Details: Bottom, 2 of 2"]);
    fireEvent.keyDown(details, { key: "ArrowRight" });
    fireEvent.keyDown(details, { key: "ArrowRight" });
    fireEvent.keyDown(details, { key: "ArrowUp" });
    expect(names()).toEqual(["Clock: Bottom", "Details: Top right"]);
    expect(onKey).not.toHaveBeenCalled();
    window.removeEventListener("keydown", onKey);
  });
});
