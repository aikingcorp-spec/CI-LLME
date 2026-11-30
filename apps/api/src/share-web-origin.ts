import { bestEffort } from "@rakazo/logging";
import type { RouterContext } from "./routes/context.js";

function remoteZoneFromPortal(portalOrigin: string | undefined): string | null {
  if (!portalOrigin) return null;
  try {
    const url = new URL(portalOrigin);
    if (url.protocol !== "https:") return null;
    return url.hostname.startsWith("app.") ? url.hostname.slice(4) : url.hostname;
  } catch {
    return null;
  }
}

/** Resolves the public origin for share links, preferring a remote-enabled host over localhost. */
export async function resolveShareWebOrigin(
  deps: Pick<RouterContext["deps"], "env" | "localDeviceId" | "remoteRegistry">,
): Promise<string> {
  const zone = remoteZoneFromPortal(deps.env.remotePortalOrigin);
  if (!deps.localDeviceId || !deps.remoteRegistry || !zone) return deps.env.webOrigin;
  const listed = await bestEffort("resolve remote share origin", deps.remoteRegistry.list());
  const device = listed?.portal.devices.find((item) => item.deviceId === deps.localDeviceId);
  if (!device?.remoteEnabled || !/^h[a-f0-9]{32}$/.test(device.logicalHost)) {
    return deps.env.webOrigin;
  }
  return `https://${device.logicalHost}.${zone}`;
}
