/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { PlatformProvider } from "./context";
import { useBulkLinkHandlers } from "./bulkLinks";
import type { PlatformAdapter } from "./types";

const PHOTO = "/album/kansai#a%20b.jpg";
const OTHER = "/album/other";
const push = jest.fn();
const prefetch = jest.fn();
const adapter = { bulkNavigation: { push, prefetch } } as unknown as PlatformAdapter;

const List = () => (
  <ul {...useBulkLinkHandlers()}>
    <li>
      <a href={PHOTO}>
        <span>Photo</span>
      </a>
    </li>
    <li>
      <a href={OTHER} target="_blank">
        New tab
      </a>
    </li>
    <li>Not a link</li>
  </ul>
);

beforeEach(() => jest.clearAllMocks());

it("navigates and prefetches for whichever link was used, from one set of handlers", () => {
  render(<List />, {
    wrapper: ({ children }) => <PlatformProvider value={adapter}>{children}</PlatformProvider>,
  });
  fireEvent.mouseOver(screen.getByText("Photo"));
  expect(prefetch).toHaveBeenCalledWith(PHOTO);
  expect(fireEvent.click(screen.getByText("Photo"))).toBe(false);
  expect(push).toHaveBeenCalledWith(PHOTO);
});

it("leaves modified clicks, new-tab links and everything else to the browser", () => {
  render(<List />, {
    wrapper: ({ children }) => <PlatformProvider value={adapter}>{children}</PlatformProvider>,
  });
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }])
    fireEvent.click(screen.getByText("Photo"), init);
  fireEvent.click(screen.getByText("New tab"));
  fireEvent.click(screen.getByText("Not a link"));
  expect(push).not.toHaveBeenCalled();
});

it("stays an ordinary link without a renderer that navigates in place", () => {
  render(<List />);
  expect(fireEvent.click(screen.getByText("Photo"))).toBe(true);
});
