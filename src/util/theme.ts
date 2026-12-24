/**
 * Site theme registry. "light" and "dark" are the plain schemes; named themes
 * re-tint the token palette in globals.css on top of a base colour scheme.
 * The renderer-neutral pre-paint script in themeBootstrap.ts serialises these maps, so the
 * registry must stay JSON-safe.
 */

export const NAMED_THEMES = [
  "darkroom",
  "plaster",
  "dusk",
  "paper",
  "survey",
  "solarized-light",
  "solarized-dark",
  "neobrutalism",
  "frutiger-aero",
  "memphis",
  "jazz",
  "illuminated",
  "desktop",
  "game-boy",
  "teletext",
  "mosaic",
  "geocities",
  "bling",
  "ugly",
] as const;

export type NamedTheme = (typeof NAMED_THEMES)[number];
export type ThemeName = "light" | "dark" | NamedTheme;

/** Colour scheme each theme resolves light-dark() tokens against. */
export const THEME_SCHEMES: Record<ThemeName, "light" | "dark"> = {
  light: "light",
  dark: "dark",
  darkroom: "dark",
  plaster: "light",
  dusk: "dark",
  paper: "light",
  survey: "light",
  "solarized-light": "light",
  "solarized-dark": "dark",
  neobrutalism: "light",
  "frutiger-aero": "light",
  memphis: "light",
  jazz: "light",
  illuminated: "light",
  desktop: "light",
  "game-boy": "light",
  teletext: "dark",
  mosaic: "light",
  geocities: "light",
  bling: "dark",
  ugly: "dark",
};

export const THEME_NAMES = Object.keys(THEME_SCHEMES) as readonly ThemeName[];

export const THEME_LABELS: Record<ThemeName, string> = {
  light: "Light",
  dark: "Dark",
  darkroom: "Darkroom",
  plaster: "Plaster",
  dusk: "Dusk",
  paper: "Paper",
  survey: "Survey 1930s",
  "solarized-light": "Solarized Light",
  "solarized-dark": "Solarized Dark",
  neobrutalism: "Neobrutalism",
  "frutiger-aero": "Frutiger Aero",
  memphis: "Memphis",
  jazz: "Jazz cup",
  illuminated: "Illuminated",
  desktop: "Desktop 84",
  "game-boy": "Game Boy",
  teletext: "Teletext",
  mosaic: "Mosaic",
  geocities: "GeoCities",
  bling: "Bling",
  ugly: "Ugliest",
};

/** The picker's rows, in the order a reader is likely to want them. */
export const THEME_GROUPS: ReadonlyArray<{ label: string; names: readonly ThemeName[] }> = [
  { label: "Plain", names: ["light", "dark"] },
  {
    label: "Quiet",
    names: ["darkroom", "plaster", "dusk", "paper", "survey", "solarized-light", "solarized-dark"],
  },
  {
    label: "Loud",
    names: ["neobrutalism", "frutiger-aero", "memphis", "jazz", "illuminated", "ugly"],
  },
  {
    label: "Old screens",
    names: ["desktop", "game-boy", "teletext", "mosaic", "geocities", "bling"],
  },
];

export const isThemeName = (value: unknown): value is ThemeName =>
  typeof value === "string" && Object.hasOwn(THEME_SCHEMES, value);

/** Retired themes, each sent to the nearest current one, so a reader's stored
 * choice and an old `?theme=` link still land somewhere they would recognise. */
export const LEGACY_THEME_ALIASES: Readonly<Record<string, ThemeName>> = {
  porcelain: "plaster",
  ink: "darkroom",
  slate: "solarized-dark",
  watercolour: "paper",
  herbarium: "paper",
  ember: "dusk",
  arcana: "illuminated",
  terminal: "teletext",
};

export const resolveThemeName = (value: unknown): ThemeName | null => {
  if (isThemeName(value)) return value;
  return typeof value === "string" && Object.hasOwn(LEGACY_THEME_ALIASES, value)
    ? (LEGACY_THEME_ALIASES[value] ?? null)
    : null;
};

/** Every class the theme system may set on html/body. */
export const ALL_THEME_CLASSES: readonly string[] = [
  "light",
  "dark",
  ...NAMED_THEMES.map((name) => `theme-${name}`),
];

/** Classes a theme applies: its base colour scheme, plus the named palette. */
export const themeClassNames = (theme: ThemeName): readonly string[] =>
  theme === "light" || theme === "dark" ? [theme] : [THEME_SCHEMES[theme], `theme-${theme}`];
