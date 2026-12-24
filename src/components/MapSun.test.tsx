/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { MapWorldEntry } from "../util/pageDataTypes";
import { MapSun } from "./MapSun";

const sunLight = jest.fn();
jest.mock("./map", () => ({
  SunLight: (props: { instant: number }) => {
    sunLight(props.instant);
    return null;
  },
  useMap: () => ({ getCenter: () => ({ lng: 139.7, lat: 35.7 }), on: () => () => {} }),
}));

const photo: MapWorldEntry = {
  album: "tokyo",
  src: { src: "/a.jpg", width: 1, height: 1 },
  decLat: 35.7,
  decLng: 139.7,
  date: "2024-02-24T21:30:00",
  dateOffset: "+09:00",
  href: "/album/tokyo#a.jpg",
};

const litFor = () => sunLight.mock.lastCall[0] as number;

describe("MapSun", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: Date.UTC(2024, 5, 1, 3) });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("opens on now, in the clock of the place", () => {
    render(<MapSun photos={[photo]} zones={[]} selected={null} />);

    expect(litFor()).toBe(Date.UTC(2024, 5, 1, 3));
    expect(screen.getByLabelText("Date")).toHaveProperty("value", "2024-06-01");
    expect(screen.getByLabelText("Time of day")).toHaveProperty("value", String(12 * 60));
    expect(screen.getByRole("button", { name: "Now" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("moves with the time and the date, and comes back to now", () => {
    render(<MapSun photos={[photo]} zones={[]} selected={null} />);

    fireEvent.change(screen.getByLabelText("Time of day"), { target: { value: "990" } });
    expect(litFor()).toBe(Date.UTC(2024, 5, 1, 7, 30));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2024-12-21" } });
    expect(litFor()).toBe(Date.UTC(2024, 11, 21, 7, 30));
    // Emptying the field must not lose the moment.
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "" } });
    expect(litFor()).toBe(Date.UTC(2024, 11, 21, 7, 30));

    fireEvent.click(screen.getByRole("button", { name: "Now" }));
    expect(litFor()).toBe(Date.UTC(2024, 5, 1, 3));
  });

  it("goes to the moment a selected photograph was taken, and stays there", () => {
    const { rerender } = render(<MapSun photos={[photo]} zones={[]} selected={null} />);
    rerender(<MapSun photos={[photo]} zones={[]} selected={photo} />);
    expect(litFor()).toBe(Date.UTC(2024, 1, 24, 12, 30));

    rerender(<MapSun photos={[photo]} zones={[]} selected={null} />);
    act(() => jest.advanceTimersByTime(180_000));
    expect(litFor()).toBe(Date.UTC(2024, 1, 24, 12, 30));
  });
});
