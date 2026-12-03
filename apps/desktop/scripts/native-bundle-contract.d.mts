export function nativeBundleFiles(platform?: NodeJS.Platform): string[];

export function nativeBundleManifest(input: { platform: NodeJS.Platform; arch: string }): {
  version: 1;
  platform: NodeJS.Platform;
  arch: string;
  postgresMajor: 18;
  files: Record<string, true>;
};

export function isNativePostgresVersion(text: string): boolean;

export const WINDOWS_LINKS_FILE: "windows-links.json";

type WindowsRuntimeLink = { link: string; target: string };

export function validateWindowsRuntimeLinks(links: unknown): WindowsRuntimeLink[];

export function parseWindowsRuntimeManifest(raw: string): {
  digest: string;
  links: WindowsRuntimeLink[];
};

export function inspectWindowsRuntime(
  root: string,
  links: readonly WindowsRuntimeLink[],
  options?: { copyTo?: string; materialized?: boolean; signal?: AbortSignal },
): Promise<string>;

export const WINDOWS_MSVC_RUNTIME_DLLS: readonly string[];

export const SUPERVISOR_ENTRY: "infra/sandboxes/supervisor/dist/index.js";

export const COMPUTER_IMAGE_CONTEXT_FILES: readonly string[];
