import { describe, expect, it } from "vitest";
import { readPhotoColor, vividColorFromPixels } from "./photo-glow-color.js";

/** RGBA pixels: `count` of each color, in order. */
function pixels(...runs: Array<[r: number, g: number, b: number, count: number, a?: number]>) {
  const out: number[] = [];
  for (const [r, g, b, count, a = 255] of runs) {
    for (let i = 0; i < count; i++) out.push(r, g, b, a);
  }
  return new Uint8ClampedArray(out);
}

function hue(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  return max === r
    ? 60 * (((g - b) / d + 6) % 6)
    : max === g
      ? 60 * ((b - r) / d + 2)
      : 60 * ((r - g) / d + 4);
}

describe("vividColorFromPixels", () => {
  it("picks the color covering the most of the photo, not the gray around it", () => {
    // An orange hood over a dark gray background with a little blue.
    const color = vividColorFromPixels(
      pixels([60, 60, 60, 500], [230, 110, 40, 300], [40, 90, 220, 80]),
    );
    expect(color).toMatch(/^#[0-9a-f]{6}$/);
    expect(hue(color ?? "")).toBeGreaterThan(15);
    expect(hue(color ?? "")).toBeLessThan(35);
  });

  it("follows a blue photo to a blue glow", () => {
    const color = vividColorFromPixels(pixels([30, 120, 230, 400], [240, 240, 240, 400]));
    expect(hue(color ?? "")).toBeGreaterThan(200);
    expect(hue(color ?? "")).toBeLessThan(225);
  });

  it("leaves a mostly dark or gray portrait without a hue, so skin and hair do not turn it orange", () => {
    // Black clothes, a gray street, a white sky, and a face and brown hair over a fifth of it.
    const portrait = pixels(
      [20, 20, 22, 300],
      [130, 130, 135, 250],
      [235, 235, 238, 120],
      [220, 170, 140, 110],
      [90, 60, 45, 70],
    );
    expect(vividColorFromPixels(portrait)).toBeNull();
  });

  it("keeps the photo's own tone instead of forcing a loud one", () => {
    // A soft peach covering most of the photo stays soft.
    const color = vividColorFromPixels(pixels([230, 190, 170, 600], [40, 40, 40, 200])) ?? "";
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
    expect(Math.max(r ?? 0, g ?? 0, b ?? 0) - Math.min(r ?? 0, g ?? 0, b ?? 0)).toBeLessThan(150);
  });

  it("finds nothing in a gray, black-and-white or see-through photo", () => {
    expect(vividColorFromPixels(pixels([128, 128, 128, 100], [10, 10, 10, 100]))).toBeNull();
    expect(vividColorFromPixels(pixels([230, 110, 40, 100, 0]))).toBeNull();
    expect(vividColorFromPixels(new Uint8ClampedArray())).toBeNull();
  });
});

describe("readPhotoColor", () => {
  it("returns null when Image lacks decode()", async () => {
    const previous = globalThis.Image;
    globalThis.Image = class {
      src = "";
    } as unknown as typeof Image;
    try {
      await expect(readPhotoColor("https://example.test/photo.png")).resolves.toBeNull();
    } finally {
      globalThis.Image = previous;
    }
  });
});
