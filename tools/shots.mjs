// Screenshots of the public landing preview at desktop and phone widths, light and dark.
import http from "node:http";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

let base = process.env.SHOTS_URL || "https://vnbot-landing-v2.aiking-corp.workers.dev";
let server = null;
if (existsSync("tools/dist-worker.mjs")) {
  const mod = await import(pathToFileURL("tools/dist-worker.mjs").href);
  server = http.createServer(async (req, res) => {
    try {
      const response = await mod.default.fetch(new Request(`http://127.0.0.1${req.url}`, { method: req.method }));
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  console.log("Serving local dist-worker.mjs at", base);
}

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
      page.on("response", (r) => r.status() >= 400 && errors.push(`${lang}-${device}-${scheme}: HTTP ${r.status()} ${r.url()}`));
      await page.goto(base + path, { waitUntil: "networkidle" });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) errors.push(`${lang}-${device}-${scheme}: horizontal overflow ${overflow}px`);
      await page.waitForTimeout(5500);
      const frame = page.frames().find((f) => f !== page.mainFrame());
      if (frame) {
        const innerOverflow = await frame.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (innerOverflow > 0) errors.push(`${lang}-${device}-${scheme}: iframe overflow ${innerOverflow}px`);
      } else {
        errors.push(`${lang}-${device}-${scheme}: demo iframe missing`);
      }
      await page.screenshot({ path: `shots/${lang}-${device}-${scheme}-top.png` });
      await page.locator(".demo").scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await page.locator(".demo").screenshot({ path: `shots/${lang}-${device}-${scheme}-demo-tab1.png` });
      // Scroll through so reveal animations fire, then take the full page.
      const height = await page.evaluate(() => document.body.scrollHeight);
      for (let y = 0; y < height; y += 600) {
        await page.evaluate((v) => window.scrollTo({ top: v, behavior: "instant" }), y);
        await page.waitForTimeout(150);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.waitForTimeout(600);
      await page.screenshot({ path: `shots/${lang}-${device}-${scheme}-full.png`, fullPage: true });
      if (lang === "vi" && scheme === "light") {
        await page.locator(".demo").scrollIntoViewIfNeeded();
        for (let i = 1; i < 4; i++) {
          await page.locator("[data-tab]").nth(i).click();
          if (i === 3 && device === "desktop") {
            await page.waitForTimeout(1300);
            await page.locator(".demo").screenshot({ path: `shots/vi-${device}-demo-tab4-dialog.png` });
            await page.waitForTimeout(4200);
          } else {
            await page.waitForTimeout(5200);
          }
          await page.locator(".demo").screenshot({ path: `shots/vi-${device}-demo-tab${i + 1}.png` });
        }
        if (device === "desktop") {
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
          await page.locator("[data-theme-toggle]").click();
          await page.waitForTimeout(300);
          const flipped = await frame.evaluate(() => document.documentElement.dataset.theme);
          if (flipped !== "dark") errors.push(`theme toggle sync failed: got ${flipped}`);
        }
      }
      await ctx.close();
    }
  }
}
await browser.close();
if (server) server.close();
writeFileSync("shots/report.txt", errors.length ? errors.join("\n") : "no console errors, no horizontal overflow");
console.log(errors.length ? errors.join("\n") : "clean");
