// This module runs at build time. Desktop artifacts and a server release have
// independent release cycles; a desktop installer cannot deploy a VPS.
import { vi } from "./content.mjs";
import { resolveCustomerRelease } from "../../../infra/updater/scripts/server-release.mjs";

const server = process.env.LANDING_SERVER_COMPOSE_URL
  ? await resolveCustomerRelease(process.env.LANDING_SERVER_COMPOSE_URL)
  : null;

export const serverRelease = {
  isLive: Boolean(server),
  composeUrl: server?.compose ?? null,
  firewallUrl: server?.compose ? new URL("computer-network.sh", server.compose).href : null,
  deployUrl: server?.deploy ?? null,
};

export function downloadOptions(lang) {
  const desktop = vi.links.downloads;
  return [
    { id: "windows", label: "Windows", href: desktop.windows },
    { id: "mac", label: "macOS", href: desktop.mac },
    { id: "linux", label: "Linux", href: desktop.linux },
    { id: "docker", label: lang === "en" ? "Docker (Linux VPS)" : "Docker (VPS Linux)", href: server?.compose ?? null },
    { id: "hostinger", label: lang === "en" ? "Deploy on Hostinger" : "Triển khai trên Hostinger", href: server?.deploy ?? null },
  ];
}
