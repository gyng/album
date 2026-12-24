/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { NextBulkLink } from "./NextPlatformProvider";

const push = jest.fn(() => Promise.resolve(true));
const prefetch = jest.fn(() => Promise.resolve());
jest.mock("next/router", () => ({
  __esModule: true,
  default: {
    push: (...args: []) => push(...args),
    prefetch: (...args: []) => prefetch(...args),
  },
  useRouter: jest.fn(),
}));

beforeEach(() => jest.clearAllMocks());

it("navigates in the app on a plain click and prefetches on hover", () => {
  const onMouseEnter = jest.fn();
  render(
    <NextBulkLink href="/album/kansai#a%20b.jpg" onMouseEnter={onMouseEnter}>
      Photo
    </NextBulkLink>,
  );
  const link = screen.getByRole("link");
  expect(link.getAttribute("href")).toBe("/album/kansai#a%20b.jpg");
  expect(prefetch).not.toHaveBeenCalled();
  fireEvent.mouseEnter(link);
  expect(prefetch).toHaveBeenCalledTimes(1);
  expect(onMouseEnter).toHaveBeenCalledTimes(1);
  // `fireEvent` answers false when the browser's own navigation was prevented.
  expect(fireEvent.click(link)).toBe(false);
  expect(push).toHaveBeenCalledWith("/album/kansai#a%20b.jpg");
});

it.each([
  { ctrlKey: true },
  { metaKey: true },
  { shiftKey: true },
  { altKey: true },
  { button: 1 },
])("leaves a click with %o to the browser", (init) => {
  render(<NextBulkLink href="/search">Photo</NextBulkLink>);
  fireEvent.click(screen.getByRole("link"), init);
  expect(push).not.toHaveBeenCalled();
});

it("respects a new-tab target and a handler that cancels", () => {
  render(
    <>
      <NextBulkLink href="/a" target="_blank">
        New tab
      </NextBulkLink>
      <NextBulkLink href="/b" onClick={(event) => event.preventDefault()}>
        Cancelled
      </NextBulkLink>
    </>,
  );
  for (const link of screen.getAllByRole("link")) fireEvent.click(link);
  expect(push).not.toHaveBeenCalled();
});
