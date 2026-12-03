import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const distDir = join(here, "dist");
const workerPath = join(here, "dist-worker.mjs");
const manifestVersion = JSON.parse(readFileSync(join(here, "../../desktop/package.json"), "utf8")).version;

function runBuild(envOverrides = {}) {
  const env = { ...process.env };
  delete env.LANDING_CLOUD_COMMERCIAL_ENABLED;
  delete env.COMMERCE_DEMO;
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  execFileSync(process.execPath, ["build.mjs"], {
    cwd: here,
    env,
    stdio: "pipe",
  });
}

function walkHtmlFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkHtmlFiles(full));
    else if (entry.name.endsWith(".html")) files.push(full);
  }
  return files;
}

async function loadWorker(tag) {
  const mod = await import(`${pathToFileURL(workerPath).href}?v=${tag}-${Date.now()}`);
  return mod.default;
}

async function fetchWorkerText(worker, path) {
  const response = await worker.fetch(new Request(`https://vnbot.run${path}`));
  return {
    status: response.status,
    text: await response.text(),
  };
}

after(() => {
  // Always leave workspace build output in the default Public Free Release 03/12 mode.
  runBuild();
});

test("Public Free Release 03/12 build serves all routes cleanly without 404s or forbidden terminology", async () => {
  runBuild();
  const worker = await loadWorker("default");

  const expectedRoutes = [
    "/",
    "/en/",
    "/dieu-khoan",
    "/dieu-khoan/",
    "/terms",
    "/terms/",
    "/en/terms/",
    "/quyen-rieng-tu",
    "/quyen-rieng-tu/",
    "/privacy",
    "/privacy/",
    "/en/privacy/",
    "/pricing",
    "/pricing/",
    "/bang-gia/",
    "/en/pricing/",
    "/support",
    "/support/",
    "/en/support/",
    "/kho-bot/",
    "/en/kho-bot/",
    "/tu-van-hanh/",
    "/en/tu-van-hanh/",
    "/doanh-nghiep/",
    "/en/doanh-nghiep/",
  ];

  for (const route of expectedRoutes) {
    const res = await fetchWorkerText(worker, route);
    assert.equal(res.status, 200, `Expected HTTP 200 for ${route}, got ${res.status}`);
  }

  const homeVi = await fetchWorkerText(worker, "/");
  assert.match(homeVi.text, /href="\/#tai-ve"/, "VI primary CTA should target /#tai-ve");
  assert.doesNotMatch(
    homeVi.text,
    /class="btn btn-primary[^"]*" href="https:\/\/app\.vnbot\.run\/sign-up"/,
    "Default release should not route primary CTA to hosted cloud sign-up",
  );
  assert.match(homeVi.text, /id="tai-ve"/);
  for (const artifact of [
    `VNBot-${manifestVersion}.msi`,
    `VNBot-Setup-${manifestVersion}.exe`,
    `VNBot-${manifestVersion}-universal.dmg`,
    `VNBot-${manifestVersion}.AppImage`,
    `vnbot_${manifestVersion}_amd64.deb`,
    "SHA256SUMS.txt",
  ]) {
    assert.ok(homeVi.text.includes(artifact), `Missing installer artifact ${artifact} in #tai-ve`);
  }
  assert.doesNotMatch(homeVi.text, /dl-preview-notice/, "Official landing must not show preview installer notice");
  assert.match(homeVi.text, /More info/);
  assert.match(homeVi.text, /Run anyway/);
  assert.match(homeVi.text, /Open Anyway/);
  assert.match(homeVi.text, /Get-FileHash/);
  assert.match(homeVi.text, /shasum -a 256/);
  assert.match(homeVi.text, /sha256sum/);
  assert.match(homeVi.text, /Sắp ra mắt/);

  const homeEn = await fetchWorkerText(worker, "/en/");
  assert.match(homeEn.text, /href="\/en\/#tai-ve"/, "EN primary CTA should target /en/#tai-ve");
  assert.match(homeEn.text, /Coming soon/);

  const pricingVi = await fetchWorkerText(worker, "/bang-gia/");
  assert.match(pricingVi.text, /Sắp ra mắt/);
  assert.match(pricingVi.text, /aria-disabled="true"/);
  assert.doesNotMatch(pricingVi.text, /https:\/\/app\.vnbot\.run\/sign-up/);

  const pricingAlias = await fetchWorkerText(worker, "/pricing/");
  assert.match(pricingAlias.text, /Sắp ra mắt/);

  const selfHostVi = await fetchWorkerText(worker, "/tu-van-hanh/");
  assert.match(selfHostVi.text, /tài khoản chưa có gói Cloud/);
  assert.match(selfHostVi.text, /id="aiking-hostinger"/);
  assert.doesNotMatch(selfHostVi.text, /vX\.Y\.Z/);

  const hostingerVi = await fetchWorkerText(worker, "/hostinger/");
  assert.equal(hostingerVi.status, 200);
  assert.match(hostingerVi.text, /id="aiking-hostinger"/);
  assert.doesNotMatch(hostingerVi.text, /LANDING_SERVER_COMPOSE_URL/);
  assert.doesNotMatch(hostingerVi.text, /href="https:\/\/dl\.vnbot\.run\/server\//);
  assert.match(hostingerVi.text, /chưa có/);

  const hostingerInstallVi = await fetchWorkerText(worker, "/hostinger/install/");
  assert.equal(hostingerInstallVi.status, 200);
  assert.doesNotMatch(hostingerInstallVi.text, /LANDING_SERVER_COMPOSE_URL/);
  assert.doesNotMatch(hostingerInstallVi.text, /href="https:\/\/dl\.vnbot\.run\/server\//);
  assert.match(hostingerInstallVi.text, /chưa có/);

  assert.match(homeVi.text, /id="aiking-hostinger"/, "Home must always display the AIKING x Hostinger partner section");
  assert.match(homeEn.text, /id="aiking-hostinger"/, "EN home must always display the AIKING x Hostinger partner section");

  const selfHostEn = await fetchWorkerText(worker, "/en/tu-van-hanh/");
  assert.match(selfHostEn.text, /account without a Cloud plan/);
  assert.doesNotMatch(selfHostEn.text, /vX\.Y\.Z/);

  const supportVi = await fetchWorkerText(worker, "/support/");
  assert.match(supportVi.text, /hello@vnbot\.run/);

  const termsVi = await fetchWorkerText(worker, "/dieu-khoan/");
  assert.match(termsVi.text, /AIKING/);
  assert.match(termsVi.text, /hello@vnbot\.run/);

  const privacyVi = await fetchWorkerText(worker, "/quyen-rieng-tu/");
  assert.match(privacyVi.text, /AIKING/);

  const khoVi = await fetchWorkerText(worker, "/kho-bot/");
  const botRows = khoVi.text.match(/data-market-item/g) ?? [];
  assert.equal(botRows.length, 22, "Production /kho-bot/ must render all 22 free Vietnamese bots");
  assert.match(khoVi.text, /Tải app để cài/);

  const packagesJson = JSON.parse(readFileSync(join(distDir, "kho-bot/packages.json"), "utf8"));
  assert.equal(packagesJson.templates.length, 22);
  assert.ok(packagesJson.templates.every((tpl) => tpl.demo === false && tpl.access === "free"));

  for (const htmlFile of walkHtmlFiles(distDir)) {
    const html = readFileSync(htmlFile, "utf8");
    assert.doesNotMatch(html, /cloud free/i, `Forbidden phrase "Cloud Free" in ${htmlFile}`);
    assert.doesNotMatch(html, /vX\.Y\.Z/i, `Placeholder vX.Y.Z in ${htmlFile}`);
    assert.doesNotMatch(html, /rakazo/i, `Legacy brand rakazo in ${htmlFile}`);
    assert.doesNotMatch(html, /LANDING_SERVER_COMPOSE_URL/, `Internal env var leaked in ${htmlFile}`);
    assert.doesNotMatch(
      html,
      /(?:tắt|vô hiệu hóa|disable)\s*(?:Windows\s*)?(?:Defender|antivirus|phần mềm diệt virus)/i,
      `Unsafe antivirus-disabling guidance in ${htmlFile}`,
    );
  }
});

test("Commercial toggle LANDING_CLOUD_COMMERCIAL_ENABLED=true enables Cloud sign-up CTAs and commercial pricing", async () => {
  runBuild({ LANDING_CLOUD_COMMERCIAL_ENABLED: "true" });
  const worker = await loadWorker("commercial");

  const homeVi = await fetchWorkerText(worker, "/");
  assert.match(homeVi.text, /href="https:\/\/app\.vnbot\.run\/sign-up"/);
  assert.match(homeVi.text, /id="tai-ve"/);
  assert.match(homeVi.text, /id="aiking-hostinger"/);
  assert.match(homeVi.text, /199\.000đ/);

  const pricingVi = await fetchWorkerText(worker, "/bang-gia/");
  assert.match(pricingVi.text, /199\.000đ/);
  assert.match(pricingVi.text, /599\.000đ/);

  for (const legalRoute of ["/dieu-khoan/", "/terms/", "/quyen-rieng-tu/", "/privacy/", "/pricing/", "/support/", "/hostinger/", "/hostinger/install/"]) {
    const res = await fetchWorkerText(worker, legalRoute);
    assert.equal(res.status, 200, `Expected HTTP 200 for ${legalRoute} in commercial build`);
  }
});

test("LANDING_DESKTOP_VERSION synchronizes download artifacts and release copy cleanly for 0.6.0", async () => {
  runBuild({ LANDING_DESKTOP_VERSION: "0.6.0" });
  const worker = await loadWorker("v060");
  const homeVi = await fetchWorkerText(worker, "/");
  for (const artifact of [
    "VNBot-0.6.0.msi",
    "VNBot-Setup-0.6.0.exe",
    "VNBot-0.6.0-universal.dmg",
    "VNBot-0.6.0.AppImage",
    "vnbot_0.6.0_amd64.deb",
  ]) {
    assert.ok(homeVi.text.includes(artifact), `Missing 0.6.0 artifact ${artifact}`);
  }
  assert.doesNotMatch(homeVi.text, /\b0\.5\.1\b/, "No stale 0.5.1 version when cutting 0.6.0");
});
