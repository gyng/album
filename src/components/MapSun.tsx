import React from "react";
import { DAY_MINUTES, daylightOf, daylightStrip, hoursNear } from "../util/daylight";
import type { MapWorldEntry, MapZone } from "../util/pageDataTypes";
import {
  describeSun,
  formatMinutes,
  fromLocalClock,
  momentOfPhoto,
  offsetAt,
  type Place,
  toLocalClock,
} from "../util/sunMoment";
import { sunPositionAt } from "../util/sunPosition";
import { SunLight, useMap } from "./map";
import { Button } from "./ui";
import styles from "./MapSun.module.css";

type NightSky = typeof import("../util/nightSky");

const MINUTE_MS = 60_000;

const useMapCentre = (): Place => {
  const map = useMap();
  const [centre, setCentre] = React.useState<Place>(() => map?.getCenter() ?? { lng: 0, lat: 0 });

  React.useEffect(() => map?.on("moveend", ({ view }) => setCentre(view.center)), [map]);

  return centre;
};

/** The day's light, worked out once for the day rather than at each step of the slider. */
const useDaylight = (midnight: number, lng: number, lat: number) =>
  React.useMemo(() => {
    const daylight = daylightOf(midnight, { lng, lat });

    return { daylight, strip: daylightStrip(daylight.spells) };
  }, [midnight, lng, lat]);

/** What to look for overhead: tonight by day, and just now by night. */
const MapSky = ({
  instant,
  midnight,
  offset,
  lng,
  lat,
}: Place & { instant: number; midnight: number; offset: number }): React.JSX.Element | null => {
  const [nightSky, setNightSky] = React.useState<NightSky | null>(null);
  React.useEffect(() => {
    let unmounted = false;
    import("../util/nightSky").then(
      (loaded) => {
        if (!unmounted) setNightSky(loaded);
      },
      (error: unknown) => console.error("The night sky failed to load", error),
    );

    return () => {
      unmounted = true;
    };
  }, []);

  const eclipses = React.useMemo(
    () => nightSky?.eclipsesOn(midnight, { lng, lat }) ?? [],
    [nightSky, midnight, lng, lat],
  );
  const sky = React.useMemo(
    () => nightSky?.skyFrom(instant, { lng, lat }) ?? null,
    [nightSky, instant, lng, lat],
  );
  if (!nightSky || !sky) return null;

  const clockAt = (moment: number) => formatMinutes(toLocalClock(moment, offset).minutes);

  return (
    // Focusable because it scrolls sideways, which a keyboard could not do otherwise.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region has to be reachable
    <ul className={styles.sky} tabIndex={0} aria-label="In the sky">
      {eclipses.map(({ name, peak }) => (
        <li key={name}>
          {name} <span>{clockAt(peak)}</span>
        </li>
      ))}
      {sky.afterDark ? (
        <li>
          <span>From {clockAt(sky.when)}</span>
        </li>
      ) : null}
      {sky.shower ? <li>{sky.shower}</li> : null}
      {sky.sights.map(({ name, altitude, azimuth }) => (
        <li key={name}>
          {name}{" "}
          <span>
            {nightSky.compassPoint(azimuth)} {Math.round(altitude)}°
          </span>
        </li>
      ))}
      {!eclipses.length && !sky.shower && !sky.sights.length ? <li>Nothing bright up</li> : null}
    </ul>
  );
};

/** As finely as the sky needs working out while the slider moves. */
const SKY_STEP_MS = 10 * MINUTE_MS;

/**
 * Lights the map and says when for: now, until the reader moves the sun or
 * selects a photograph, which takes it to the moment the shutter fired.
 */
export const MapSun = ({
  photos,
  zones,
  selected,
}: {
  photos: MapWorldEntry[];
  zones: MapZone[];
  selected: MapWorldEntry | null;
}): React.JSX.Element => {
  const [instant, setInstant] = React.useState(() => Date.now());
  const [isNow, setIsNow] = React.useState(true);
  const [seen, setSeen] = React.useState<MapWorldEntry | null>(null);
  if (seen !== selected) {
    setSeen(selected);
    const moment = selected ? momentOfPhoto(selected) : null;
    if (moment !== null) {
      setInstant(moment);
      setIsNow(false);
    }
  }

  React.useEffect(() => {
    if (!isNow) return;
    const timer = setInterval(() => setInstant(Date.now()), MINUTE_MS);

    return () => clearInterval(timer);
  }, [isNow]);

  const centre = useMapCentre();
  const lng = selected?.decLng ?? centre.lng;
  const lat = selected?.decLat ?? centre.lat;
  // Clocks change by the day, which is as finely as the zone needs asking while
  // the slider is moving.
  const today = Math.floor(instant / (DAY_MINUTES * MINUTE_MS)) * DAY_MINUTES * MINUTE_MS;
  const offset = React.useMemo(
    () => offsetAt(zones, photos, { lng, lat }, today),
    [zones, photos, lng, lat, today],
  );
  const clock = toLocalClock(instant, offset);
  const midnight = fromLocalClock({ day: clock.day, minutes: 0 }, offset)!;
  const { daylight, strip } = useDaylight(midnight, lng, lat);
  const { rise, set } = daylight;
  const sun = describeSun(sunPositionAt(instant, { lng, lat }));

  const skyInstant = React.useDeferredValue(Math.floor(instant / SKY_STEP_MS) * SKY_STEP_MS);

  const moveTo = (next: { day: string; minutes: number }) => {
    const moment = fromLocalClock(next, offset);
    if (moment === null) return;
    setInstant(moment);
    setIsNow(false);
  };

  return (
    <>
      <SunLight instant={instant} />
      <div className={styles.panel} role="group" aria-label="Sun">
        <div className={styles.readout}>
          <div className={styles.reading}>
            <span className={styles.time}>{formatMinutes(clock.minutes)}</span>
            <span className={styles.sun}>{sun}</span>
          </div>
          <input
            type="date"
            className={styles.day}
            aria-label="Date"
            value={clock.day}
            onChange={(event) => moveTo({ ...clock, day: event.target.value })}
          />
          <Button
            size="compact"
            active={isNow}
            aria-pressed={isNow}
            onClick={() => {
              setInstant(Date.now());
              setIsNow(true);
            }}
          >
            Now
          </Button>
        </div>
        <input
          type="range"
          className={styles.slider}
          aria-label="Time of day"
          aria-valuetext={`${formatMinutes(clock.minutes)}, ${sun}`}
          min={0}
          max={DAY_MINUTES - 1}
          step={1}
          value={clock.minutes}
          style={{ "--daylight": strip } as React.CSSProperties}
          onChange={(event) => moveTo({ ...clock, minutes: event.target.valueAsNumber })}
        />
        {rise !== null && set !== null ? (
          <div className={styles.horizon}>
            <span style={{ insetInlineStart: `${(rise / DAY_MINUTES) * 100}%` }}>
              <span className={styles.spoken}>Sunrise </span>
              {formatMinutes(rise)}
            </span>
            <span style={{ insetInlineStart: `${(set / DAY_MINUTES) * 100}%` }}>
              <span className={styles.spoken}>Sunset </span>
              {formatMinutes(set)}
            </span>
          </div>
        ) : null}
        <ul className={styles.hours}>
          {hoursNear(daylight, clock.minutes).map(({ light, from, to }) => (
            <li key={light.name} style={{ "--light": light.colour } as React.CSSProperties}>
              {light.name}{" "}
              <span>
                {formatMinutes(from)}–{formatMinutes(to % DAY_MINUTES)}
              </span>
            </li>
          ))}
        </ul>
        <MapSky instant={skyInstant} midnight={midnight} offset={offset} lng={lng} lat={lat} />
      </div>
    </>
  );
};
