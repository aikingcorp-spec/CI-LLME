// Screenshots of the public landing preview at desktop and phone widths, light and dark.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const base = process.env.SHOTS_URL || "https://vnbot-landing-v2.aiking-corp.workers.dev";
mkdirSync("shots", { recursive: true });
const browser = await chromium.launch();
const errors = [];
for (const [lang, path] of [["vi", "/"], ["en", "/en/"]]) {
  for (const [device, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]]) {
    for (const scheme of ["light", "dark"]) {
      if (lang === "en" && scheme === "dark") continue;
      const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on("console", (m) => m.type() === "error" && errors.push(`${lang}-${device}-${scheme}: ${m.text()}`));
      page.on("pageerror", (e) => errors.push(`${lang}-${device}-${scheme}: ${e.message}`));
      await page.goto(base + path, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) errors.push(`${lang}-${device}-${scheme}: horizontal overflow ${overflow}px`);
      await page.waitForTimeout(6000);
      await page.screenshot({ path: `shots/${lang}-${device}-${scheme}-top.png` });
      // Scroll through so reveal animations fire, then take the full page.
      const height = await page.evaluate(() => document.body.scrollHeight);
      for (let y = 0; y < height; y += 600) {
        await page.evaluate((v) => window.scrollTo({ top: v, behavior: "instant" }), y);
        await page.waitForTimeout(200);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.waitForTimeout(800);
      await page.screenshot({ path: `shots/${lang}-${device}-${scheme}-full.png`, fullPage: true });
      if (lang === "vi" && scheme === "light") {
        for (let i = 1; i < 4; i++) {
          await page.locator("[data-tab]").nth(i).click();
          await page.waitForTimeout(5500);
          await page.locator(".demo").screenshot({ path: `shots/vi-${device}-demo-tab${i + 1}.png` });
        }
      }
      await ctx.close();
    }
  }
}
await browser.close();
const { writeFileSync } = await import("node:fs");
writeFileSync("shots/report.txt", errors.length ? errors.join("\n") : "no console errors, no horizontal overflow");
console.log(errors.length ? errors.join("\n") : "clean");
