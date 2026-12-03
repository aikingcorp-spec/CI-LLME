import { parse } from "yaml";
import { customerCompose } from "./customer-compose.mjs";

const manifestTypes = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
].join(", ");

export async function publicImage(repository, reference, request = fetch) {
  const tokenUrl = new URL("https://ghcr.io/token");
  tokenUrl.search = new URLSearchParams({
    service: "ghcr.io",
    scope: `repository:${repository}:pull`,
  });
  const response = await request(tokenUrl, { signal: AbortSignal.timeout(15000) });
  if (!response.ok)
    throw new Error(`Anonymous image access denied for ${repository} (HTTP ${response.status})`);
  const { token } = await response.json();
  const manifest = await request(`https://ghcr.io/v2/${repository}/manifests/${reference}`, {
    headers: { Accept: manifestTypes, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!manifest.ok)
    throw new Error(`Missing public image manifest for ${repository} (HTTP ${manifest.status})`);
  const digest = manifest.headers.get("docker-content-digest");
  if (
    !/^sha256:[a-f0-9]{64}$/.test(digest) ||
    (reference.startsWith("sha256:") && digest !== reference)
  ) {
    throw new Error(`Unexpected release digest for ${repository}`);
  }
  const { manifests } = await manifest.json();
  if (
    !["amd64", "arm64"].every((arch) =>
      manifests?.some(({ platform }) => platform?.os === "linux" && platform.architecture === arch),
    )
  ) {
    throw new Error(`Missing Linux architecture for ${repository}`);
  }
  return `ghcr.io/${repository}@${digest}`;
}

export async function resolveCustomerRelease(rawUrl, request = fetch) {
  const url = new URL(rawUrl);
  if (
    url.origin !== "https://dl.vnbot.run" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/server\/v\d+\.\d+\.\d+\/docker-compose\.yml$/.test(url.pathname)
  ) {
    throw new Error("Expected a versioned Compose release on dl.vnbot.run.");
  }
  const result = await request(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!result.ok) throw new Error(`Public Compose release unavailable (HTTP ${result.status})`);
  const yaml = await result.text();
  const { services } = parse(yaml);
  const images = [services?.api?.image, services?.computer?.image];
  for (const [i, image] of images.entries()) {
    const role = ["app", "computer"][i];
    const match =
      /^ghcr\.io\/(aikingcorp-spec\/[a-z0-9._-]+\/(app|computer))@(sha256:[a-f0-9]{64})$/.exec(
        image,
      );
    if (!match || match[2] !== role) throw new Error(`Expected AIKING ${role} release image.`);
    await publicImage(match[1], match[3], request);
  }
  if (customerCompose(...images) !== yaml)
    throw new Error("Server release differs from the reviewed Compose distribution.");
  const deploy = new URL("https://www.hostinger.com/docker-hosting");
  deploy.search = new URLSearchParams({ compose_url: url.href, REFERRALCODE: "SLJAIKINGASO" });
  return { compose: url.href, deploy: deploy.href };
}
