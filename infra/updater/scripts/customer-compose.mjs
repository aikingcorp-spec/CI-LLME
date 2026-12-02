// Release tooling. Start with the same services, resource limits and health checks
// used by the pull-based installer. The output is one portable Compose document.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parse, stringify } from "yaml";

const topology = new URL("../../compose/docker-compose.images.yml", import.meta.url);
const production = new URL("../../compose/docker-compose.prod.yml", import.meta.url);
const keyInstaller = new URL("./install-customer-keys.mjs", import.meta.url);
const complete = { condition: "service_completed_successfully" };

function required(name) {
  return `\${${name}:?Set ${name} in the project environment}`;
}

export function customerCompose(appImage, computerImage) {
  for (const image of [appImage, computerImage]) {
    if (!/^[a-z0-9.-]+\/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$/.test(image)) {
      throw new Error("Customer releases require digest-pinned images.");
    }
  }
  const { services, volumes, networks } = parse(readFileSync(topology, "utf8"), { merge: true });
  delete services.updater;
  delete services["tailscale-ingress"];
  delete volumes["tailscale-ingress-state"];
  delete networks.control;
  const domain = required("VNBOT_DOMAIN");
  const origin = `https://${domain}`;
  const common = {
    NODE_ENV: "production",
    WAKEUP_DRIVER: "graphile",
    AGENT_RUNTIME: "pi",
    SECRET_STORE: "encrypted",
    CONTENT_ENCRYPTION: "on",
    DATA_DIR: "/data",
    SANDBOX_PROVIDER: "docker",
    SANDBOX_SUPERVISOR_URL: "http://supervisor:7091",
    API_URL: origin,
    WEB_ORIGIN: origin,
    SMTP_URL: required("SMTP_URL"),
    EMAIL_FROM: required("EMAIL_FROM"),
  };
  const runtimeDatabase = "postgres://rakazo_app:$$(cat /keys/database/value)@postgres:5432/vnbot";
  const ownerDatabase = "postgres://vnbot:$$(cat /keys/owner/value)@postgres:5432/vnbot";
  const secrets = {
    ENCRYPTION_KEY: "encryption",
    BETTER_AUTH_SECRET: "auth",
    SANDBOX_SUPERVISOR_TOKEN: "supervisor",
    SCREEN_PROXY_SECRET: "screen",
  };
  function withKeys(service, names, databaseUrls = {}) {
    const exports = Object.entries(databaseUrls);
    const mounts = new Set();
    if ("DATABASE_URL" in databaseUrls) mounts.add("database");
    if ("DATABASE_MIGRATION_URL" in databaseUrls) mounts.add("owner");
    for (const name of names) {
      mounts.add(secrets[name]);
      exports.push([name, `$$(cat /keys/${secrets[name]}/value)`]);
    }
    const command = exports.map(([name, value]) => `${name}="${value}"\nexport ${name}`).join("\n");
    service.command = ["sh", "-ec", `${command}\nexec "$$@"`, "vnbot", ...service.command];
    service.volumes ??= [];
    for (const key of mounts) service.volumes.push(`key-${key}:/keys/${key}:ro`);
    service.depends_on = { ...service.depends_on, keys: complete };
  }
  for (const name of ["api", "worker", "web", "migrate", "supervisor"])
    services[name].image = appImage;
  services.computer.image = computerImage;
  const keyNames = ["owner", "database", ...Object.values(secrets)];
  volumes["key-seed"] = null;
  for (const key of keyNames) volumes[`key-${key}`] = null;
  services.keys = {
    image: appImage,
    user: "0:0",
    network_mode: "none",
    restart: "no",
    cap_drop: ["ALL"],
    security_opt: ["no-new-privileges:true"],
    command: [
      "node",
      "--input-type=module",
      "-e",
      readFileSync(keyInstaller, "utf8").replaceAll("$", () => "$$"),
    ],
    volumes: ["key-seed:/keys/seed", ...keyNames.map((key) => `key-${key}:/keys/${key}`)],
  };
  const pg = services.postgres;
  pg.image = pg.image.match(/:-([^}]+)}/)[1];
  pg.environment = {
    POSTGRES_DB: "vnbot",
    POSTGRES_USER: "vnbot",
    POSTGRES_PASSWORD_FILE: "/keys/owner/value",
  };
  pg.volumes.push("key-owner:/keys/owner:ro");
  pg.depends_on = { keys: complete };
  pg.healthcheck.test = ["CMD", "pg_isready", "-U", "vnbot", "-d", "vnbot"];
  services["data-init"].image = "busybox:1";
  const { api, worker, web, supervisor, migrate } = services;
  api.environment = {
    ...common,
    API_HOST: "0.0.0.0",
    BETTER_AUTH_URL: origin,
    AUTH_PASSWORD_ENABLED: "false",
    SIGNUPS_ENABLED: "true",
    SIGNUP_ALLOWLIST: required("VNBOT_OWNER_EMAIL"),
  };
  worker.environment = common;
  migrate.environment = { NODE_ENV: "production" };
  web.environment = {
    NODE_ENV: "production",
    RAYON_NUM_THREADS: "4",
    API_PROXY_TARGET: "http://api:3100",
    RAKAZO_HOST: domain,
  };
  supervisor.environment = {
    NODE_ENV: "production",
    DATA_DIR: "/data",
    SUPERVISOR_HOST: "0.0.0.0",
    SUPERVISOR_PORT: "7091",
    DOCKER_SOCKET: "/var/run/docker.sock",
    RAKAZO_COMPUTER_IMAGE: computerImage,
    SANDBOX_SCREEN_NETWORK: "isolated",
    SANDBOX_COMPUTER_EGRESS: "restricted",
  };
  withKeys(api, Object.keys(secrets), { DATABASE_URL: runtimeDatabase });
  withKeys(worker, ["ENCRYPTION_KEY", "SANDBOX_SUPERVISOR_TOKEN"], {
    DATABASE_URL: runtimeDatabase,
  });
  withKeys(web, ["SCREEN_PROXY_SECRET"]);
  withKeys(supervisor, ["SANDBOX_SUPERVISOR_TOKEN"]);
  withKeys(migrate, [], { DATABASE_URL: runtimeDatabase, DATABASE_MIGRATION_URL: ownerDatabase });
  delete api.ports;
  delete web.ports;
  const caddyImage = parse(readFileSync(production, "utf8"), { merge: true }).services.caddy.image;
  services.https = {
    image: caddyImage.match(/:-([^}]+)}/)[1],
    restart: "unless-stopped",
    command: ["caddy", "reverse-proxy", "--from", domain, "--to", "web:5173"],
    ports: ["80:80", "443:443"],
    networks: ["app"],
    volumes: ["certificates:/data"],
    depends_on: { web: { condition: "service_started" } },
  };
  volumes.certificates = null;
  return stringify(
    { name: "vnbot", services, volumes, networks },
    { aliasDuplicateObjects: false, lineWidth: 0 },
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.stdout.write(customerCompose(process.argv[2], process.argv[3]));
}
