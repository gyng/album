import { useEffect, useState } from "react";
import { Input, Select, Button } from "../ui";
import { readPresets, writePreset, type Preset } from "../../util/slideshowPresets";
import styles from "./SlideshowPresets.module.css";

export function SlideshowPresets({
  query,
  apply,
}: {
  query: string;
  apply: (search: string) => void;
}) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const refresh = () => {
      try {
        setPresets(readPresets());
        setError("");
      } catch {
        setError("Could not read saved presets.");
      }
    };
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  const key = name.trim();
  const selected = presets.find((p) => p.name === key);
  function save(search: string | null) {
    try {
      setPresets(writePreset(key, search));
      setName(search === null ? "" : key);
      setError("");
    } catch {
      setError("Could not save changes on this device.");
    }
  }
  return (
    <div className={styles.presets}>
      {presets.length > 0 && (
        <Select
          variant="compact"
          aria-label="Saved presets"
          value={selected?.name ?? ""}
          onChange={(e) => setName(e.target.value)}
        >
          <option value="">New preset</option>
          {presets.map((p) => (
            <option key={p.name}>{p.name}</option>
          ))}
        </Select>
      )}
      <Input
        aria-label="Preset name"
        placeholder="Preset name"
        maxLength={48}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="button" disabled={!key} onClick={() => save(query)}>
        {selected ? "Update preset" : "Save preset"}
      </Button>
      {selected && (
        <>
          <Button type="button" onClick={() => apply(selected.search)}>
            Load preset
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (window.confirm(`Delete preset “${key}”?`)) save(null);
            }}
          >
            Delete preset
          </Button>
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
