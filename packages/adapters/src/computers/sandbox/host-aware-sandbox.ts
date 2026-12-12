import { homedir } from "node:os";
import type {
  AdapterContext,
  CommandRequest,
  ComputerActionRequest,
  ComputerInput,
  ComputerRef,
  ControlLeaseRef,
  PortableFile,
  ProcessEvent,
  SandboxProvider,
  ScreenRequest,
  SecretStore,
  TerminalRequest,
  WorkspaceDirectoryRequest,
  WorkspaceExportLimits,
} from "@rakazo/adapter-kit";
import type { SandboxFallbackReason } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  draftRecordingsOfLease,
  isSpaceOrganizationOwner,
  machineOwnerUserId,
  runAsSystem,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import {
  assertHostCommandsAllowed,
  DesktopSandboxProvider,
} from "../../providers/computer/desktop/desktop-sandbox.js";
import { cancelComputerRunWork, providerKeepsHome } from "../computer-idle.js";
import { computerProviderDescriptor } from "../computer-provider-registry.js";
import { manageComputerWorkspaceDirectories } from "../computer-workspace.js";
import { managedLoopbackHost } from "../host/host-computer-protocol.js";
import { HostComputerSandbox } from "../host/host-computer-sandbox.js";
import {
  ConfiguredSandbox,
  loadComputerOwnerSettings,
  loadComputerProviderSelection,
} from "./configured-sandbox.js";
import type { SandboxProviderOptions } from "./sandbox-factory.js";
import { createSandboxProvider } from "./sandbox-factory.js";
import { sandboxKindCapabilities } from "./sandbox-kind-capabilities.js";

type ModeOptions = {
  allowAccountWithoutDefault?: boolean;
  onChoiceRequested?: (userId: string) => Promise<void>;
  unavailableReason?: SandboxFallbackReason;
};

const readinessDetail: Record<SandboxFallbackReason, string> = {
  "runtime-missing": "Máy chưa cài Docker.",
  "runtime-permission-denied": "Tài khoản chưa có quyền dùng Docker.",
  "runtime-stopped": "Ứng dụng đã thử khởi động Docker nhưng dịch vụ chưa chạy.",
  "low-disk": "Cần khoảng 3 GB ổ trống.",
  "platform-unavailable": "Phiên bản này chưa hỗ trợ máy bot riêng trên hệ điều hành này.",
  "supervisor-failed": "Không khởi động được dịch vụ máy bot.",
};

export async function createRunSandbox(
  kind: string,
  opts: SandboxProviderOptions &
    ModeOptions & {
      prisma?: PrismaClient;
      secrets?: Pick<SecretStore, "load" | "onChange">;
    },
): Promise<SandboxProvider> {
  const base = await createBaseRunSandbox(kind, opts);
  // With the database at hand, Settings can send computers elsewhere: an admin's choice for
  // everyone, or an account's own provider.
  if (!opts.prisma || !opts.secrets || kind === "desktop" || kind === "fake") return base;
  const { prisma, secrets } = opts;
  const configured = new ConfiguredSandbox(
    base,
    () => loadComputerProviderSelection(prisma, secrets, true),
    {
      onSecretChange: secrets.onChange?.bind(secrets),
      baseKind: kind,
      allowAccountWithoutDefault:
        kind === "none" &&
        !managedLoopbackHost({ url: opts.hostComputerUrl, token: opts.hostComputerToken }) &&
        !opts.onChoiceRequested &&
        !opts.unavailableReason &&
        opts.allowAccountWithoutDefault === true,
      loadOwn: (homeKey, actor) => loadComputerOwnerSettings(prisma, secrets, homeKey, true, actor),
      createProvider: (settings) =>
        createBaseRunSandbox(settings.provider, {
          ...opts,
          ...computerProviderDescriptor(settings.provider).verify(settings.values),
        }),
    },
  );
  // Startup never waits on the secret store or a saved provider: routing rereads them on first use.
  await configured
    .refresh()
    .catch((error) => getLogger().warn("computer_provider.load_failed", { error }));
  return configured;
}

async function createBaseRunSandbox(
  kind: string,
  opts: SandboxProviderOptions & ModeOptions & { prisma?: PrismaClient },
): Promise<SandboxProvider> {
  if (kind === "desktop") {
    assertHostCommandsAllowed();
    return new DesktopSandboxProvider({
      root: opts.dataDir,
      hostRoots: [homedir()],
      enablePageBrowser: true,
    });
  }
  const prisma = opts.prisma;
  const primary = await createSandboxProvider(kind, {
    ...opts,
    referenceInUse: prisma
      ? async (computer) =>
          (await runAsSystem("check whether another computer shares a provider resource", () =>
            prisma.computer.count({
              where: {
                kind: computer.kind,
                providerRef: computer.providerRef,
                homeKey: { not: computer.botId },
                // One still saving its workspace needs the desktop until it finishes.
                state: { in: ["booting", "running", "suspending"] },
              },
            }),
          )) > 0
      : opts.referenceInUse,
    onUnsafeStop: opts.prisma
      ? async (providerRef) => {
          // Quarantine ends any person's control; a recording made under it ends with it.
          const held = await opts.prisma!.computer.findMany({
            where: { kind, providerRef, controlLeaseId: { not: null } },
            select: { spaceId: true, controlLeaseId: true },
          });
          const quarantined = await opts.prisma!.computer.updateMany({
            where: { kind, providerRef },
            data: {
              state: "quarantined",
              screenUrl: null,
              screenGeneration: { increment: 1 },
              controlFence: { increment: 1 },
              controlHolder: "none",
              controlLeaseId: null,
              controlUserId: null,
              controlLeaseExpiresAt: null,
              controlBotId: null,
            },
          });
          if (quarantined.count === 0)
            throw new Error("Computer recovery requirement could not be recorded");
          for (const { spaceId, controlLeaseId } of held) {
            await draftRecordingsOfLease(opts.prisma!, { spaceId, leaseId: controlLeaseId! });
          }
        }
      : opts.onUnsafeStop,
  });
  if (!prisma) return primary;
  const loopbackHost = managedLoopbackHost({
    url: opts.hostComputerUrl,
    token: opts.hostComputerToken,
  });
  const nativeBridge = kind === "none" ? loopbackHost : undefined;
  if (!sandboxKindCapabilities(kind).offersHostComputer && !nativeBridge) return primary;
  return new HostAwareSandbox(
    primary,
    new HostComputerSandbox(
      loopbackHost?.url ?? opts.hostComputerUrl ?? "",
      loopbackHost?.token ?? opts.hostComputerToken ?? "",
      { enablePageBrowser: Boolean(loopbackHost) },
    ),
    loopbackHost || opts.onChoiceRequested ? nativeHostEnabled(prisma) : dockerHostEnabled(prisma),
    opts.onChoiceRequested
      ? async (context, purpose) => {
          const settings = await prisma.deploymentSettings.findUnique({
            where: { id: "default" },
            select: { computerHost: true },
          });
          if (settings?.computerHost === "docker") {
            if (purpose === "preview") return kind !== "none";
            if (kind === "none")
              throw new ClientError(
                "SERVICE_UNAVAILABLE",
                "Máy bot chưa sẵn sàng. " +
                  readinessDetail[opts.unavailableReason ?? "supervisor-failed"],
                "COMPUTER_HOST_UNAVAILABLE",
              );
            return true;
          }
          const owner =
            (await machineOwnerUserId(prisma)) === context.userId &&
            (await isSpaceOrganizationOwner(prisma, context));
          if (purpose === "preview") return owner;
          if (!owner)
            throw new ClientError(
              "FORBIDDEN",
              "Máy bot chưa bật, nhờ chủ máy chọn Bảo mật dữ liệu",
              "COMPUTER_OWNER_CHOICE_REQUIRED",
            );
          if (settings?.computerHost === "this-mac") return true;
          // A concurrent choice must win over the first-use marker.
          await runAsSystem("record the first local computer request", async () => {
            await prisma.deploymentSettings.upsert({
              where: { id: "default" },
              create: { id: "default", computerHost: "requested" },
              update: {},
            });
            await prisma.deploymentSettings.updateMany({
              where: { id: "default", computerHost: null },
              data: { computerHost: "requested" },
            });
          });
          await opts.onChoiceRequested!(context.userId);
          throw new ClientError(
            "CONFLICT",
            "Chọn nơi bot làm việc để dùng máy bot.",
            "COMPUTER_HOST_CHOICE_REQUIRED",
          );
        }
      : undefined,
  );
}

function dockerHostEnabled(prisma: PrismaClient) {
  return async (context?: AdapterContext) => {
    // The Host machine and its credentials stay with the organization owner. A guest, member,
    // or admin keeps the isolated computer even when the deployment offers this machine.
    if (context && !(await isSpaceOrganizationOwner(prisma, context))) return false;
    const settings = await prisma.deploymentSettings.findUnique({ where: { id: "default" } });
    return settings?.computerHost === "this-mac";
  };
}

function nativeHostEnabled(prisma: PrismaClient) {
  return async (context?: AdapterContext) => {
    // Owning a personal Space is not enough. The host belongs to the install's first verified
    // account, and only after that account has selected this computer.
    if (!context || !(await isSpaceOrganizationOwner(prisma, context))) return false;
    const ownerId = await machineOwnerUserId(prisma);
    if (!ownerId || ownerId !== context.userId) return false;
    const settings = await prisma.deploymentSettings.findUnique({ where: { id: "default" } });
    return settings?.computerHost === "this-mac";
  };
}

export class HostAwareSandbox implements SandboxProvider {
  readonly pageBrowser?: SandboxProvider["pageBrowser"];

  constructor(
    private readonly isolated: SandboxProvider,
    private readonly host: SandboxProvider,
    private readonly hostEnabled: (context?: AdapterContext) => Promise<boolean>,
    private readonly checkMode?: (
      context: AdapterContext,
      purpose: "preview" | "provision",
    ) => Promise<boolean>,
  ) {
    if (isolated.pageBrowser || host.pageBrowser) {
      this.pageBrowser = (computer, request, context) => {
        const provider = this.route(computer);
        return provider.pageBrowser
          ? provider.pageBrowser(computer, request, context)
          : Promise.resolve({
              ok: false,
              uncertain: false,
              fallback: "computer_act",
              error: "Page browser is unavailable on this computer.",
            });
      };
    }
  }

  ownsReference(computer: Pick<ComputerRef, "kind" | "providerRef">) {
    return this.route(computer).ownsReference?.(computer) ?? true;
  }

  describe() {
    const descriptor = this.isolated.describe();
    return this.checkMode
      ? { ...descriptor, capabilities: { ...descriptor.capabilities, localModeBrowser: true } }
      : descriptor;
  }

  private route(computer: Pick<ComputerRef, "kind">) {
    return computer.kind === "desktop" ? this.host : this.isolated;
  }

  private async assertLocalAccess(computer: Pick<ComputerRef, "kind">, context?: AdapterContext) {
    if (computer.kind === "desktop" && !(await this.hostEnabled(context))) {
      throw new Error(
        "This computer is reserved for the host owner; guest computer access is disabled without Docker.",
      );
    }
  }

  private async open(computer: Pick<ComputerRef, "kind">, context?: AdapterContext) {
    await this.assertLocalAccess(computer, context);
    return this.route(computer);
  }

  async previewComputer(homeKey: string, context: AdapterContext) {
    const kind = await this.provisionKind(homeKey, context);
    const provider = this.route({ kind });
    const canOffer = await this.canOfferComputer(homeKey, context);
    return {
      kind,
      graphical: provider.describe().capabilities.graphical,
      pageBrowser: Boolean(
        provider.pageBrowser ||
          (canOffer && sandboxKindCapabilities(kind).unavailable && this.host.pageBrowser),
      ),
      canOffer,
    };
  }

  async canOfferComputer(_homeKey: string, context: AdapterContext) {
    return this.checkMode?.(context, "preview");
  }

  async assertProvisionAllowed(_homeKey: string, context: AdapterContext) {
    await this.checkMode?.(context, "provision");
  }

  async provisionKind(_homeKey?: string, context?: AdapterContext) {
    const provider = (await this.hostEnabled(context)) ? this.host : this.isolated;
    return provider.describe().id;
  }

  async provision(
    request: {
      botId: string;
      homePath: string;
      providerRef?: string;
      providerKind?: ComputerRef["kind"];
    },
    context: AdapterContext,
  ) {
    const provider = (await this.hostEnabled(context)) ? this.host : this.isolated;
    await this.checkMode?.(context, "provision");
    const providerKind = provider.describe().id;
    return provider.provision(
      {
        ...request,
        providerRef: request.providerKind === providerKind ? request.providerRef : undefined,
      },
      context,
    );
  }

  async bootProgress(context: AdapterContext) {
    const provider = (await this.hostEnabled(context)) ? this.host : this.isolated;
    return provider.bootProgress?.(context) ?? null;
  }

  async isRunning(computer: ComputerRef, context: AdapterContext): Promise<boolean> {
    const provider = (await this.hostEnabled(context)) ? this.host : this.isolated;
    if (provider.describe().id !== computer.kind) return false;
    return provider.isRunning?.(computer, context) ?? false;
  }

  async isStopped(computer: ComputerRef, context: AdapterContext): Promise<boolean> {
    if (computer.kind === "desktop" && !(await this.hostEnabled(context))) return false;
    return this.route(computer).isStopped?.(computer, context) ?? false;
  }

  async environment(computer: ComputerRef, context: AdapterContext) {
    const provider = await this.open(computer, context);
    return provider.environment?.(computer, context);
  }

  async prepare(computer: ComputerRef, context: AdapterContext) {
    const provider = await this.open(computer, context);
    return provider.prepare(computer, context);
  }

  async *execute(
    computer: ComputerRef,
    request: CommandRequest,
    context: AdapterContext,
  ): AsyncIterable<ProcessEvent> {
    yield* (await this.open(computer, context)).execute(computer, request, context);
  }

  async workspaceDirectories(
    computer: ComputerRef,
    request: WorkspaceDirectoryRequest,
    context: AdapterContext,
  ) {
    return manageComputerWorkspaceDirectories(
      await this.open(computer, context),
      computer,
      request,
      context,
    );
  }

  async cancelRunWork(
    computer: ComputerRef,
    computerId: string,
    runId: string,
    context: AdapterContext,
  ) {
    return cancelComputerRunWork(
      await this.open(computer, context),
      computer,
      computerId,
      runId,
      context,
    );
  }

  async connectScreen(computer: ComputerRef, request: ScreenRequest, context: AdapterContext) {
    return (await this.open(computer, context)).connectScreen(computer, request, context);
  }

  async connectTerminal(computer: ComputerRef, request: TerminalRequest, context: AdapterContext) {
    const provider = await this.open(computer, context);
    if (!provider.connectTerminal) {
      throw new Error("terminal is unavailable on this computer");
    }
    return provider.connectTerminal(computer, request, context);
  }

  async sendInput(
    computer: ComputerRef,
    input: ComputerInput,
    lease: ControlLeaseRef,
    context: AdapterContext,
  ) {
    return (await this.open(computer, context)).sendInput(computer, input, lease, context);
  }

  async observe(computer: ComputerRef, context: AdapterContext) {
    return (await this.open(computer, context)).observe(computer, context);
  }

  async act(computer: ComputerRef, request: ComputerActionRequest, context: AdapterContext) {
    return (await this.open(computer, context)).act(computer, request, context);
  }

  async listFiles(computer: ComputerRef, path: string, context: AdapterContext) {
    return (await this.open(computer, context)).listFiles(computer, path, context);
  }

  async readFile(
    computer: ComputerRef,
    path: string,
    context: AdapterContext,
    options?: { maxBytes?: number },
  ) {
    return (await this.open(computer, context)).readFile(computer, path, context, options);
  }

  async readStoppedFile(...args: Parameters<NonNullable<SandboxProvider["readStoppedFile"]>>) {
    return (await this.open(args[0], args[2])).readStoppedFile?.(...args);
  }

  async writeFile(computer: ComputerRef, file: PortableFile, context: AdapterContext) {
    return (await this.open(computer, context)).writeFile(computer, file, context);
  }

  async *exportWorkspace(
    computer: ComputerRef,
    context: AdapterContext,
    limits?: WorkspaceExportLimits,
  ) {
    yield* (await this.open(computer, context)).exportWorkspace(computer, context, limits);
  }

  async importWorkspace(
    computer: ComputerRef,
    files: AsyncIterable<PortableFile>,
    context: AdapterContext,
  ) {
    return (await this.open(computer, context)).importWorkspace(computer, files, context);
  }

  async snapshot(computer: ComputerRef, context: AdapterContext) {
    return (await this.open(computer, context)).snapshot(computer, context);
  }

  billsWhileRunning(computer: Pick<ComputerRef, "kind">): boolean {
    return this.route(computer).billsWhileRunning?.(computer) ?? false;
  }

  keepsHome(computer: ComputerRef) {
    return providerKeepsHome(this.route(computer), computer);
  }

  keepAlive(computer: ComputerRef) {
    return this.route(computer).keepAlive?.(computer) ?? Promise.resolve();
  }

  async releaseScreen(computer: ComputerRef, context: AdapterContext) {
    if (computer.kind === "desktop" && !(await this.hostEnabled(context))) return;
    return this.route(computer).releaseScreen?.(computer, context) ?? Promise.resolve();
  }

  async setScreenControl(
    computer: ComputerRef,
    interactive: boolean,
    context: AdapterContext,
    controlToken?: string,
  ) {
    if (computer.kind === "desktop" && !(await this.hostEnabled(context))) return;
    return (
      this.route(computer).setScreenControl?.(computer, interactive, context, controlToken) ??
      Promise.resolve()
    );
  }

  async stop(
    computer: ComputerRef,
    context: AdapterContext,
    options?: { discardUnsaved?: boolean },
  ) {
    return (await this.open(computer, context)).stop(computer, context, options);
  }

  async destroy(computer: ComputerRef, context: AdapterContext) {
    return (await this.open(computer, context)).destroy(computer, context);
  }
}
