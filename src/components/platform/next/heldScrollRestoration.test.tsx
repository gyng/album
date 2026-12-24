/**
 * @jest-environment jsdom
 */
import { render } from "@testing-library/react";

const mockHoldScroll = jest.fn((_top: number) => () => {});
jest.mock("../../../util/holdScroll", () => ({
  holdScroll: (top: number) => mockHoldScroll(top),
}));

const mockHandlers = new Map<string, () => void>();
let mockBeforePopState = (_state: unknown) => true;
const mockRouter = {
  asPath: "/search",
  pathname: "/search",
  query: {},
  isReady: true,
  replace: jest.fn(),
  events: {
    on: (name: string, handler: () => void) => mockHandlers.set(name, handler),
    off: (name: string) => mockHandlers.delete(name),
  },
};
const mockRegister = (callback: typeof mockBeforePopState) => {
  mockBeforePopState = callback;
};
// As the real one: a new object, with new functions, for every navigation.
jest.mock("next/router", () => ({
  __esModule: true,
  default: { beforePopState: (callback: typeof mockBeforePopState) => mockRegister(callback) },
  useRouter: () => ({
    ...mockRouter,
    beforePopState: (callback: typeof mockBeforePopState) => mockRegister(callback),
  }),
}));
jest.mock("./nextClientComponents", () => ({ nextClientComponents: {} }));

import { NextPlatformProvider } from "./NextPlatformProvider";

describe("returning to a page", () => {
  const complete = () => mockHandlers.get("routeChangeComplete")?.();

  beforeEach(() => {
    mockHoldScroll.mockClear();
    sessionStorage.setItem("__next_scroll_before", JSON.stringify({ x: 0, y: 1500 }));
    window.history.replaceState({ key: "before" }, "");
  });

  it("holds the place the reader left", () => {
    const { rerender } = render(<NextPlatformProvider>page</NextPlatformProvider>);
    expect(mockBeforePopState({ key: "before" })).toBe(true);
    rerender(<NextPlatformProvider>the page before</NextPlatformProvider>);
    complete();
    expect(mockHoldScroll).toHaveBeenCalledWith(1500);
  });

  it("leaves a followed link at the top", () => {
    render(<NextPlatformProvider>page</NextPlatformProvider>);
    complete();
    expect(mockHoldScroll).not.toHaveBeenCalled();
  });
});
