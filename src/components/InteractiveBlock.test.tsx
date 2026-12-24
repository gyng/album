/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import type { InteractiveBlock } from "../services/types";
import { InteractiveBlockEl } from "./InteractiveBlock";

const piece = (id: string, title: string): InteractiveBlock => ({
  kind: "interactive",
  id,
  data: { type: "interactive", href: `${id}/index.html`, poster: id, title },
  _build: {
    src: `https://art.example/${id}/`,
    width: 1600,
    height: 900,
    srcset: [{ src: `/${id}@800.avif`, width: 800, height: 450 }],
  },
});

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("runs a piece only when asked, one at a time, sealed off from the page", () => {
  render(
    <>
      <InteractiveBlockEl block={piece("a.png", "First")} />
      <InteractiveBlockEl block={piece("b.png", "Second")} />
    </>,
  );
  expect(document.querySelector("iframe")).toBeNull();

  press("Play First");
  const frame = screen.getByTitle("First");
  expect(frame.getAttribute("src")).toBe("https://art.example/a.png/");
  expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");

  press("Restart First");
  expect(screen.getByTitle("First")).not.toBe(frame);

  press("Play Second");
  expect(screen.queryByTitle("First")).toBeNull();

  press("Stop Second");
  expect(document.querySelector("iframe")).toBeNull();
});
