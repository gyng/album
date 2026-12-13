import { packStaticProps } from "./staticProps";
import { unpackStaticProps, tripLinks } from "../../util/staticProps";

it("keeps small page props and round trips large pages including custom links", () => {
  const small = { album: "日本" };
  expect(packStaticProps(small)).toBe(small);
  const photo = { album: "a", label: "photo.jpg", ...tripLinks("a", "photo.jpg") };
  const props = {
    title: "日".repeat(40000),
    trips: [{ days: [{ photos: [photo, { ...photo, href: "/special#clip", src: "/poster" }] }] }],
  };
  const packed = packStaticProps(props);
  expect(JSON.stringify(packed).length).toBeLessThan(1000);
  expect(unpackStaticProps(packed)).toEqual(props);
});

it("decodes compressed props in browsers without native Base64 support", () => {
  const props = { title: "夜空 🌌".repeat(15000) };
  const native = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
  try {
    Object.defineProperty(Uint8Array, "fromBase64", { value: undefined, configurable: true });
    expect(unpackStaticProps(packStaticProps(props))).toEqual(props);
  } finally {
    if (native) Object.defineProperty(Uint8Array, "fromBase64", native);
    else Reflect.deleteProperty(Uint8Array, "fromBase64");
  }
});
