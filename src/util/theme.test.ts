import { NAMED_THEMES, resolveThemeName } from "./theme";

describe("resolveThemeName", () => {
  it("resolves a known theme name", () => {
    expect(resolveThemeName("dusk")).toBe("dusk");
  });

  it("resolves a known legacy alias", () => {
    expect(resolveThemeName("porcelain")).toBe("plaster");
  });

  // A reader who picked a theme that has since been retired keeps a theme.
  it.each(["paper", "ink", "slate", "watercolour", "ember", "herbarium"])(
    "sends the retired theme %s to a current one",
    (name) => {
      const theme = resolveThemeName(name);
      expect(theme).not.toBeNull();
      expect(NAMED_THEMES).toContain(theme);
    },
  );

  it("returns null for an unknown theme name", () => {
    expect(resolveThemeName("nonexistent")).toBeNull();
  });

  // LEGACY_THEME_ALIASES[value] on a plain object leaks Object.prototype
  // members: resolveThemeName("constructor") would otherwise return the
  // Object constructor (truthy), which themeClassNames then turns into an
  // invalid CSS class, crashing classList.add via `?theme=constructor`.
  it.each(["constructor", "__proto__", "toString", "hasOwnProperty"])(
    "returns null for the inherited Object.prototype member %p rather than leaking it",
    (value) => {
      expect(resolveThemeName(value)).toBeNull();
    },
  );
});
