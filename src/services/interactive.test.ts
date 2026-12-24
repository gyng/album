import { interactiveSrc, localPieceFolder } from "./interactive";

describe("interactiveSrc", () => {
  it("takes a secure address as it is, and a file from the album's published copy", () => {
    expect(interactiveSrc("art", "https://art.example/ripples/")).toBe(
      "https://art.example/ripples/",
    );
    expect(interactiveSrc("my art", "ripples/index.html")).toBe(
      "/data/albums/my%20art/.interactive/ripples/index.html",
    );
  });

  it.each([
    "http://art.example/",
    "javascript:alert(1)",
    "index.html",
    "../other/index.html",
    "a/../../index.html",
    "/etc/passwd",
    ".hidden/index.html",
  ])("refuses %s", (href) => {
    expect(interactiveSrc("art", href)).toBeNull();
    expect(localPieceFolder(href)).toBeNull();
  });
});
