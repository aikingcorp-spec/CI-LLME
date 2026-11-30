import { useEffect, useState } from "react";

/** The rim of a photo with no color of its own: silver, so it still shines without a hue. */
export const NEUTRAL_GLOW = "#d4d4d8";

/** One answer per photo for the whole page: a list shows the same bot many times. */
const found = new Map<string, string | null>();

/** The glow color a bot's photo gives itself; silver until it is read, or if it has none. */
export function usePhotoGlowColor(imageUrl: string): string {
  const [color, setColor] = useState(() => found.get(imageUrl));
  useEffect(() => {
    if (found.has(imageUrl)) {
      setColor(found.get(imageUrl));
      return;
    }
    let current = true;
    // Few bots wear a photo, so the color reader loads only when one shows.
    void import("./photo-glow-color.js")
      .then(({ readPhotoColor }) => readPhotoColor(imageUrl))
      .then((next) => {
        found.set(imageUrl, next);
        if (current) setColor(next);
      });
    return () => {
      current = false;
    };
  }, [imageUrl]);
  return color ?? NEUTRAL_GLOW;
}
