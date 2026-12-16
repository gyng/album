/** @jest-environment jsdom */
import { render } from "@testing-library/react";
import { SlideshowLayer } from "./SlideshowLayer";

it("keeps the clip registered through press, reveal, fade-out and reversal", () => {
  const registerVideo = jest.fn();
  const topRef = { current: null };
  const props = {
    layer: {
      key: "clip",
      loaded: false,
      slide: {
        remix: false,
        cells: [
          { path: "../albums/example/clip.MOV", src: "poster.avif", mediaKind: "video" as const },
        ],
      },
    },
    isTop: true,
    pressed: false,
    cover: false,
    muted: true,
    loop: true,
    alt: "Clip",
    drag: null,
    waitingForSwipe: false,
    topRef,
    registerVideo,
    onClipError: jest.fn(),
    onClipEnd: jest.fn(),
    onFadeEnd: jest.fn(),
    onSettle: jest.fn(),
    handlers: {},
  };
  const { container, rerender, unmount } = render(<SlideshowLayer {...props} />);
  const video = container.querySelector("video");
  expect(video).not.toBeNull();
  expect(topRef.current).toBe(video);
  expect(registerVideo).toHaveBeenCalledWith("clip", video);
  rerender(<SlideshowLayer {...props} layer={{ ...props.layer, loaded: true }} pressed />);
  rerender(<SlideshowLayer {...props} isTop={false} />);
  expect(topRef.current).toBeNull();
  rerender(<SlideshowLayer {...props} cover />);
  expect(topRef.current).toBe(video);
  expect(registerVideo).toHaveBeenCalledTimes(1);
  unmount();
  expect(registerVideo).toHaveBeenCalledTimes(2);
  expect(registerVideo).toHaveBeenLastCalledWith("clip", null);
  expect(topRef.current).toBeNull();
});
