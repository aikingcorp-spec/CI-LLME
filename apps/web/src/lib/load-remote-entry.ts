import { fetchAuthCapabilities } from "./auth/auth-capabilities";

/** Older remote servers predate the capability flag and still publish their entry. */
export async function loadRemoteEntry(): Promise<unknown> {
  if ((await fetchAuthCapabilities()).remoteEntry === false) return null;
  const response = await fetch("/api/remote-entry");
  return response.ok ? response.json() : null;
}
