import type {
  SandboxProviderOptions,
  SandboxSettingOption,
} from "../computer-provider-descriptor.js";
import { envBindings, optional } from "../computer-provider-descriptor.js";
import { computerProviders, isKnownSandboxKind } from "../computer-providers.js";

export { managedLoopbackHost } from "../host/host-computer-protocol.js";

/** Empty or remote provider without a key becomes none so services can boot for signup. */
export function resolveSandboxProvider(source: NodeJS.ProcessEnv = process.env): string {
  const configured = source.SANDBOX_PROVIDER;
  if (configured !== undefined && !configured.trim()) return "none";
  const requested = configured?.trim() || "docker";
  if (!isKnownSandboxKind(requested)) return requested;
  const provider = computerProviders[requested];
  const missing = envBindings(provider).some(
    ([, binding]) => binding.required && !optional(source[binding.name]),
  );
  return missing || provider.unavailable?.(source) ? "none" : requested;
}

export function sandboxProviderOptionsFromEnv(
  source: NodeJS.ProcessEnv = process.env,
): Pick<SandboxProviderOptions, SandboxSettingOption | "hostComputerUrl" | "hostComputerToken"> {
  const options: Record<string, unknown> = {
    hostComputerUrl: source.SANDBOX_HOST_URL,
    hostComputerToken: source.SANDBOX_HOST_TOKEN,
  };
  for (const provider of Object.values(computerProviders)) {
    for (const [option, binding] of envBindings(provider)) {
      options[option] = (binding.read ?? optional)(source[binding.name], source);
    }
  }
  return options;
}

/** The beta requires an explicit empty deployment, never a failed provider or desktop fallback. */
export function allowAccountWithoutDefault(source: NodeJS.ProcessEnv): boolean {
  return (
    source.SANDBOX_PROVIDER?.trim() === "none" &&
    source.COMPUTER_SETTINGS_ENABLED === "true" &&
    source.VNBOT_ACCOUNT_COMPUTERS_WITHOUT_DEFAULT === "true" &&
    !source.VNBOT_HOSTED_ACCOUNT_SERVICES &&
    !source.RAKAZO_DESKTOP_STACK_TOKEN &&
    !source.SANDBOX_FALLBACK_REASON &&
    !source.CLOUD_AGENT_SPACE_ID?.trim() &&
    !source.RAKAZO_IDENTITY_EXCHANGE?.trim() &&
    !source.RAKAZO_REMOTE_ACCESS?.trim() &&
    !source.STRIPE_SECRET_KEY?.trim() &&
    !source.SEPAY_API_KEY?.trim() &&
    !source.BILLING_WEBHOOK_SIGNING_SECRET?.trim() &&
    source.BILLING_EMULATOR !== "true"
  );
}
