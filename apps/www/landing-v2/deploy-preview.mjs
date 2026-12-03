// Uploads dist-worker.mjs as the separate preview Worker "vnbot-landing-v2" and turns on its
// workers.dev address. Never touches vnbot-landing, routes or DNS. Credentials are read from
// CF_CREDENTIALS_FILE ({accountId, apiToken}) and never printed.
// Usage: CF_CREDENTIALS_FILE=... node apps/www/landing-v2/deploy-preview.mjs [--check]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "vnbot-landing-v2";
const here = dirname(fileURLToPath(import.meta.url));
const { accountId, apiToken } = JSON.parse(readFileSync(process.env.CF_CREDENTIALS_FILE, "utf8"));
const api = (path, init = {}) =>
  fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${apiToken}`, ...(init.headers ?? {}) },
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

const list = await api("/workers/scripts");
if (list.status !== 200) throw new Error(`cannot list workers: HTTP ${list.status}`);
const names = list.body.result.map((s) => s.id);
console.log(`token can list ${names.length} workers; ${NAME} exists: ${names.includes(NAME)}`);
if (process.argv.includes("--check")) process.exit(0);

const form = new FormData();
form.append(
  "metadata",
  new Blob([JSON.stringify({ main_module: "worker.mjs", compatibility_date: "2026-10-01" })], { type: "application/json" }),
  "metadata.json",
);
form.append(
  "worker.mjs",
  new Blob([readFileSync(join(here, "dist-worker.mjs"))], { type: "application/javascript+module" }),
  "worker.mjs",
);
const put = await api(`/workers/scripts/${NAME}`, { method: "PUT", body: form });
if (put.status !== 200) throw new Error(`upload failed: HTTP ${put.status} ${JSON.stringify(put.body?.errors ?? [])}`);
const sub = await api(`/workers/scripts/${NAME}/subdomain`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ enabled: true, previews_enabled: false }),
});
const account = await api("/workers/subdomain");
console.log(`uploaded; workers.dev enabled: HTTP ${sub.status}; url: https://${NAME}.${account.body?.result?.subdomain}.workers.dev/`);
