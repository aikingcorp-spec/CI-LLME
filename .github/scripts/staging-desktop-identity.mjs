import { spawnSync } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";

const preview = {
  appId: "run.vnbot.desktop.preview",
  productName: "VNBot Preview",
  name: "vnbot-preview",
  upgradeCode: "1965D4B2-0EF1-54BB-A476-CEE8E8657A12",
};

export function desktopIdentity(channel = "staging") {
  if (channel === "staging") return preview;
  if (channel === "production") return { productName: "VNBot", name: "VNBot" };
  throw new Error("Unknown channel.");
}

export function stagingBuilderConfig(build) {
  const { appId, productName, name } = preview;
  const { desktop } = build.linux;
  return {
    ...build,
    appId,
    productName,
    extraMetadata: { ...build.extraMetadata, name, productName },
    msi: { ...build.msi, upgradeCode: preview.upgradeCode },
    linux: {
      ...build.linux,
      executableName: name,
      desktop: {
        ...desktop,
        entry: { ...desktop.entry, Name: productName, StartupWMClass: productName },
      },
    },
    publish: null,
  };
}

export function quotePowerShell(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

export function checkWindowsInstaller(plan) {
  if (desktopIdentity(plan.channel) !== preview) return;
  const file = quotePowerShell(path.resolve(plan.installer));
  const upgradeQuery = "SELECT `Value` FROM `Property` WHERE `Property` = 'UpgradeCode'";
  const check =
    plan.kind === "nsis"
      ? `(Get-Item -LiteralPath ${file}).VersionInfo.ProductName`
      : `$installer = New-Object -ComObject WindowsInstaller.Installer
       $database = $installer.OpenDatabase(${file}, 0)
       $view = $database.OpenView(${quotePowerShell(upgradeQuery)})
       $view.Execute()
       $view.Fetch().StringData(1)`;
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='Stop'; ${check}`],
    { encoding: "utf8" },
  );
  const expected = plan.kind === "nsis" ? preview.productName : `{${preview.upgradeCode}}`;
  if (result.status !== 0 || result.stdout.trim() !== expected) {
    throw new Error(`Unexpected ${plan.kind} preview installer identity.`);
  }
}

export function checkPreviewMacBundle(binary) {
  const plist = path.resolve(path.dirname(binary), "../Info.plist");
  const bundle = spawnSync("plutil", ["-extract", "CFBundleIdentifier", "raw", plist], {
    encoding: "utf8",
  });
  if (bundle.status !== 0 || bundle.stdout.trim() !== preview.appId) {
    throw new Error("Unexpected preview bundle identifier.");
  }
  if (spawnSync("lipo", [binary, "-verify_arch", "arm64", "x86_64"]).status !== 0) {
    throw new Error("Preview must include Intel and Apple silicon.");
  }
}

export async function checkPreviewDebianPackage(deb, outDir) {
  const metadata = spawnSync("dpkg-deb", ["--field", deb, "Package"], { encoding: "utf8" });
  if (metadata.status !== 0 || metadata.stdout.trim() !== preview.name) {
    throw new Error("Unexpected Debian preview package name.");
  }
  await access(path.join(outDir, "linux-unpacked", preview.name));
}
