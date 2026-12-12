import type { DetailsAlignment, SlideshowMode } from "./slideshowUrl";

const STORAGE_KEY = "slideshow-presets-v1";
export type Preset = { name: string; search: string };
type Settings = {
  mode: SlideshowMode;
  filter?: string;
  topic?: string;
  delay: number;
  shuffle: number;
  align: DetailsAlignment;
  volume: number;
  clock: boolean;
  details: boolean;
  cover: boolean;
  map: boolean;
  time: boolean;
  remix: boolean;
  align_cadence: boolean;
  clips: boolean;
  muted: boolean;
  loop: boolean;
  anniversary: boolean;
};

export function presetQuery(settings: Settings) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(settings)) {
    if (key === "anniversary" && !value) continue;
    query.set(key, typeof value === "boolean" ? String(Number(value)) : String(value));
  }
  return query.toString();
}

export function readPresets(): Preset[] {
  const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
  if (
    !Array.isArray(parsed) ||
    !parsed.every((p) => typeof p?.name === "string" && typeof p.search === "string")
  )
    throw new Error("Invalid slideshow presets");
  return parsed;
}

export function writePreset(name: string, search: string | null) {
  const entries = readPresets().filter((p) => p.name !== name);
  if (search !== null) entries.push({ name, search });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  return entries;
}
