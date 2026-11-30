/** The side of the square a photo is shrunk to before its colors are counted. */
const SAMPLE_SIZE = 32;
/** Hue buckets: wide enough that one hood or shirt lands in one bucket. */
const HUE_BUCKETS = 24;
/** A color must cover this share of the photo to be its color; skin and hair in a dark photo do not. */
const DOMINANT_SHARE = 0.25;

/**
 * The photo's own color, as a hex a glow can wear, from RGBA pixels: grays, near black, near
 * white and see-through pixels are skipped, and the hue covering the most saturated area wins
 * if it covers enough of the photo. Its tone stays the photo's, only lit enough to glow. Null
 * when no color dominates, as in a black-and-white or mostly gray photo.
 */
export function vividColorFromPixels(pixels: Uint8ClampedArray): string | null {
  const weight = new Float64Array(HUE_BUCKETS);
  const count = new Float64Array(HUE_BUCKETS);
  let opaque = 0;
  const red = new Float64Array(HUE_BUCKETS);
  const green = new Float64Array(HUE_BUCKETS);
  const blue = new Float64Array(HUE_BUCKETS);
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if ((pixels[index + 3] ?? 0) < 200) continue;
    opaque++;
    const r = (pixels[index] ?? 0) / 255;
    const g = (pixels[index + 1] ?? 0) / 255;
    const b = (pixels[index + 2] ?? 0) / 255;
    const { hue, saturation, lightness } = toHsl(r, g, b);
    if (saturation < 0.25 || lightness < 0.15 || lightness > 0.9) continue;
    const bucket = Math.floor((hue / 360) * HUE_BUCKETS) % HUE_BUCKETS;
    weight[bucket] = (weight[bucket] ?? 0) + saturation;
    count[bucket] = (count[bucket] ?? 0) + 1;
    red[bucket] = (red[bucket] ?? 0) + r * saturation;
    green[bucket] = (green[bucket] ?? 0) + g * saturation;
    blue[bucket] = (blue[bucket] ?? 0) + b * saturation;
  }
  let best = -1;
  for (let bucket = 0; bucket < HUE_BUCKETS; bucket++) {
    if ((weight[bucket] ?? 0) > (best < 0 ? 0 : (weight[best] ?? 0))) best = bucket;
  }
  const total = best < 0 ? 0 : (weight[best] ?? 0);
  if (total === 0 || (count[best] ?? 0) < opaque * DOMINANT_SHARE) return null;
  const { hue, saturation, lightness } = toHsl(
    (red[best] ?? 0) / total,
    (green[best] ?? 0) / total,
    (blue[best] ?? 0) / total,
  );
  return hslToHex(hue, Math.min(saturation * 1.3, 0.9), Math.min(Math.max(lightness, 0.5), 0.65));
}

function toHsl(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0, lightness };
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const hue =
    max === r
      ? 60 * (((g - b) / delta + 6) % 6)
      : max === g
        ? 60 * ((b - r) / delta + 2)
        : 60 * ((r - g) / delta + 4);
  return { hue, saturation, lightness };
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60
      ? [chroma, x, 0]
      : hue < 120
        ? [x, chroma, 0]
        : hue < 180
          ? [0, chroma, x]
          : hue < 240
            ? [0, x, chroma]
            : hue < 300
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const channel = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

/** Reads a photo's glow color in the browser; null when it has none or cannot be decoded. */
export async function readPhotoColor(imageUrl: string): Promise<string | null> {
  const image = new Image();
  if (typeof image.decode !== "function") return null;
  image.src = imageUrl;
  try {
    await image.decode();
  } catch (error) {
    // A photo the browser cannot decode has no color to read; the bot keeps its own.
    if (error instanceof DOMException && error.name === "EncodingError") return null;
    throw error;
  }
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  return vividColorFromPixels(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data);
}
