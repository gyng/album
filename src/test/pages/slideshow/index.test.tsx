/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";

const mockUseDatabase = jest.fn();
const mockUseEmbeddingsDatabase = jest.fn();
const mockFetchSlideshowPhotos = jest.fn();
const mockRefreshDatabase = jest.fn();
const mockRefreshDatabasePair = jest.fn();
const mockReloadCurrentPage = jest.fn();
const mockNavigateTo = jest.fn();
const mockBuildVersion = "test-build-version";
const mockClipboardWriteText = jest.fn();
const samplePhoto = {
  path: "../albums/test-simple/DSCF0506.jpg",
  exif: "",
  geocode: "",
};

jest.mock("../../../components/database/useDatabase", () => ({
  SEARCH_DATABASE_URL: "/search.sqlite",
  useDatabase: () => mockUseDatabase(),
  useEmbeddingsDatabase: () => mockUseEmbeddingsDatabase(),
  refreshDatabasePair: (...args: unknown[]) => mockRefreshDatabasePair(...args),
}));

jest.mock("../../../components/search/api", () => ({
  fetchSlideshowPhotos: (...args: unknown[]) => mockFetchSlideshowPhotos(...args),
  fetchSimilarResults: jest.fn(),
}));

jest.mock("../../../components/ProgressBar", () => ({
  ProgressBar: ({ progress }: { progress: number }) => <div>Loading... {progress}%</div>,
}));

jest.mock("../../../components/ThemeToggle", () => ({
  ThemeToggle: () => <div>Theme toggle</div>,
}));

jest.mock("../../../components/MapDeferred", () => ({ MapDeferred: () => null }));

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

jest.mock("next/head", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("usehooks-ts", () => ({
  useLocalStorage: <T,>(_key: string, initialValue: T) => {
    const React = jest.requireActual<typeof import("react")>("react");
    const [value, setValue] = React.useState(initialValue);
    return [value, setValue, () => setValue(initialValue)] as const;
  },
}));

jest.mock("../../../lib/buildVersion", () => ({
  BUILD_VERSION: "test-build-version",
  BUILD_METADATA: {
    buildVersion: "test-build-version",
    builtAt: "2026-07-20T09:00:00.000Z",
    gitSha: "test-build-version",
  },
}));

jest.mock("../../../util/navigate", () => ({
  navigateTo: (...args: unknown[]) => mockNavigateTo(...args),
  reloadCurrentPage: () => mockReloadCurrentPage(),
}));

const SlideshowPage = require("../../../screens/slideshow/SlideshowScreen").default;

describe("slideshow page", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockUseDatabase.mockReturnValue([null, 42, null, null, mockRefreshDatabase]);
    mockUseEmbeddingsDatabase.mockReturnValue([null, 0]);
    mockFetchSlideshowPhotos.mockResolvedValue([]);
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: jest.fn().mockImplementation(() => ({
        matches: false,
        media: "",
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      })),
    });
    Object.defineProperty(window, "navigator", {
      configurable: true,
      value: {
        onLine: true,
        clipboard: {
          writeText: mockClipboardWriteText,
        },
      },
    });
    window.history.replaceState(window.history.state, "", "/slideshow");
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      text: async () => "",
    }) as jest.Mock;
    Element.prototype.setPointerCapture = jest.fn();
    Element.prototype.releasePointerCapture = jest.fn();
    Element.prototype.hasPointerCapture = jest.fn(() => true);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    global.fetch = originalFetch;
  });

  it("renders loading progress while the database is unavailable", () => {
    render(<SlideshowPage />);

    expect(screen.getByText("Loading... 42%")).toBeTruthy();
  });

  // Regression: the photo-pool effect returned silently with no database, so a
  // gallery built without a search index sat on "Loading..." forever. The
  // "No photos available" toast could not cover this — it is only reachable
  // after a load that succeeded and returned nothing.
  it("surfaces a database failure instead of loading forever", async () => {
    mockUseDatabase.mockReturnValue([null, 0, null, new Error("404"), mockRefreshDatabase]);

    render(<SlideshowPage />);

    expect(await screen.findByText(/Couldn't load the photo database/i)).toBeTruthy();
  });

  // An unattended frame has nobody to reload it after the Wi-Fi drops.
  it("tries a failed database again: on request, in time, and when the network returns", () => {
    mockUseDatabase.mockReturnValue([null, 0, null, new Error("offline"), mockRefreshDatabase]);
    render(<SlideshowPage />);
    mockRefreshDatabase.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mockRefreshDatabase).toHaveBeenCalledTimes(1);

    fireEvent(window, new Event("online"));
    expect(mockRefreshDatabase).toHaveBeenCalledTimes(2);

    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(mockRefreshDatabase).toHaveBeenCalledTimes(3);
  });

  it("requests a screen wake lock while the slideshow is mounted", async () => {
    const wakeLockSentinel = Object.assign(new EventTarget(), {
      release: jest.fn().mockResolvedValue(undefined),
    });
    const requestWakeLock = jest.fn().mockResolvedValue(wakeLockSentinel);
    Object.defineProperty(window, "navigator", {
      configurable: true,
      value: {
        onLine: true,
        wakeLock: {
          request: requestWakeLock,
        },
      },
    });

    const { unmount } = render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(requestWakeLock).toHaveBeenCalledWith("screen");

    unmount();

    expect(wakeLockSentinel.release).toHaveBeenCalledTimes(1);
  });

  it("polls the owned version manifest and reloads when the build version changes", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        buildVersion: "new-build-version",
      }),
    });

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(global.fetch).toHaveBeenCalledWith("/version.json", {
      cache: "no-store",
      signal: expect.any(AbortSignal),
    });
    expect(mockReloadCurrentPage).toHaveBeenCalledTimes(1);
  });

  it("refreshes the catalogue as one pair without replacing the current photo while it loads", async () => {
    const oldDatabase = { db: "old" };
    const newDatabase = { db: "new" };
    const newEmbeddings = { vectors: "new" };
    let finishRefresh!: (pair: {
      database: typeof newDatabase;
      embeddingsDatabase: typeof newEmbeddings;
    }) => void;
    mockRefreshDatabasePair.mockReturnValue(
      new Promise((resolve) => {
        finishRefresh = resolve;
      }),
    );
    let dbVersion = "db-v1";
    let dbLastModified = "Mon, 29 Jun 2026 12:00:00 GMT";
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url === "/search.sqlite") {
        return Promise.resolve({
          ok: true,
          headers: {
            get: (name: string) => {
              if (name.toLowerCase() === "etag") {
                return dbVersion;
              }
              if (name.toLowerCase() === "last-modified") {
                return dbLastModified;
              }
              return null;
            },
          },
        });
      }

      return Promise.resolve({
        ok: false,
        json: async () => ({}),
      });
    });
    mockUseDatabase.mockReturnValue([oldDatabase, 100, null, null, mockRefreshDatabase]);
    mockFetchSlideshowPhotos.mockResolvedValue([samplePhoto]);

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const badge = screen.getByRole("link", { name: /1 photos/i });
    expect(badge.textContent).toContain("data 29 Jun");
    expect(mockRefreshDatabase).not.toHaveBeenCalled();
    const check = screen.getByRole("button", { name: /check for the latest photo data/i });

    dbVersion = "db-v2";
    dbLastModified = "Mon, 29 Jun 2026 12:10:00 GMT";

    await act(async () => {
      fireEvent.click(check);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockRefreshDatabasePair).toHaveBeenCalledWith(
      "/search.sqlite",
      "/search-embeddings.sqlite",
      true,
    );
    expect(mockFetchSlideshowPhotos).toHaveBeenLastCalledWith({ database: oldDatabase });
    const photoBeforeRefresh = screen.getByRole("img", { name: /DSCF0506/ }).getAttribute("src");
    await act(async () => {
      finishRefresh({ database: newDatabase, embeddingsDatabase: newEmbeddings });
    });
    expect(mockFetchSlideshowPhotos).toHaveBeenLastCalledWith({ database: newDatabase });
    expect(screen.getByRole("img", { name: /DSCF0506/ })).toHaveAttribute(
      "src",
      photoBeforeRefresh,
    );
    expect(mockReloadCurrentPage).not.toHaveBeenCalled();
  });

  it("does not reload when the manifest build version matches the current build", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        buildVersion: mockBuildVersion,
      }),
    });

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockReloadCurrentPage).not.toHaveBeenCalled();
  });

  it("polls again on the update interval", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        buildVersion: mockBuildVersion,
      }),
    });

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(300000);
      await Promise.resolve();
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockReloadCurrentPage).not.toHaveBeenCalled();
  });

  it("resolves an initial photo parameter without keeping it in the URL", async () => {
    mockUseDatabase.mockReturnValue([{ db: true }, 100, null, null, mockRefreshDatabase]);
    mockFetchSlideshowPhotos.mockResolvedValue([samplePhoto]);
    window.history.replaceState(
      window.history.state,
      "",
      `/slideshow?mode=random&filter=test-simple&delay=60&photo=${encodeURIComponent(
        samplePhoto.path,
      )}`,
    );

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole("img", { name: /DSCF0506/ }).getAttribute("src")).toBe(
      "/data/albums/test-simple/.resized_images/DSCF0506.jpg%403200.avif",
    );

    const url = new URL(window.location.href);
    expect(url.searchParams.get("mode")).toBe("random");
    expect(url.searchParams.get("filter")).toBe("test-simple");
    expect(url.searchParams.get("delay")).toBe("60");
    expect(url.searchParams.has("photo")).toBe(false);
    expect(url.searchParams.has("seed")).toBe(false);
  });

  it("applies initial URL configuration to the page controls", async () => {
    const database = { db: true };
    mockUseDatabase.mockReturnValue([database, 100, null, null, mockRefreshDatabase]);
    mockFetchSlideshowPhotos.mockResolvedValue([samplePhoto]);
    window.history.replaceState(
      window.history.state,
      "",
      "/slideshow?clock=1&details=1&map=1&cover=1&mode=random&delay=60&align=right&filter=test-simple",
    );

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole("button", { name: /shuffle/i }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: /fill screen/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const [name, value] of [
      ["Clock", "dial"],
      ["Map", "round"],
      ["Details", "full"],
      ["Details position", "bottom-right"],
    ] as const) {
      expect(screen.getByRole("combobox", { name })).toHaveValue(value);
    }
    expect(screen.getByRole("button", { name: "1m" }).getAttribute("aria-pressed")).toBe("true");
    expect(mockFetchSlideshowPhotos).toHaveBeenLastCalledWith({
      database,
      filter: "test-simple",
    });

    const url = new URL(window.location.href);
    expect(url.searchParams.get("mode")).toBe("random");
    expect(url.searchParams.get("filter")).toBe("test-simple");
    expect(url.searchParams.get("delay")).toBe("60");
  });

  it("writes timing changes into the URL", async () => {
    mockUseDatabase.mockReturnValue([{ db: true }, 100, null, null, mockRefreshDatabase]);
    mockFetchSlideshowPhotos.mockResolvedValue([samplePhoto]);

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    screen.getByRole("button", { name: "1m" }).click();

    const url = new URL(window.location.href);
    expect(url.searchParams.get("mode")).toBe("weighted");
    expect(url.searchParams.get("delay")).toBe("60");
  });

  it("wires slideshow keyboard shortcuts to page actions", async () => {
    mockUseDatabase.mockReturnValue([{ db: true }, 100, null, null, mockRefreshDatabase]);
    mockFetchSlideshowPhotos.mockResolvedValue([samplePhoto]);

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.keyDown(window, { key: "Escape" });

    expect(mockNavigateTo).toHaveBeenCalledWith("/");
  });

  it("copies a current-photo slideshow link from the context section", async () => {
    mockUseDatabase.mockReturnValue([{ db: true }, 100, null, null, mockRefreshDatabase]);
    mockFetchSlideshowPhotos.mockResolvedValue([samplePhoto]);

    render(<SlideshowPage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    screen.getByRole("button", { name: "Copy photo link" }).click();

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockClipboardWriteText).toHaveBeenCalledTimes(1);
    const copiedUrl = new URL(mockClipboardWriteText.mock.calls[0][0]);
    expect(copiedUrl.pathname).toBe("/slideshow/shell");
    expect(copiedUrl.searchParams.get("mode")).toBe("weighted");
    expect(copiedUrl.searchParams.get("photo")).toBe(samplePhoto.path);
  });
});
