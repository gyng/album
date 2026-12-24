/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen } from "@testing-library/react";
import type { PhotoStats } from "../../util/computeStats";
import { ExploreColourSection } from "./ExploreColourSection";

describe("ExploreColourSection", () => {
  it("renders colour-family totals and preserves the search link", () => {
    const stats = {
      colorCoverage: 1,
      colorStats: [{ label: "Blue", count: 6 }],
      colorFamilyExamples: [],
      colorYearRibbons: [],
    } as unknown as PhotoStats;

    render(<ExploreColourSection stats={stats} />);

    expect(screen.getByRole("heading", { name: "Colour" })).toBeTruthy();
    expect(screen.getByText("Dominant colour families")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: /find photos with similar blue tones/i })
        .getAttribute("href"),
    ).toBe("/search?color=93%2C132%2C214");
  });

  it("reveals more representative photos and omits unknown-family search", () => {
    const photos = Array.from({ length: 7 }, (_value, index) => ({
      src: `/blue-${index}.jpg`,
      href: `/album/test#blue-${index}.jpg`,
      label: `Blue example ${index}`,
      swatch: `rgb(${index}, 132, 214)`,
    }));
    const stats = {
      colorCoverage: 0.5,
      colorStats: [
        { label: "Blue", count: 6 },
        { label: "Unknown", count: 2 },
      ],
      colorFamilyExamples: [
        { label: "Blue", count: 6, sharePercent: 75, photos },
        {
          label: "Unknown",
          count: 2,
          sharePercent: 25,
          photos: [{ src: "/unknown.jpg", href: "/album/test#unknown.jpg", label: "Unknown look" }],
        },
      ],
      colorYearRibbons: [],
    } as unknown as PhotoStats;

    render(<ExploreColourSection stats={stats} />);
    expect(screen.getByText("Available for 50% of archive")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Representative colour looks" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: /Blue example/ })).toHaveLength(6);
    expect(screen.getByRole("img", { name: "Blue example 0" })).toHaveAttribute("loading", "lazy");
    // The dominant-colour swatch backs the thumbnail while it loads.
    expect(screen.getByRole("img", { name: "Blue example 0" })).toHaveStyle({
      backgroundColor: "rgb(0, 132, 214)",
    });
    expect(screen.getByRole("img", { name: "Unknown look" })).not.toHaveStyle({
      backgroundColor: "rgb(0, 132, 214)",
    });
    expect(screen.queryByRole("img", { name: "Blue example 6" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More photos with blue tones" }));
    expect(screen.getByRole("img", { name: "Blue example 6" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Unknown look" })).toBeInTheDocument();
    const searchLinks = screen.getAllByRole("link", { name: "Search" });
    expect(searchLinks).toHaveLength(1);
    expect(searchLinks[0]).toHaveAttribute("href", "/search?color=93%2C132%2C214");
  });

  it("shows every colour family in colour order and keeps photo expansion", () => {
    const stats = {
      colorCoverage: 1,
      colorStats: [],
      colorYearRibbons: [],
      colorFamilyExamples: ["Blue", "Red", "Green", "Orange", "Cyan"].map((label) => ({
        label,
        count: 7,
        sharePercent: 20,
        photos: Array.from({ length: 7 }, (_, index) => ({
          src: `/${label}-${index}.jpg`,
          href: `/album/test#${label}-${index}`,
          label: `${label} ${index}`,
        })),
      })),
    } as unknown as PhotoStats;
    render(<ExploreColourSection stats={stats} />);
    expect(screen.getByRole("img", { name: "Cyan 0" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More colour families" })).toBeNull();
    const familySearchLinks = screen.getAllByRole("link", { name: "Search" });
    expect(familySearchLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/search?color=217%2C83%2C79",
      "/search?color=223%2C139%2C57",
      "/search?color=104%2C163%2C107",
      "/search?color=79%2C168%2C174",
      "/search?color=93%2C132%2C214",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "More photos with blue tones" }));
    expect(screen.getByRole("img", { name: "Cyan 0" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Blue 6" })).toBeInTheDocument();
  });

  it("renders colour history for populated and empty years", () => {
    const stats = {
      colorCoverage: 0,
      colorStats: [],
      colorFamilyExamples: [],
      colorYearRibbons: [
        {
          label: "2024",
          total: 10,
          dominantFamily: "Blue",
          accentFamily: "Green",
          accentCount: 4,
          slices: [
            {
              rgb: "rgb(1, 2, 3)",
              family: "Blue",
              accent: { family: "Green", rgb: "rgb(20, 160, 30)" },
              count: 4,
              position: 0.2,
              dateLabel: "March 2024",
              thumbSrc: "/blue.jpg",
              photoLabel: "Blue harbour",
            },
            {
              rgb: "rgb(9, 9, 9)",
              family: "Unknown",
              count: 1,
              position: 0.8,
              dateLabel: "October 2024",
              thumbSrc: "/unknown.jpg",
              photoLabel: "Unknown colour",
            },
          ],
        },
        {
          label: "2023",
          total: 0,
          dominantFamily: null,
          slices: [
            {
              rgb: "rgb(4, 5, 6)",
              family: "Red",
              count: 0,
              position: 0,
              dateLabel: "2023",
              thumbSrc: "/red.jpg",
              photoLabel: "Red scene",
            },
          ],
        },
        {
          label: "2022",
          total: 1,
          dominantFamily: "Unknown",
          slices: [],
        },
      ],
    } as unknown as PhotoStats;

    render(<ExploreColourSection stats={stats} />);
    expect(screen.getByRole("heading", { name: "Colour over time" })).toBeInTheDocument();
    expect(screen.getByTitle("Green around 2024: 4 photos (40%)")).toHaveAttribute(
      "href",
      "/search?color=104%2C163%2C107&facet=year%3A2024",
    );
    expect(screen.getByText("Green accents")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Dominant$/ }));

    expect(screen.getByTitle("Blue around 2024: 4 photos (40%)")).toHaveAttribute(
      "href",
      "/search?color=93%2C132%2C214&facet=year%3A2024",
    );
    // The archive renders ~900 of these segments. Fetching every preview up
    // front cost 81MB of images nobody had asked to see, so a segment's photo
    // is only requested once it is actually hovered or focused.
    expect(document.querySelector('img[alt="Blue harbour"]')).toBeNull();

    expect(document.querySelectorAll(".colorTimeTooltip")).toHaveLength(0);

    const blueSegment = screen.getByTitle("Blue around 2024: 4 photos (40%)");
    fireEvent.mouseEnter(blueSegment);
    expect(document.querySelector('img[alt="Blue harbour"]')).toHaveAttribute("src", "/blue.jpg");

    // Moving to another segment releases the first, so at most one preview is
    // ever in flight.
    fireEvent.mouseEnter(screen.getByTitle("Unknown around 2024: 1 photos (10%)"));
    expect(document.querySelector('img[alt="Blue harbour"]')).toBeNull();
    expect(document.querySelector('img[alt="Unknown colour"]')).not.toBeNull();

    // Keyboard users reach the same preview.
    fireEvent.focus(blueSegment);
    expect(document.querySelector('img[alt="Blue harbour"]')).not.toBeNull();
    expect(screen.getByTitle("Unknown around 2024: 1 photos (10%)")).toHaveAttribute(
      "href",
      "/search",
    );
    // One photograph is one sliver of the same width in every year: sized as a
    // share of its year, a year holding one frame drew it a bar wide.
    expect(screen.getByTitle("Red around 2023: 0 photos (0%)")).toHaveStyle({
      inlineSize: "var(--size-3)",
      left: "min(0%, calc(100% - var(--size-3)))",
    });
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(
      screen.getByText("Blue", { selector: ".colorTimeSummary span:last-child" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Unknown", { selector: ".colorTimeSummary span:last-child" })
        .previousElementSibling,
    ).toHaveStyle({
      backgroundColor: "var(--c-bg-contrast-light)",
    });
  });
});
