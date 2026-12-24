/**
 * @jest-environment jsdom
 */

import { act } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { ALL_THEME_CLASSES } from "../util/theme";
import { ThemeToggle } from "./ThemeToggle";

const getPicker = () => screen.getByRole("combobox", { name: "Theme" });

describe("ThemeToggle", () => {
  afterEach(() => {
    localStorage.clear();
    window.history.replaceState(window.history.state, "", "/");
    document.documentElement.classList.remove(...ALL_THEME_CLASSES);
    document.body.className = "";
    document.body.innerHTML = "";
  });

  it("hydrates cleanly before applying the stored theme", async () => {
    const serverMarkup = renderToString(<ThemeToggle />);

    localStorage.setItem("theme", "plaster");
    document.body.innerHTML = `<div id="root">${serverMarkup}</div>`;

    const container = document.getElementById("root");
    expect(container).not.toBeNull();

    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => {
      hydrateRoot(container!, <ThemeToggle />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(consoleError).not.toHaveBeenCalled();
    expect(getPicker()).toHaveValue("plaster");
    // A named theme applies its base scheme class plus its palette class.
    expect(document.body.classList.contains("light")).toBe(true);
    expect(document.body.classList.contains("theme-plaster")).toBe(true);

    consoleError.mockRestore();
  });

  // The pre-paint script has already set these. Taking them off and putting them
  // back invalidates every style on the page, at the moment it is hydrating.
  it("leaves the classes alone when the page already wears the theme", () => {
    localStorage.setItem("theme", "dusk");
    for (const element of [document.documentElement, document.body]) {
      element.classList.add("dark", "theme-dusk");
    }
    const observer = new MutationObserver(() => {});
    observer.observe(document, { attributes: true, attributeFilter: ["class"], subtree: true });

    render(<ThemeToggle />);

    const touched = observer
      .takeRecords()
      .filter(({ target }) => target === document.documentElement || target === document.body);
    observer.disconnect();
    expect(getPicker()).toHaveValue("dusk");
    expect(touched).toHaveLength(0);
  });

  it("applies and persists a selected theme", () => {
    render(<ThemeToggle />);

    fireEvent.change(getPicker(), { target: { value: "solarized-dark" } });

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("theme-solarized-dark")).toBe(true);
    expect(localStorage.getItem("theme")).toBe("solarized-dark");
  });

  it.each([
    ["plaster", "Plaster", "light"],
    ["solarized-dark", "Solarized Dark", "dark"],
    ["darkroom", "Darkroom", "dark"],
    ["bling", "Bling", "dark"],
    ["survey", "Survey 1930s", "light"],
    ["teletext", "Teletext", "dark"],
    ["mosaic", "Mosaic", "light"],
    ["desktop", "Desktop 84", "light"],
  ])("offers and applies the %s theme", (value, label, scheme) => {
    render(<ThemeToggle />);

    expect(screen.getByRole("option", { name: label })).toBeInTheDocument();
    fireEvent.change(getPicker(), { target: { value } });

    expect(document.documentElement).toHaveClass(scheme);
    expect(document.documentElement).toHaveClass(`theme-${value}`);
    expect(document.body).toHaveClass(scheme);
    expect(document.body).toHaveClass(`theme-${value}`);
    expect(localStorage.getItem("theme")).toBe(value);
  });

  it("honours a legacy darkMode preference and migrates it on change", () => {
    localStorage.setItem("darkMode", "true");

    render(<ThemeToggle />);
    expect(getPicker()).toHaveValue("dark");

    fireEvent.change(getPicker(), { target: { value: "light" } });

    expect(localStorage.getItem("theme")).toBe("light");
    expect(localStorage.getItem("darkMode")).toBeNull();
  });

  it("honours the renamed porcelain preference as Watercolour", () => {
    localStorage.setItem("theme", "porcelain");

    render(<ThemeToggle />);

    expect(getPicker()).toHaveValue("plaster");
    expect(document.documentElement).toHaveClass("theme-plaster");
  });

  it("gives explicit URL themes precedence over stored preferences", () => {
    localStorage.setItem("theme", "light");
    window.history.replaceState(window.history.state, "", "/?theme=dusk");

    render(<ThemeToggle />);

    expect(getPicker()).toHaveValue("dusk");
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("theme-dusk");
  });

  it("follows the system only when asked, and stores that as a choice", () => {
    localStorage.setItem("theme", "dark");

    render(<ThemeToggle />);
    expect(document.documentElement).toHaveClass("dark");

    fireEvent.change(getPicker(), { target: { value: "system" } });

    for (const className of ALL_THEME_CLASSES) {
      expect(document.documentElement.classList.contains(className)).toBe(false);
      expect(document.body.classList.contains(className)).toBe(false);
    }
    // Stored, not cleared: an empty slot now means "never chose", which is dark.
    expect(localStorage.getItem("theme")).toBe("system");
  });

  it("shows dark as the starting point when nothing has been chosen", () => {
    render(<ThemeToggle />);

    expect(document.documentElement).toHaveClass("dark");
    expect(getPicker()).toHaveValue("dark");
  });

  it("renders when localStorage access is unavailable", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const getItemSpy = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });

    render(<ThemeToggle />);

    expect(getPicker()).toBeTruthy();

    getItemSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("swallows localStorage write failures when changing theme", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const getItemSpy = jest.spyOn(Storage.prototype, "getItem").mockReturnValue(null);
    const setItemSpy = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });

    render(<ThemeToggle />);
    fireEvent.change(getPicker(), { target: { value: "dark" } });

    expect(setItemSpy).toHaveBeenCalled();
    // The theme still applies for the session even when it cannot persist.
    expect(document.documentElement).toHaveClass("dark");

    setItemSpy.mockRestore();
    getItemSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
