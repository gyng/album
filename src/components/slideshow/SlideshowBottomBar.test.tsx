/**
 * @jest-environment jsdom
 */

import { act, render, screen } from "@testing-library/react";
import type { RandomPhotoRow } from "../search/api";
import { extractRowCoords, extractRowDate } from "../../util/extractExifFromDb";
import {
  describeRemix,
  getRemixSwatchRgb,
  getTimeAffinityScore,
} from "../../util/slideshowAmbient";
import { getRelativeTimeString } from "../../util/time";
import type { SlideshowOverlaySettings } from "../../util/slideshowOverlay";
import { SlideshowBottomBar } from "./SlideshowBottomBar";

const mapProps = jest.fn();
jest.mock("../MapDeferred", () => ({
  MapDeferred: (props: unknown) => {
    mapProps(props);
    return <div data-testid="slide-map" />;
  },
}));
jest.mock("../../util/extractExifFromDb", () => ({
  extractRowDate: jest.fn(({ exif }: { exif: string }) =>
    exif.includes("date") ? new Date(2024, 0, 2, 10, 0, 0) : null,
  ),
  extractRowRelativeTimestamp: jest.fn(({ exif }: { exif: string }) =>
    exif.includes("date") ? Date.UTC(2024, 0, 2, 2, 0, 0) : null,
  ),
  extractRowCoords: jest.fn(({ exif }: { exif: string }) =>
    exif.includes("coords1") ? [1, 103] : exif.includes("coords2") ? [2, 104] : null,
  ),
}));
jest.mock("../../util/time", () => ({
  getRelativeTimeString: jest.fn(() => "recently"),
}));
jest.mock("../../util/slideshowAmbient", () => ({
  describeRemix: jest.fn(),
  getRemixSwatchRgb: jest.fn(),
  getTimeAffinityScore: jest.fn(() => 0.876),
}));

const extractDate = jest.mocked(extractRowDate);
const extractGps = jest.mocked(extractRowCoords);
const describeRemixMock = jest.mocked(describeRemix);
const swatch = jest.mocked(getRemixSwatchRgb);
const affinity = jest.mocked(getTimeAffinityScore);
const relativeTime = jest.mocked(getRelativeTimeString);

const photo = (path: string, exif: string, geocode = ""): RandomPhotoRow => ({
  path,
  exif,
  geocode,
});

const baseProps = () => ({
  slidePhotos: [photo("one.jpg", "date coords1", "Tokyo\n35.0\nKanto\nJapan")],
  overlay: {
    map: "round",
    mapPosition: "bottom",
    mapStyle: "glass",
    clock: "digital",
    clockPosition: "bottom",
    details: "full",
    detailsPosition: "bottom-left",
    clockFont: "site",
    clockFormat: "colon",
    clockSeconds: "off",
    clockNotches: "all",
    textFont: "site",
    order: "map-details-clock",
  } as SlideshowOverlaySettings,
  timeAware: true,
  remixStrategy: null,
  remixVectorScore: null,
});

describe("SlideshowBottomBar", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2024, 0, 3, 14, 5, 0) });
    jest.clearAllMocks();
    describeRemixMock.mockReturnValue(null);
    swatch.mockReturnValue(null);
    affinity.mockReturnValue(0.876);
    relativeTime.mockReturnValue("recently");
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("renders dated photo details, affinity, clock, and a single-coordinate map", () => {
    const { container } = render(<SlideshowBottomBar {...baseProps()} />);

    expect(screen.getAllByText("Tokyo, Kanto, Japan")).toHaveLength(1);
    expect(screen.getAllByText(/recently · January 2024/)).toHaveLength(1);
    expect(relativeTime).toHaveBeenCalledWith(Date.UTC(2024, 0, 2, 2, 0, 0));
    expect(screen.getAllByText("14:05")).toHaveLength(1);
    expect(screen.getAllByText("Wednesday, 3 January 2024")).toHaveLength(1);
    expect(screen.getAllByText("88% match")).toHaveLength(1);
    expect(screen.getAllByTestId("slide-map")).toHaveLength(1);
    expect(mapProps).toHaveBeenCalledWith(
      expect.objectContaining({
        coordinates: [1, 103],
        attribution: false,
        details: false,
        mapStyle: "trace-glass",
        projection: "vertical-perspective",
        markers: false,
      }),
    );
    expect(container.querySelector('[data-at="bottom-left"]')).toHaveTextContent("Tokyo");
    expect(container.querySelector('[data-at="bottom"]')).toHaveTextContent("14:05");
    expect(affinity).toHaveBeenCalled();
  });

  it("ticks just the relative label for a newly captured photo", () => {
    jest.setSystemTime(Date.UTC(2024, 0, 2, 2, 0, 5));
    render(<SlideshowBottomBar {...baseProps()} />);
    relativeTime.mockReturnValue("six seconds ago");
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getAllByText(/six seconds ago/)).toHaveLength(1);
    expect(extractDate).toHaveBeenCalledTimes(1);
    expect(mapProps).toHaveBeenCalledTimes(1);
  });

  it("keeps derived slide metadata stable across clock-only rerenders", () => {
    const props = baseProps();
    const view = render(<SlideshowBottomBar {...props} />);
    expect(extractDate).toHaveBeenCalledTimes(1);
    expect(extractGps).toHaveBeenCalledTimes(1);

    view.rerender(<SlideshowBottomBar {...props} />);
    expect(relativeTime).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(59000);
    });
    expect(relativeTime).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getAllByText("14:06")).toHaveLength(1);
    expect(extractDate).toHaveBeenCalledTimes(1);
    expect(extractGps).toHaveBeenCalledTimes(1);
    expect(mapProps).toHaveBeenCalledTimes(1);
  });

  it("refreshes coordinates when a new database updates the same path", () => {
    const props = baseProps();
    const view = render(<SlideshowBottomBar {...props} />);
    view.rerender(
      <SlideshowBottomBar
        {...props}
        slidePhotos={[{ ...props.slidePhotos[0]!, exif: "coords2" }]}
      />,
    );
    expect(mapProps).toHaveBeenLastCalledWith(expect.objectContaining({ coordinates: [2, 104] }));
  });

  it("uses all located companions for a multi-point map and leaves missing metadata blank", () => {
    const props = baseProps();
    render(
      <SlideshowBottomBar
        {...props}
        slidePhotos={[
          props.slidePhotos[0]!,
          photo("two.jpg", "coords2", ""),
          photo("three.jpg", "date", "1.2\n3.4"),
        ]}
        timeAware={false}
      />,
    );
    expect(mapProps).toHaveBeenCalledWith(
      expect.objectContaining({
        coordinates: [
          [1, 103],
          [2, 104],
        ],
      }),
    );
    expect(screen.queryByText(/% match/)).toBeNull();
  });

  it("mounts the map only while the inset is enabled", () => {
    const props = baseProps();
    const { rerender } = render(
      <SlideshowBottomBar {...props} overlay={{ ...props.overlay, map: "off" }} />,
    );
    expect(screen.queryByTestId("slide-map")).toBeNull();
    rerender(<SlideshowBottomBar {...props} />);
    expect(screen.getAllByTestId("slide-map")).toHaveLength(1);
    rerender(<SlideshowBottomBar {...props} overlay={{ ...props.overlay, map: "off" }} />);
    expect(screen.queryByTestId("slide-map")).toBeNull();
  });

  it("does not create a map when the slide has no coordinates", () => {
    relativeTime.mockReturnValue(null);
    render(<SlideshowBottomBar {...baseProps()} slidePhotos={[photo("plain.jpg", "date", "")]} />);
    expect(screen.queryByTestId("slide-map")).toBeNull();
    expect(screen.getAllByText("January 2024")).toHaveLength(1);
  });

  it("describes a remixed slide with an optional swatch and descriptor", () => {
    describeRemixMock.mockReturnValue("same camera body");
    swatch.mockReturnValue([12, 34, 56]);
    const props = baseProps();
    render(
      <SlideshowBottomBar
        {...props}
        slidePhotos={[props.slidePhotos[0]!, photo("two.jpg", "coords2")]}
        remixStrategy="same-album"
      />,
    );
    expect(screen.getAllByText(/2 photos from this album/)).toHaveLength(1);
    expect(screen.getAllByText(/same camera body/)).toHaveLength(1);
    const remixSwatches = document.querySelectorAll(".remixSwatch");
    expect(remixSwatches).toHaveLength(1);
    expect(remixSwatches[0]).toHaveStyle({ backgroundColor: "rgb(12, 34, 56)" });
  });

  it.each([
    ["similar", -0.5, "0% match"],
    ["similar", 1.5, "100% match"],
    ["juxtapose", -0.5, "100% distance"],
  ] as const)("frames %s vector score %s as %s", (strategy, score, label) => {
    const props = baseProps();
    render(
      <SlideshowBottomBar
        {...props}
        slidePhotos={[props.slidePhotos[0]!, photo("two.jpg", "coords2")]}
        remixStrategy={strategy}
        remixVectorScore={score}
      />,
    );
    expect(screen.getAllByText(new RegExp(label.replace("%", "%")))[0]).toBeInTheDocument();
  });

  it("omits remix chrome without both companions and strategy, or without a vector score", () => {
    const props = baseProps();
    const view = render(<SlideshowBottomBar {...props} remixStrategy="similar" />);
    expect(screen.queryByText(/◫ Remix/)).toBeNull();

    view.rerender(
      <SlideshowBottomBar
        {...props}
        slidePhotos={[props.slidePhotos[0]!, photo("two.jpg", "coords2")]}
        remixStrategy={null}
      />,
    );
    expect(screen.queryByText(/◫ Remix/)).toBeNull();

    view.rerender(
      <SlideshowBottomBar
        {...props}
        slidePhotos={[props.slidePhotos[0]!, photo("two.jpg", "coords2")]}
        remixStrategy="similar"
        remixVectorScore={null}
        timeAware={false}
      />,
    );
    expect(screen.getAllByText(/semantically similar/)).toHaveLength(1);
    expect(screen.queryByText(/% match/)).toBeNull();
  });

  const withOverlay = (change: Partial<SlideshowOverlaySettings>, photos?: RandomPhotoRow[]) => {
    const props = baseProps();
    return render(
      <SlideshowBottomBar
        {...props}
        {...(photos ? { slidePhotos: photos } : {})}
        overlay={{ ...props.overlay, ...change }}
      />,
    );
  };

  it("puts the clock round the map, wherever the map is", () => {
    const { container } = withOverlay({
      clock: "dial",
      clockPosition: "bottom-right",
      mapPosition: "top-right",
    });
    const place = container.querySelector('[data-at="top-right"]');
    expect(place).toContainElement(screen.getByTestId("slide-map"));
    expect(place).toContainElement(screen.getByRole("img", { name: "14:05" }));
    expect(container.querySelector('[data-at="bottom-right"]')).toBeNull();
  });

  it("keeps the dial where it was for a photograph with no place", () => {
    const { container } = withOverlay({ clock: "dial" }, [photo("plain.jpg", "date")]);
    expect(container.querySelector('[data-at="bottom"]')).toContainElement(
      screen.getByRole("img", { name: "14:05" }),
    );
  });

  it("points both hands at the time", () => {
    const { container } = withOverlay({ clock: "analog" });
    expect(container.querySelector('[data-hand="hour"]')).toHaveAttribute(
      "transform",
      "rotate(62.5 100 100)",
    );
    expect(container.querySelector('[data-hand="minute"]')).toHaveAttribute(
      "transform",
      "rotate(30 100 100)",
    );
  });

  it("sets the time a photograph was taken beside the time now", () => {
    withOverlay({ clock: "taken" });
    expect(screen.getByText("14:05")).toBeInTheDocument();
    expect(screen.getByText("10:00")).toBeInTheDocument();
    expect(screen.getByText("2 January 2024")).toBeInTheDocument();
  });

  it("has no single time to set beside it for several photographs", () => {
    withOverlay({ clock: "taken" }, [photo("a.jpg", "date"), photo("b.jpg", "date")]);
    expect(screen.getByText("14:05")).toBeInTheDocument();
    expect(screen.queryByText("10:00")).toBeNull();
  });

  it("counts the seconds only when asked, without drawing the map again", () => {
    const { container } = withOverlay({ clock: "dial", clockSeconds: "on" });
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(container.querySelector('[data-hand="second"]')).toHaveAttribute(
      "transform",
      "rotate(30 100 100)",
    );
    expect(mapProps).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["all", 60],
    ["hours", 12],
    ["quarters", 4],
    ["none", 0],
  ] as const)("marks %s round the hands", (clockNotches, count) => {
    const { container } = withOverlay({ clock: "analog", clockNotches });
    expect(container.querySelectorAll("[data-hour]")).toHaveLength(count);
  });

  it("stacks the pieces of one place in the order chosen", () => {
    const { container } = withOverlay({
      clock: "digital",
      details: "place",
      clockPosition: "top",
      detailsPosition: "top",
      order: "clock-details-map",
    });
    const place = container.querySelector('[data-at="top"]')!;
    expect(place.firstElementChild).toContainElement(screen.getByText("14:05"));
  });

  it("sets the time without its colon", () => {
    withOverlay({ clock: "taken", clockFormat: "none", clockSeconds: "on" });
    expect(screen.getByText("140500")).toBeInTheDocument();
    expect(screen.getByText("1000")).toBeInTheDocument();
  });

  it("shows the place, the date, or neither", () => {
    const place = withOverlay({ details: "place" });
    expect(screen.getByText("Tokyo, Kanto, Japan")).toBeInTheDocument();
    expect(screen.queryByText(/January 2024$/, { selector: ".detailsRow" })).toBeNull();
    place.unmount();
    const date = withOverlay({ details: "date" });
    expect(screen.queryByText("Tokyo, Kanto, Japan")).toBeNull();
    expect(screen.getByText(/recently · January 2024/)).toBeInTheDocument();
    date.unmount();
    withOverlay({ details: "off" });
    expect(screen.queryByText(/recently/)).toBeNull();
  });
});
