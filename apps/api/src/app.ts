import { createHmac } from "node:crypto";
import path from "node:path";
import type {
  AgentContextStrategy,
  AgentRuntime,
  BillingProvider,
  BrowserProvider,
  ConnectorProvider,
  JobPublisher,
  ManagedConnectorProvider,
  MessagingSurface,
  NotificationProvider,
  PhoneVerificationSender,
  RealtimeFanout,
  SandboxProvider,
  TransactionalEmailProvider,
  WebProvider,
} from "@rakazo/adapter-kit";
import type {
  ComposioProvider,
  ConnectorRegistry,
  createRunExecutor,
  PluginRepoFetcher,
  PluginTextReader,
  RemoteConnectorDependencies,
  RunRuntimeEnv,
  UserDeviceGateway,
} from "@rakazo/adapters";
import {
  BillingEmulator,
  CodexCatalogCache,
  closeServerFoundation,
  configuredMessaging,
  contentKeyProviderFromEnv,
  createAgentHomeStore,
  createArtifactStore,
  createCloudAgentConnection,
  createConnectorRuntime,
  createDubPartnerProgram,
  createLifecycleEmailSender,
  createMediaGenerationProvider,
  createMeetingServices,
  createPaymentWalletProvider,
  createPushDelivery,
  createRemoteAccessProvider,
  createRunReconciler,
  createRunRuntime,
  createRunSandbox,
  createTicketChangeNotifier,
  deliverStorageWarning,
  drainRuns,
  emulatedZbsSender,
  GraphileJobPublisher,
  InMemoryJobQueue,
  InMemoryRealtimeFanout,
  isMessagingSurfaceEnabled,
  LogPhoneVerificationSender,
  MessagingConnectionRuntime,
  machineCleanupRecords,
  managedLoopbackHost,
  messagingAddresses,
  ObjectAgentHomeStore,
  PiAgentRuntime,
  PiOAuthLogins,
  PostgresRealtimeFanout,
  piSessionsRoot,
  RUN_DRAIN_MS,
  RunJobPublisher,
  RunStarter,
  remoteConnectorHostname,
  resolveDeploymentModel,
  ScriptedAgentRuntime,
  SepayBillingProvider,
  SpaceMemoryProviderResolver,
  StripeBillingProvider,
  sepayBillingConfigFromEnv,
  startServerFoundation,
  stripeBillingConfigFromEnv,
  UserDeviceHub,
  UserDevices,
  userDeviceForwardSecret,
  userDeviceInternalAddress,
  verifyModelServesAgents,
  withHostComputerScreen,
  ZbsSender,
  zbsTokenSource,
} from "@rakazo/adapters";
import type { Edition } from "@rakazo/auth";
import {
  createAuth,
  emailCopyAvailable,
  emailEdition,
  isBlockedAuthPath,
  issueRemoteEnterTicket,
  planExpiryEmail,
} from "@rakazo/auth";
import type { ModelCredential } from "@rakazo/contracts";
import {
  BYOK_TIERS,
  isLocalhostOrLoopbackIp,
  LOCAL_SETTINGS_TOKEN_HEADER,
  PLUGIN_SUBMISSIONS_PATH,
  SERVER_BUILD_HEADER,
  WEB_APP_NOT_INCLUDED,
} from "@rakazo/contracts";
import { withPortalFrameAncestor } from "@rakazo/contracts/content-security-policy";
import {
  ACTIVE_RUN_STATUSES,
  REMOTE_OFFLINE_AFTER_MS,
  remoteSeatPolicy,
  unavailableRemoteAccessProvider,
} from "@rakazo/core";
import { encryptionKeyWarning } from "@rakazo/core/node/secrets-guard";
import type { Pool, PrismaClient } from "@rakazo/db";
import {
  accountPreferencesChangesScope,
  configureProviderTransactionPool,
  createBoardEvents,
  createDb,
  createPool,
  enrollRemoteDeviceKey,
  LeaseHeldError,
  listRemoteHosts,
  parsePositiveInteger,
  remoteDeviceKeyFor,
  remoteHostEntrance,
  runAsSystem,
  setRemoteHost,
} from "@rakazo/db";
import type { Logger } from "@rakazo/logging";
import {
  bestEffort,
  createServiceLogger,
  getLogger,
  installLogger,
  SERVICE_NAMES,
} from "@rakazo/logging";
import { requestLogging } from "@rakazo/logging/hono";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { finishStalledOrganizationDeletions } from "./account/account-deletion.js";
import { mountAccountExportRoute } from "./account/account-export.js";
import { mountAccountImportRoute } from "./account/account-import.js";
import { mountAuditExportRoute } from "./account/audit-export.js";
import { mountAuthCapabilities } from "./auth/auth-capabilities.js";
import {
  authLibraryLogger,
  emptyAuthBodyAsJson,
  withAuthLibraryFailures,
} from "./auth/auth-library-failures.js";
import { scimDirectory } from "./auth/directory-route.js";
import { requestSessions } from "./auth/request-session.js";
import { createAuthResponseAudit } from "./auth/security-audit.js";
import { accountLifecycleHooks } from "./auth/session-hooks.js";
import { isTrustedOrigin, mobileAuthOrigins } from "./auth/trusted-origins.js";
import { mountUserDeviceRoutes } from "./auth/user-devices.js";
import { createBillingService } from "./billing/billing.js";
import { mountBillingRoutes } from "./billing/billing-webhook.js";
import { mountPublicApiRoutes } from "./bot-access/public-api-routes.js";
import { createSpeechSummarizer } from "./calls/speech-summary.js";
import { mountVoiceHttpRoutes } from "./calls/voice-http.js";
import { homeRetentionSweep } from "./computers/home-retention.js";
import {
  localSignupAdmitter,
  mountLocalComputerHost,
  validLocalSettingsToken,
} from "./computers/local-settings.js";
import { mountScreenTarget } from "./computers/screen-proxy.js";
import { createConnectorTokenHold } from "./connector-tokens.js";
import { storeInboundAttachment } from "./content/artifacts.js";
import { mountSharedPages } from "./content/shared-pages.js";
import { desktopDownloads } from "./desktop-downloads.js";
import { apiEmail, emailErrorLogger, verifiedEmailRequired } from "./email/email.js";
import { mountEmailInboundRoute } from "./email/email-inbound.js";
import { lifecycleEmailScheduler } from "./email/lifecycle-email.js";
import { marketingEmailRoutes, sendWelcomeEmail } from "./email/marketing-email.js";
import { sendReferralEmails } from "./email/referral-email.js";
import type { AppEnv } from "./env.js";
import { loadEnv, withEnvOverrides } from "./env.js";
import { mountAppAssociation } from "./http/app-association.js";
import {
  clientIpMiddleware,
  createClientIpResolver,
  defaultTrustedProxies,
  requestClientIp,
  withClientIp,
} from "./http/client-ip.js";
import { databaseProbe, healthRoutes } from "./http/health.js";
import { startHourlySweep } from "./http/hourly-sweep.js";
import { trackInFlightRequests } from "./http/in-flight-requests.js";
import { mountApiRequestBodyLimits } from "./http/request-body-limit.js";
import { mountRpcRoute } from "./http/rpc-route.js";
import { mountScriptAssets } from "./http/script-assets.js";
import { SYSTEM_CONTEXT_PATHS } from "./http/system-context-routes.js";
import { moveMcpArgsIntoSecrets } from "./integrations/mcp-args-migration.js";
import { pluginSubmissionRoutes } from "./integrations/plugin-submissions.js";
import { accountHasSession, soleSignedInAccount, startLocalPresence } from "./local-presence.js";
import { mountMeetingCalendarHttp } from "./meetings/calendar/calendar-routes.js";
import { createMeetingAnswers } from "./meetings/meeting-answers.js";
import { mountMeetingWebhook } from "./meetings/meeting-routes.js";
import { startMessagingRuntime } from "./messaging/messaging-runtime.js";
import { settleWithTimeout } from "./messaging/team-chat-startup.js";
import { recordSignInEnded } from "./models/model-connect-analytics.js";
import { serverUpdateProbeFromConfiguration } from "./product-update.js";
import { startRemoteConnector } from "./remote-connector.js";
import { resolveConnectorExecutable } from "./remote-connector-binary.js";
import { handleRemoteHostRequest } from "./remote-host-channel.js";
import { presentLocalComputer, remoteProviderForDeployment } from "./remote-presence.js";
import { createRemoteRegistryClient } from "./remote-registry-client.js";
import { actSignedRemoteHost } from "./remote-registry-server.js";
import { admitRemoteVisitor } from "./remote-visitor.js";
import { createRouter, routerEnv } from "./router.js";
import { handleHttpError } from "./rpc-errors.js";
import type { SpaceDeletionDeps } from "./spaces/space-deletion.js";
import { afterSpaceDeparture } from "./spaces/space-departure.js";
import { cspReportRoutes } from "./telemetry/csp-report.js";
import { monitoringRoutes } from "./telemetry/monitoring.js";
import { mountWebhookHttpRoutes } from "./webhooks/webhook.js";

// A stop that hands runs back is allowed 30 seconds before the process is killed.
const REQUEST_DRAIN_MS = 20_000;

export interface AppHandles {
  app: Hono;
  prisma: PrismaClient;
  jobs: JobPublisher;
  sandbox: SandboxProvider;
  composio?: ComposioProvider;
  connectors: ConnectorRegistry;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications: NotificationProvider;
  executor: ReturnType<typeof createRunExecutor>;
  runtime: AgentRuntime;
  awaitIdle?: () => Promise<void>;
  backgroundFailures?: () => Array<{ name: string; count: number }>;
  /** Node `upgrade` listener for desktop device sockets; absent when the feature is off. */
  handleUpgrade?: UserDeviceHub["handleUpgrade"];
  /**
   * Stops this process. With `letRunsFinish`, the runs it is executing first end their turn, for
   * up to RUN_DRAIN_MS, while it claims nothing new; otherwise, or when a later stop arrives
   * without it, they are handed back at once. Either way, new runs stop at once; the rest waits
   * for `connectionsClosed`, which settles once the server has stopped taking requests.
   */
  stop: (options?: { letRunsFinish?: boolean; connectionsClosed?: Promise<void> }) => Promise<void>;
}

// Startup and everything it schedules (pollers, team chat, the in-memory job
// queue, retries) runs across tenants. Requests start without a context and get
// one per route: tenant for signed-in procedures, system for auth and webhooks.
export function createApp(overrides: CreateAppOverrides = {}): Promise<AppHandles> {
  return runAsSystem("api startup and background work", () => buildApp(overrides));
}

type CreateAppOverrides = Partial<AppEnv> & {
  prisma?: PrismaClient;
  realtime?: RealtimeFanout;
  sandbox?: SandboxProvider;
  composio?: ComposioProvider;
  /** Test-only connector providers registered beside the configured ones. */
  connectors?: ConnectorProvider[];
  pipedream?: ManagedConnectorProvider;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications?: NotificationProvider;
  billing?: BillingProvider;
  phoneVerification?: PhoneVerificationSender;
  remoteConnectors?: RemoteConnectorDependencies;
  pluginRepoFetcher?: PluginRepoFetcher;
  pluginMarketplaceRead?: PluginTextReader;
  modelConnectionFetch?: typeof fetch;
  logger?: Logger;
  runtime?: AgentRuntime;
  contextStrategy?: AgentContextStrategy;
  /** Test-only stand-in for desktops connected to this server. */
  userDevices?: UserDeviceGateway;
  /** Test-only present moment the agent is told. */
  now?: () => Date;
  /** Test-only web search and fetch. */
  web?: WebProvider;
  /** Test-only page browser. */
  browser?: BrowserProvider;
};

async function buildApp(overrides: CreateAppOverrides): Promise<AppHandles> {
  const {
    prisma: prismaOverride,
    realtime: realtimeOverride,
    sandbox: sandboxOverride,
    composio: composioOverride,
    connectors: connectorOverrides = [],
    pipedream: pipedreamOverride,
    messaging: messagingOverride,
    email: emailOverride,
    notifications: notificationsOverride,
    billing: billingOverride,
    phoneVerification: phoneVerificationOverride,
    remoteConnectors,
    modelConnectionFetch,
    pluginRepoFetcher,
    pluginMarketplaceRead,
    logger: loggerOverride,
    runtime: runtimeOverride,
    contextStrategy,
    userDevices: userDevicesOverride,
    web,
    browser,
    now,
    ...envOverrides
  } = overrides;
  const env = withEnvOverrides(loadEnv(process.env), envOverrides);
  const runtimeEnv: RunRuntimeEnv = { ...env, inboundEmailDomain: env.inboundEmail?.domain };
  const logger = loggerOverride ?? createServiceLogger({ service: SERVICE_NAMES.api });
  installLogger(logger);
  const poolMax = parsePositiveInteger(process.env.DB_POOL_MAX, 4);
  configureProviderTransactionPool(poolMax);
  const created = prismaOverride
    ? { prisma: prismaOverride, pool: undefined }
    : createDb(env.databaseUrl, {
        poolMax,
        applicationName: "rakazo-api",
        keyProvider: contentKeyProviderFromEnv(),
        encryptContent: env.contentEncryption,
      });
  // Built before anything listens, so a bad TRUSTED_PROXIES entry stops startup.
  const clientIp = createClientIpResolver({
    // Unset trusts the proxies a stack is built with: on loopback or on the API's own networks.
    // Trusting none would make the web proxy every client, one sign-in rate-limit bucket for all.
    trustedProxies: env.trustedProxies.length > 0 ? env.trustedProxies : defaultTrustedProxies(),
    header: env.clientIpHeader,
  });
  const weakEncryptionKey = encryptionKeyWarning(process.env);
  if (weakEncryptionKey) logger.warn(weakEncryptionKey);
  const foundation = await startServerFoundation({
    prisma: created.prisma,
    realtime:
      realtimeOverride ??
      (created.pool
        ? new PostgresRealtimeFanout({
            connectionString: env.realtimeDatabaseUrl,
            publisher: created.pool,
          })
        : new InMemoryRealtimeFanout()),
    encryptionKey: env.encryptionKey,
  });
  const { prisma, realtime, secrets, analytics, events } = foundation;
  const partnerProgram = env.dubApiKey ? createDubPartnerProgram(env.dubApiKey) : undefined;
  const boardEvents = createBoardEvents(realtime);

  const jobKind = env.wakeupDriver;
  const inMemoryJobs = jobKind === "memory" ? new InMemoryJobQueue() : undefined;
  // prismaOverride skips createDb, so there is no shared pool; keep a bounded one for jobs.
  let ownedJobPool: Pool | undefined;
  if (!inMemoryJobs && !created.pool) {
    ownedJobPool = createPool(env.databaseUrl, {
      poolMax: parsePositiveInteger(process.env.DB_POOL_MAX, 4),
      applicationName: "rakazo-api-jobs",
    });
  }
  const jobPool = created.pool ?? ownedJobPool;
  const shutdown = new AbortController();
  const runDrain = drainRuns(shutdown.signal, RUN_DRAIN_MS);
  // Chat starts in the process that receives it; the worker only takes what this one can't.
  const runs = inMemoryJobs ? undefined : new RunStarter(realtime, { signal: shutdown.signal });
  const jobs =
    inMemoryJobs ??
    new RunJobPublisher(
      prisma,
      new GraphileJobPublisher(
        jobPool ??
          (() => {
            throw new Error("Graphile job publisher requires a PostgreSQL pool");
          })(),
        prisma,
      ),
      runs!,
    );
  foundation.useJobs(jobs);
  const ticketChanges = createTicketChangeNotifier({
    boardEvents,
    jobs,
    prisma,
    deploymentLabs: env.deploymentLabs,
  });
  const nativeHostBridge =
    managedLoopbackHost({
      url: env.sandboxOptions.hostComputerUrl,
      token: env.sandboxOptions.hostComputerToken,
    }) !== undefined;
  const sandbox: SandboxProvider =
    sandboxOverride ??
    (await createRunSandbox(env.sandboxProvider, {
      allowAccountWithoutDefault: env.allowAccountWithoutDefault && !billingOverride,
      unavailableReason: env.sandboxFallbackReason,
      onChoiceRequested: !env.desktopStackToken
        ? undefined
        : async (userId) => {
            await events.publishSpaceChange?.(
              accountPreferencesChangesScope(userId),
              "preferences",
            );
          },
      ...env.sandboxOptions,
      supervisorUrl: env.sandboxSupervisorUrl,
      supervisorToken: env.sandboxSupervisorToken,
      dataDir: env.dataDir,
      prisma,
      secrets,
      unreferencedMachines: machineCleanupRecords(jobs),
    }));
  const memoryProviders = new SpaceMemoryProviderResolver(prisma, secrets);
  const oauthLogins = new PiOAuthLogins<ModelCredential>(undefined, { prisma, secrets }, (ended) =>
    recordSignInEnded(analytics, ended),
  );
  const home = createAgentHomeStore(env.dataDir, prisma, process.env, env.workspaceSaveLimits);
  void home.removeStaleStaging().catch((error) => getLogger().error("home staging cleanup", error));
  const artifacts = createArtifactStore(env.dataDir, prisma);
  const memory = new MarkdownMemoryStore(prisma);
  // This process registers the inbound sink, so it is the one that may hold getUpdates.
  // A saved credential is read here; the worker only sends with the same record.
  const messagingConnections = messagingOverride
    ? undefined
    : new MessagingConnectionRuntime({
        prisma,
        secrets,
        baseEnv: env,
        role: "receive",
        pool: jobPool,
        selectPlatforms: (platforms) =>
          platforms.filter((platform) => platform.provider !== "slack" || !env.slackClientId),
        inboundAllowed: (platforms) =>
          isMessagingSurfaceEnabled(platforms, {
            deploymentModelConfigured: env.deploymentModelConfigured,
            openSignup: env.messagingOpenSignup,
          }),
      });
  if (messagingConnections) await messagingConnections.start();
  const { messaging, installations: messagingInstallations } = messagingOverride
    ? { messaging: messagingOverride, installations: undefined }
    : configuredMessaging({
        prisma,
        secrets,
        jobs,
        env,
        deploymentModelConfigured: env.deploymentModelConfigured,
        openSignup: env.messagingOpenSignup,
        // This process registers the inbound sink, so it must hold Telegram's getUpdates connection.
        pollInboundMessages: true,
        legacy: messagingConnections?.surface,
      });
  const { email, localEmailEmulator, lifecycleEmailKinds, botEmail } = apiEmail(env, {
    override: emailOverride,
    singleProcess: Boolean(inMemoryJobs),
  });
  const onEmailError = emailErrorLogger("transactional email delivery failed");
  const stripeBilling = stripeBillingConfigFromEnv(env);
  const sepayBilling = sepayBillingConfigFromEnv(env);
  const localBillingEmulator =
    !billingOverride && !stripeBilling && !sepayBilling && env.billingEmulator
      ? new BillingEmulator({ modelCredits: true })
      : undefined;
  if (localBillingEmulator && !isLocalhostOrLoopbackIp(env.apiHost)) {
    throw new Error("BILLING_EMULATOR requires API_HOST to be a loopback host");
  }
  const billingProvider: BillingProvider | undefined =
    billingOverride ??
    (sepayBilling
      ? new SepayBillingProvider(sepayBilling)
      : stripeBilling
        ? new StripeBillingProvider(stripeBilling)
        : localBillingEmulator);
  const phoneVerification: PhoneVerificationSender | undefined =
    phoneVerificationOverride ??
    (env.phoneDelivery?.provider === "zalo-zbs"
      ? new ZbsSender({
          ...env.phoneDelivery,
          token: zbsTokenSource({ ...env.phoneDelivery, prisma, encryptionKey: env.encryptionKey }),
        })
      : env.phoneDelivery?.provider === "emulator"
        ? emulatedZbsSender(env.phoneDelivery)
        : env.phoneVerificationLogEnabled
          ? new LogPhoneVerificationSender()
          : undefined);
  // One instance: chat runs submit videos and, in single-process mode, background polls finish them.
  const mediaGeneration = createMediaGenerationProvider();
  const billing = billingProvider
    ? createBillingService({
        prisma,
        provider: billingProvider,
        phoneVerification,
        sandbox,
        mediaGeneration,
        realtime,
        webOrigin: env.webOrigin,
        managedModelsAvailable: resolveDeploymentModel().configured,
        analytics,
        partnerProgram,
        jobs,
        scheduleLifecycleEmail:
          lifecycleEmailKinds.length > 0
            ? lifecycleEmailScheduler({
                kinds: lifecycleEmailKinds,
                prisma,
                jobs,
                webOrigin: env.webOrigin,
                origin: env.authUrl,
                secret: env.authSecret,
              })
            : undefined,
      })
    : undefined;
  const modelCreditsEnabled = billing?.modelCreditsEnabled ?? false;
  const prepaidPlansEnabled = billingProvider?.describe().capabilities.prepaid === true;
  const storageLimits = billing
    ? Object.fromEntries(
        Object.entries(BYOK_TIERS).map(([tier, terms]) => [tier, terms.storageLimitBytes]),
      )
    : {};
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      modelCreditsEnabled,
      prepaidPlansEnabled,
      storageLimits,
    },
    update: { modelCreditsEnabled, prepaidPlansEnabled, storageLimits },
  });
  const hostedCentralPortal = Boolean(
    billingProvider || env.identityExchange?.kind === "issuer" || env.remoteAccess,
  );
  const connectors = createConnectorRuntime(
    runtimeEnv,
    { prisma, secrets, events, jobs },
    {
      network: remoteConnectors,
      composio: composioOverride,
      pipedream: pipedreamOverride,
      connectors: connectorOverrides,
      personalIntegrationKey: !hostedCentralPortal,
    },
  );
  const { mcpOAuth, mcp, pipedream, integrationSettings, stack, userCloudAgents } = connectors;
  foundation.useIntegrationSettings(integrationSettings);
  const baseRuntime =
    runtimeOverride ??
    (env.agentRuntime === "scripted"
      ? new ScriptedAgentRuntime()
      : new PiAgentRuntime({
          sessionRoot: env.piSessionRecording ? piSessionsRoot(env.dataDir) : undefined,
        }));
  const { pushTokens, notifications, workActivities } = await createPushDelivery({
    prisma,
    jobs,
    encryptionKey: env.encryptionKey,
    expoAccessToken: env.expoAccessToken,
    apnsVoip: env.apnsVoip,
    notifications: notificationsOverride,
  });
  foundation.useWorkActivities(workActivities);
  const {
    provider: meetingProvider,
    media: meetingMediaConfig,
    meetings,
    calendar: meetingCalendar,
  } = await createMeetingServices({ prisma, jobs, events, webOrigin: env.webOrigin });
  // Every Space deletion, from account deletion, the organization sweep or an import rollback,
  // tears down the same bots, computers, meetings and secrets.
  const spaceDeletionDeps: SpaceDeletionDeps = {
    prisma,
    sandbox,
    home,
    jobs,
    memoryProviders,
    artifacts,
    dataDir: env.dataDir,
    messagingInstallations,
    secrets,
    meetings,
    meetingCalendar,
  };
  const userDeviceSecret = userDeviceForwardSecret(env.encryptionKey);
  const userDeviceHub = env.userDevicesEnabled
    ? new UserDeviceHub({ prisma, address: userDeviceInternalAddress(env.apiHost, env.port) })
    : undefined;
  const userDevices = userDeviceHub
    ? new UserDevices({ prisma, forwardSecret: userDeviceSecret, hub: userDeviceHub })
    : undefined;
  const deviceSessions = {
    prisma,
    devices: userDevices ?? new UserDevices({ prisma, forwardSecret: userDeviceSecret }),
  };
  const directory = await scimDirectory(prisma, env);
  let releaseAccountRemote: (accountId: string) => Promise<void> = async () => {};
  let recordRemoteHostMember: ((subject: string) => Promise<void>) | undefined;
  let revokeRemoteHostMemberOnCentral: ((subject: string) => Promise<unknown>) | undefined;
  const auth = createAuth(prisma, {
    apiKeyRequestsPerMinute: env.botApi?.apiKeyRequestsPerMinute,
    directoryProvisioning: Boolean(directory),
    analytics,
    partnerProgram,
    passwordAuth: env.passwordAuth,
    breachedPasswordCheck: env.breachedPasswordCheck,
    oidc: env.oidc,
    social: env.social,
    identityExchange: env.identityExchange,
    enrollRemoteDevice: (input) => enrollRemoteDeviceKey(prisma, input),
    resolveRemoteEnter:
      env.identityExchange?.kind === "local"
        ? (input) =>
            admitRemoteVisitor(prisma, {
              ...input,
              onAdmit: recordRemoteHostMember,
            })
        : undefined,
    legacyAccountsClaimable:
      env.identityExchange?.kind === "local" && env.legacyAccountsClaimable === true,
    secret: env.authSecret,
    baseURL: env.authUrl,
    webOrigin: env.webOrigin,
    signupsEnabled: env.signupsEnabled,
    signupAllowlist: env.signupAllowlist,
    emailAllowlist: env.emailAllowlist,
    requireVerifiedEmail: verifiedEmailRequired(email),
    // The desktop token marks a local stack. A trial that invites a second person
    // sets RAKAZO_SINGLE_ACCOUNT=false so the first signup does not close the rest.
    admitsSignup:
      env.desktopStackToken && process.env.RAKAZO_SINGLE_ACCOUNT !== "false"
        ? localSignupAdmitter(env.desktopStackToken)
        : undefined,
    email,
    logger: authLibraryLogger("auth.request.failed"),
    onEmailError,
    afterSignIn:
      email && emailCopyAvailable("welcome")
        ? (userId, headers) =>
            sendWelcomeEmail(
              {
                prisma,
                email,
                origin: env.authUrl,
                secret: env.authSecret,
                onError: emailErrorLogger("welcome email delivery failed"),
              },
              userId,
              headers,
            )
        : undefined,
    extraOrigins: [...mobileAuthOrigins(env.nodeEnv), ...env.extraAuthOrigins],
    androidAppCertFingerprints: env.passkeyAndroidCertFingerprints,
    ...accountLifecycleHooks({
      spaceDeletion: spaceDeletionDeps,
      events,
      billing,
      pushTokens,
      workActivities,
      deviceSessions,
      beforeDelete: (userId) => releaseAccountRemote(userId),
      remoteRegistry: () =>
        revokeRemoteHostMemberOnCentral
          ? { revokeMember: revokeRemoteHostMemberOnCentral }
          : undefined,
    }),
  });
  await auth.apiKeys?.syncApiKeyRateLimit();
  const oauthTokenUpgrade = auth
    .encryptStoredOAuthTokens()
    .catch((error) => getLogger().error("oauth token encryption upgrade failed", error));
  const mcpArgsMove = moveMcpArgsIntoSecrets(prisma, secrets, { signal: shutdown.signal })
    .then(({ moved }) => {
      if (moved) getLogger().info("mcp server arguments encrypted", { count: moved });
    })
    .catch((error) => {
      if (!shutdown.signal.aborted) getLogger().error("mcp server arguments move failed", error);
    });
  // One provider instance so emulator launches and polls share the same Map.
  const cloudAgent = createCloudAgentConnection({
    CLOUD_AGENT_PROVIDER: env.cloudAgentProvider,
    CURSOR_API_KEY: env.cursorApiKey,
    CLOUD_AGENT_SPACE_ID: env.cloudAgentSpaceId,
  });
  const paymentWallet = await createPaymentWalletProvider({
    PAYMENT_WALLET_PROVIDER: env.paymentWalletProvider,
    PAYMENT_WALLET_CLIENT_ID: env.paymentWalletClientId,
  });
  // One cache serves models.list, selection validation, and run-time model
  // resolution alike, so a list call warms the run path in this process.
  const codexCatalog = new CodexCatalogCache();
  // The computers bots may reach: paired desktops, and this server's own screen when it has one.
  const botUserDevices =
    userDevicesOverride ??
    withHostComputerScreen(userDevices, {
      prisma,
      sandboxKind: env.sandboxProvider,
      url: env.sandboxOptions.hostComputerUrl,
      token: env.sandboxOptions.hostComputerToken,
    });
  const { runtime, executor, jobHandlers, messagingDelivery, teamChat, pageRevisions } =
    createRunRuntime(runtimeEnv, connectors, {
      billingEnabled: modelCreditsEnabled,
      mediaGeneration,
      storageWarning: (id) => deliverStorageWarning({ prisma, email, events }, id),
      meetingWork: meetingProvider && meetings.work.bind(meetings),
      meetingCalendarSync:
        meetingCalendar && (({ connectionId }) => meetingCalendar.sync(connectionId)),
      contextStrategy,
      prisma,
      runtime: baseRuntime,
      pageRevisionRuntime: runtimeOverride ?? new PiAgentRuntime(),
      codexCatalog,
      sandbox,
      memory,
      memoryProviders,
      home,
      artifacts,
      secretStore: secrets,
      secretHttp: remoteConnectors,
      notifications,
      jobs,
      events,
      onTicketChange: ticketChanges,
      email: botEmail,
      // Single-process mode answers the job here; otherwise the worker does.
      lifecycleEmail:
        email && lifecycleEmailKinds.length > 0
          ? createLifecycleEmailSender({
              renderExpiry: (user, activity) =>
                planExpiryEmail(user, { webOrigin: env.webOrigin }, "vi", { activity }),
              kinds: lifecycleEmailKinds,
              prisma,
              email,
              jobs,
              analytics,
            })
          : undefined,
      messaging,
      isMessagingInstallationActive: messagingInstallations
        ? (id: string) => messagingInstallations.isActive(id)
        : undefined,
      cloudAgent,
      userDevices: botUserDevices,
      paymentWallet,
      web,
      browser,
      stoppingSignal: shutdown.signal,
      shutdownSignal: runDrain.signal,
      now,
    });

  if (inMemoryJobs) {
    await inMemoryJobs.start(jobHandlers);
  }
  runs?.attach(jobHandlers);
  const reconciler = inMemoryJobs
    ? createRunReconciler(
        {
          prisma,
          secretStore: secrets,
          jobs,
          events,
          notifications,
          cloudAgent,
          userCloudAgents,
          paymentWallet,
          mediaGeneration,
          billingEnabled: modelCreditsEnabled || prepaidPlansEnabled,
        },
        {},
        { messagingDelivery, teamChat },
      )
    : undefined;
  reconciler?.start();
  const sendStorageWarning = async (id: string) => {
    try {
      await deliverStorageWarning({ prisma, email, events }, id);
      await jobs.cancel(`storage.warning:${id}`);
    } catch (error) {
      if (error instanceof LeaseHeldError) return;
      await jobs.enqueue({
        name: "storage.warning",
        payload: { id },
        replaceKey: `storage.warning:${id}`,
      });
      throw error;
    }
  };
  const stopStorageWarnings = billing
    ? await realtime.subscribe("storage.warning", (id) => {
        if (id) void bestEffort("deliver storage warning", sendStorageWarning(id));
        else
          void bestEffort(
            "recover pending storage warnings",
            runAsSystem("read pending storage warnings", async () => {
              const pending = await prisma.storageWarning.findMany({ select: { id: true } });
              await Promise.all(
                pending.map((row) =>
                  bestEffort("recover storage warning", sendStorageWarning(row.id)),
                ),
              );
            }),
          );
      })
    : undefined;
  const stopReferralEmails =
    email && billing?.referralsEnabled && emailCopyAvailable("referral")
      ? startHourlySweep(
          sendReferralEmails({
            prisma,
            email,
            appUrl: new URL("/app", env.webOrigin).href,
            origin: env.authUrl,
            secret: env.authSecret,
            onError: onEmailError,
          }),
          onEmailError,
        )
      : undefined;

  // Self-hosted deployments without billing keep every saved home.
  const stopHomeRetention =
    email && billing && home instanceof ObjectAgentHomeStore
      ? startHourlySweep(
          homeRetentionSweep({
            prisma,
            email,
            appUrl: new URL("/app", env.webOrigin).href,
            syncBilling: (customerId) => billing.sync(customerId),
            onError: (error) => getLogger().error("saved home retention failed", error),
          }),
          (error) => getLogger().error("saved home retention failed", error),
        )
      : undefined;

  const stopOrganizationDeletions = startHourlySweep(
    finishStalledOrganizationDeletions({ ...spaceDeletionDeps, billing }),
    (error) => getLogger().error("stalled organization deletion failed", error),
  );

  const localIdentity = env.identityExchange?.kind === "local" ? env.identityExchange : undefined;
  const issuerIdentity = env.identityExchange?.kind === "issuer" ? env.identityExchange : undefined;
  const localDeviceId = localIdentity?.deviceId;
  const connectorTokens = createConnectorTokenHold();
  const configuredRemote =
    issuerIdentity && env.remoteAccess
      ? createRemoteAccessProvider({
          accountId: env.remoteAccess.accountId,
          zoneId: env.remoteAccess.zoneId,
          apiToken: env.remoteAccess.apiToken,
          nameSuffix: env.remoteAccess.nameSuffix,
          onRunToken: ({ objectId, runToken }) => connectorTokens.put(objectId, runToken),
        })
      : undefined;
  const remoteProvider = configuredRemote
    ? {
        provision: configuredRemote.provision.bind(configuredRemote),
        release: async (input: { objectId: string }) => {
          connectorTokens.delete(input.objectId);
          await configuredRemote.release(input);
        },
      }
    : undefined;
  const deployedRemote =
    remoteProviderForDeployment({ localDeviceId, configured: remoteProvider }) ??
    unavailableRemoteAccessProvider();
  releaseAccountRemote = async (accountId) => {
    const now = new Date();
    const portal = await listRemoteHosts(prisma, deployedRemote, { accountId, now });
    for (const device of portal.devices) {
      if (!device.remoteEnabled) continue;
      await setRemoteHost(prisma, deployedRemote, remoteSeatPolicy(), {
        accountId,
        deviceId: device.deviceId,
        enabled: false,
        confirmed: true,
        now,
      });
    }
  };
  // Only the central service can grant an AIKING tunnel to its owner.
  const managesTeamTunnels = Boolean(issuerIdentity || (env.emailAllowlist && !localDeviceId));
  const accountEdition = async (userId: string): Promise<Edition | null> => {
    if (!managesTeamTunnels) return "team";
    const user = await runAsSystem("read an account's edition", () =>
      prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
    );
    return user ? emailEdition(prisma, user.email, "team-only") : null;
  };
  const remoteRegistry =
    localIdentity?.devicePrivateKey && localDeviceId
      ? createRemoteRegistryClient({
          origin: new URL(localIdentity.centralAuthUrl).origin,
          deviceId: localDeviceId,
          privateKey: localIdentity.devicePrivateKey,
          // The native web host serves the UI and proxies API/WebSocket requests.
          originService: env.webOrigin,
        })
      : undefined;
  if (remoteRegistry) {
    recordRemoteHostMember = async (subject) => {
      await remoteRegistry.recordMember(subject);
    };
    revokeRemoteHostMemberOnCentral = async (subject) => {
      await remoteRegistry.revokeMember(subject);
    };
  }
  const remoteConnector = localDeviceId
    ? startRemoteConnector({
        executable: () =>
          resolveConnectorExecutable({
            toolsDir: path.join(env.dataDir, "tools"),
            override: process.env.RAKAZO_REMOTE_CONNECTOR,
          }),
        onError: (error) => getLogger().error("remote access connector unavailable", error),
        onStop: () => {
          void remoteRegistry?.present(true).catch(() => undefined);
        },
      })
    : undefined;
  const adoptConnector = (token: string | undefined) => {
    if (!remoteConnector) return;
    if (token) remoteConnector.adopt(token);
    else remoteConnector.stop();
  };
  const seenRemoteNonces = new Map<string, number>();
  const localPresence = localDeviceId
    ? startLocalPresence({
        intervalMs: Math.floor(REMOTE_OFFLINE_AFTER_MS / 4),
        leading: true,
        signedInAccount: () => soleSignedInAccount(prisma),
        accountStillSignedIn: (accountId) => accountHasSession(prisma, accountId),
        onSignedOut: () => remoteConnector?.stop(),
        present: async (accountId) => {
          if (remoteRegistry) {
            const result = await remoteRegistry.present(remoteConnector?.failed());
            adoptConnector(result.connectorToken);
            return result.portal;
          }
          return presentLocalComputer(prisma, deployedRemote, localDeviceId, accountId);
        },
        onError: (error) => getLogger().error("local remote presence failed", error),
      })
    : undefined;
  // Meeting requests use a runtime with no persistent session recording.
  const meetingRuntime = new PiAgentRuntime();
  const meetingMedia =
    meetingMediaConfig &&
    meetingProvider &&
    (await import("./meetings/media/app-meeting-media.js")).appMeetingMedia({
      prisma,
      secrets,
      env,
      runtime: meetingRuntime,
      resolveModel: executor.resolveModel,
      config: meetingMediaConfig,
      billingEnabled: modelCreditsEnabled || prepaidPlansEnabled,
      providerId: meetingProvider.describe().id,
      enabled: (spaceId) => meetings.enabled(spaceId),
    });

  const router = createRouter({
    // Only computers people paired: nothing clears a routine's "Use my computer" when this
    // server's own screen is turned off and on again.
    userDevices: userDevicesOverride ?? userDevices,
    pageRevisions,
    meetings,
    meetingCalendar,
    meetingAnswers: createMeetingAnswers({
      prisma,
      runtime: meetingRuntime,
      resolveModel: executor.resolveModel,
      offline: meetingProvider?.describe().capabilities.offline === true,
      billingEnabled: modelCreditsEnabled || prepaidPlansEnabled,
    }),
    speechSummary:
      env.voiceSummaryMinChars === undefined
        ? undefined
        : {
            minChars: env.voiceSummaryMinChars,
            summarize: createSpeechSummarizer({
              prisma,
              runtime,
              resolveModel: executor.resolveModel,
            }),
          },
    analytics,
    pluginRepoFetcher,
    pluginMarketplaceRead,
    cloudAgent,
    userCloudAgents,
    paymentWallet,
    codexCatalog,
    prisma,
    localDeviceId,
    localPresence,
    remoteAccess: remoteProvider,
    remoteRegistry,
    accountEdition,
    adoptConnector,
    issueRemoteEnter: issuerIdentity
      ? async ({ accountId, email, deviceId }) => {
          const entrance = await remoteHostEntrance(prisma, deviceId, new Date());
          if (entrance?.state !== "ready" || !env.remoteAccess) return null;
          const key = await remoteDeviceKeyFor(prisma, entrance.deviceId);
          if (!key || key.revokedAt || (await accountEdition(key.accountId)) !== "team")
            return null;
          const ticket = await issueRemoteEnterTicket(issuerIdentity, {
            subject: accountId,
            device: entrance.deviceId,
            email,
          });
          return `https://${remoteConnectorHostname(entrance.logicalHost, env.remoteAccess.nameSuffix)}/remote-enter#${ticket}`;
        }
      : undefined,
    notifications,
    pushTokens,
    workActivities,
    events,
    ticketChanges,
    boardEvents,
    auth,
    jobs,
    sandbox,
    memory,
    memoryProviders,
    home,
    secrets,
    oauthLogins,
    integrationSettings,
    trustedOrigin: (origin) => isTrustedOrigin(origin, env),
    mcpOAuth,
    mcp,
    connectors: stack.connector,
    remoteConnectors,
    modelConnectionFetch,
    // The scripted runtime never calls a provider, so neither does its connect.
    modelConnectionCheck: env.agentRuntime === "pi" ? verifyModelServesAgents : undefined,
    artifacts,
    email,
    onEmailError,
    dataDir: env.dataDir,
    billing,
    productUpdate: serverUpdateProbeFromConfiguration(),
    messagingInstallations,
    messagingConfiguration: messagingConnections,
    messagingDelivery,
    messaging: {
      get enabled() {
        return (messaging?.platforms().length ?? 0) > 0;
      },
      get providers() {
        return messaging?.platforms().map((platform) => platform.provider) ?? [];
      },
      get addresses() {
        return messagingAddresses(messaging?.platforms() ?? []);
      },
      resolveAddresses: messaging?.resolveAddresses?.bind(messaging),
      openSignup: env.messagingOpenSignup,
    },
    env: {
      ...routerEnv(env),
      nativeHostBridge,
    },
  });
  const app = new Hono();
  app.onError(handleHttpError);
  if (localIdentity)
    app.use("*", async (c, next) => {
      await next();
      const policy = c.res.headers.get("content-security-policy");
      if (policy)
        c.header(
          "content-security-policy",
          withPortalFrameAncestor(policy, localIdentity.centralOrigin),
        );
    });
  if (localIdentity) {
    app.get("/api/remote-entry", (c) => {
      c.header("cache-control", "no-store");
      return c.json({
        kind: "computer",
        deviceId: localIdentity.deviceId,
        portalOrigin: localIdentity.centralOrigin,
      });
    });
  }
  const downloads = desktopDownloads();
  app.get("/api/desktop-downloads", async (c) => {
    const value = await downloads().catch(() => null);
    c.header("cache-control", value ? "public, max-age=300" : "no-store");
    return value ? c.json(value) : c.json({ error: "unavailable" }, 503);
  });
  if (issuerIdentity) {
    app.get("/api/remote-entry", (c) => {
      c.header("cache-control", "no-store");
      return c.json({
        kind: "portal",
        portalOrigin: env.webOrigin,
        frameSrc: env.remoteAccess ? [`https://*.${env.remoteAccess.nameSuffix}`] : [],
      });
    });
    app.post("/api/remote-host", async (c) =>
      handleRemoteHostRequest(c.req.raw, {
        lookup: async (deviceId) => {
          const key = await remoteDeviceKeyFor(prisma, deviceId);
          if (!key || key.revokedAt) return undefined;
          return { accountId: key.accountId, publicKey: key.publicKey };
        },
        seenNonce: (nonce) => {
          const at = seenRemoteNonces.get(nonce);
          if (at === undefined) return false;
          if (Date.now() - at > 120_000) {
            seenRemoteNonces.delete(nonce);
            return false;
          }
          return true;
        },
        rememberNonce: (nonce) => {
          const now = Date.now();
          if (seenRemoteNonces.size > 10_000) {
            for (const [key, at] of seenRemoteNonces) {
              if (now - at > 120_000) seenRemoteNonces.delete(key);
            }
          }
          seenRemoteNonces.set(nonce, now);
        },
        act: (signed) =>
          actSignedRemoteHost({
            prisma,
            provider: deployedRemote,
            policy: remoteSeatPolicy(),
            tokens: connectorTokens,
            signed,
            included: async (accountId) => (await accountEdition(accountId)) === "team",
            editionFor: accountEdition,
          }),
      }),
    );
  }
  const inFlight = trackInFlightRequests();
  app.use("*", inFlight.middleware);
  app.use("*", requestLogging(logger));
  app.use("*", clientIpMiddleware(clientIp, env.clientIpHeader));
  app.use(
    "*",
    cors({
      origin: (origin, c) => {
        // Anyone may submit a plugin from any site; the endpoint reads no cookies.
        if (c.req.path === PLUGIN_SUBMISSIONS_PATH) return "*";
        if (!origin) return env.webOrigin;
        return isTrustedOrigin(origin, env) ? origin : "";
      },
      credentials: true,
      exposeHeaders: [SERVER_BUILD_HEADER, "x-voice-id"],
    }),
  );
  const { readSession, sendRenewedCookies, requestSession, sessionActor } = requestSessions({
    auth,
    prisma,
  });
  app.use("*", sendRenewedCookies);
  // Session and account replies must never be stored by a client or an HTTP cache.
  for (const path of ["/api/auth/*", "/rpc/*"]) {
    app.use(path, async (c, next) => {
      await next();
      c.header("cache-control", "no-store");
    });
  }
  mountAuthCapabilities(app, { env, auth, email, billing });
  mountAppAssociation(app, env);
  if (localEmailEmulator && env.nodeEnv === "development") {
    app.get(
      "/api/dev/emails",
      () =>
        new Response(JSON.stringify(localEmailEmulator.sent), {
          headers: { "cache-control": "no-store", "content-type": "application/json" },
        }),
    );
  }
  app.route(
    "/",
    monitoringRoutes(
      env.browserMonitoring,
      fetch,
      async (request) => (await readSession(request))?.user.id,
    ),
  );
  app.route("/", cspReportRoutes(requestClientIp));
  app.route(
    "/",
    pluginSubmissionRoutes({
      prisma,
      email,
      adminEmails: env.adminEmails,
      webOrigin: env.webOrigin,
      clientIp: requestClientIp,
      onEmailError,
    }),
  );
  app.route("/", marketingEmailRoutes(prisma, env.authSecret));
  mountApiRequestBodyLimits(app);
  mountScreenTarget(app, prisma, env.screenProxySecret);
  mountScriptAssets(app);
  mountSharedPages(app, prisma, requestClientIp);
  const auditAuthResponse = createAuthResponseAudit();
  for (const [path, reason] of SYSTEM_CONTEXT_PATHS) {
    app.use(path, (_c, next) => runAsSystem(reason, next));
  }
  directory?.mount(app, {
    prisma,
    pushTokens,
    devices: deviceSessions,
    events,
    meetingCalendar,
    afterDeparture: (actor, departure) =>
      afterSpaceDeparture(
        { prisma, sandbox, jobs, events, meetings, meetingCalendar },
        actor,
        departure,
      ),
  });
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const path = new URL(c.req.url).pathname.replace("/api/auth", "");
    if (isBlockedAuthPath(path)) {
      return c.json({ error: "Not available in version 1" }, 404);
    }
    const ip = requestClientIp(c);
    const response = await withAuthLibraryFailures(() =>
      auth.handler(withClientIp(emptyAuthBodyAsJson(c.req.raw), ip)),
    );
    await auditAuthResponse(path, ip, response);
    return response;
  });
  app.get("/internal/desktop-active-runs", async (c) => {
    if (
      !validLocalSettingsToken(env.desktopStackToken, c.req.header(LOCAL_SETTINGS_TOKEN_HEADER))
    ) {
      return c.notFound();
    }
    const run = await runAsSystem("check for active work before a desktop update", () =>
      prisma.run.findFirst({
        where: { status: { in: [...ACTIVE_RUN_STATUSES] } },
        select: { id: true },
      }),
    );
    c.header("Cache-Control", "no-store");
    return c.json({ active: run !== null });
  });
  mountLocalComputerHost(app, {
    token: env.desktopStackToken,
    sandboxProvider: env.sandboxProvider,
    nativeHostBridge,
    prisma,
    onChanged: async () => {
      const accounts = await runAsSystem("notify signed-in accounts of the computer mode", () =>
        prisma.session.findMany({
          where: { expiresAt: { gt: new Date() } },
          distinct: ["userId"],
          select: { userId: true },
        }),
      );
      await Promise.all(
        accounts.map(({ userId }) =>
          events.publishSpaceChange?.(accountPreferencesChangesScope(userId), "preferences"),
        ),
      );
    },
  });
  if (userDeviceHub && userDevices) {
    mountUserDeviceRoutes(app, {
      prisma,
      hub: userDeviceHub,
      devices: userDevices,
      forwardSecret: userDeviceSecret,
      pairingSecret: createHmac("sha256", env.encryptionKey)
        .update("rakazo:user-device-pair:v1")
        .digest("hex"),
      session: async (request) => {
        const found = await readSession(request);
        return found ? { userId: found.user.id, sessionId: found.session.id } : null;
      },
      trustedOrigin: (origin) => isTrustedOrigin(origin, env),
    });
  }
  if (messagingInstallations) {
    // Slack's registered redirect; the signed-in app finishes it so only the installer can.
    app.get("/api/v1/messaging/install/slack/callback", (c) => {
      const target = new URL("/messaging/slack/callback", env.webOrigin);
      target.search = new URL(c.req.url).search;
      return c.redirect(target.toString());
    });
  }
  mountRpcRoute(app, router, requestSession, env, {
    beforeHandle: async (c, actor) => {
      const portalRpcAllowedForFree =
        c.req.path === "/rpc/bootstrap" ||
        c.req.path.startsWith("/rpc/remoteHosts/") ||
        c.req.path.startsWith("/rpc/analytics/") ||
        c.req.path.startsWith("/rpc/organizations/") ||
        c.req.path.startsWith("/rpc/account/") ||
        c.req.path.startsWith("/rpc/trustedLinkSites/");
      if (portalRpcAllowedForFree) return undefined;
      // On an identity portal, a hosted workspace is a separate service. Its own
      // billing routes and plan checks govern it when the deployment offers Cloud.
      const portalOnly = Boolean(issuerIdentity && env.emailAllowlist === "team" && !billing);
      const privateDesktopOnly =
        !issuerIdentity &&
        env.emailAllowlist &&
        !localDeviceId &&
        (await accountEdition(actor.userId)) !== "team";
      if (portalOnly || privateDesktopOnly) {
        // The oRPC error shape, so the web app reads it like any other RPC failure.
        return c.json(
          {
            json: {
              defined: false,
              code: WEB_APP_NOT_INCLUDED,
              status: 403,
              message: "This account uses the desktop app",
            },
          },
          403,
          { "cache-control": "no-store" },
        );
      }
      return undefined;
    },
  });
  if (auth.apiKeys) mountPublicApiRoutes(app, { prisma, auth: auth.apiKeys });
  mountAccountExportRoute(app, { prisma, auth, artifacts, home });
  mountAuditExportRoute(app, { prisma, sessionActor });
  mountVoiceHttpRoutes(app, { prisma, secrets, env }, (c) => sessionActor(c.req.raw));
  mountAccountImportRoute(
    app,
    { ...spaceDeletionDeps, maxArtifactBytes: env.maxUploadSizeBytes },
    sessionActor,
  );
  if (meetingProvider) mountMeetingWebhook(app, meetings);
  meetingMedia?.mount(app);
  if (meetingCalendar) mountMeetingCalendarHttp(app, meetingCalendar, sessionActor);
  mountWebhookHttpRoutes(app, { prisma, secrets, events, jobs });
  if (env.inboundEmail) {
    mountEmailInboundRoute(app, {
      prisma,
      events,
      jobs,
      ...env.inboundEmail,
      storeAttachment: ({ spaceId, userId, ...input }) =>
        storeInboundAttachment(
          { prisma, artifacts, maxUploadSizeBytes: env.maxUploadSizeBytes },
          { spaceId, userId },
          input,
        ),
    });
  }
  if (billing && billingProvider) {
    mountBillingRoutes(app, {
      billing,
      provider: billingProvider,
      webOrigin: env.webOrigin,
      authenticate: sessionActor,
    });
  }
  const messagingRuntime =
    messaging && messagingDelivery && teamChat
      ? await startMessagingRuntime({
          app,
          prisma,
          events,
          jobs,
          sandbox,
          secrets,
          artifacts,
          env,
          messaging,
          messagingInstallations,
          delivery: messagingDelivery,
          teamChat,
        })
      : undefined;

  app.route(
    "/",
    healthRoutes(
      () => ({
        runtime: env.agentRuntime,
        sandbox: env.sandboxProvider,
        integrations: [stack.composio, pipedream].flatMap((provider) =>
          provider ? [provider.describe().id] : [],
        ),
        messaging: Boolean(messaging),
        email: email?.describe().id ?? null,
        billing: billingProvider?.describe().id ?? null,
        jobs: jobKind,
        realtime: realtime.describe().id,
        secrets: secrets.describe(),
        degraded: secrets.describe().capabilities.degraded ?? false,
        revision: env.gitSha ?? null,
      }),
      databaseProbe(prisma),
    ),
  );

  let stopped: Promise<void> | undefined;
  return {
    app,
    prisma,
    jobs,
    sandbox,
    composio: stack.composio,
    connectors: stack.connector,
    messaging,
    email,
    notifications,
    executor,
    runtime,
    awaitIdle: inMemoryJobs ? () => inMemoryJobs.awaitIdle() : undefined,
    backgroundFailures: inMemoryJobs ? () => inMemoryJobs.failureCounts() : undefined,
    handleUpgrade: userDeviceHub?.handleUpgrade,
    stop: (options = {}) => {
      if (!options.letRunsFinish) runDrain.end();
      stopped ??= (async () => {
        // Abort in-flight continueRun boot waits before draining jobs so stop() cannot sit
        // on waitForComputerReady for the full boot-wait window during shared Postgres journeys.
        // It also ends run claims at once, while ordinary requests still finish.
        shutdown.abort();
        // Aborted runs hand themselves back while realtime is still open to announce them.
        const runsStopped = runs?.stop();
        // The next release polls for chat messages now; replies from turns still running send.
        await messagingRuntime?.stopReceiving();
        await options.connectionsClosed;
        // Handlers still running would otherwise query the pool after it ends.
        const requestsSettled = settleWithTimeout(inFlight.settled(), REQUEST_DRAIN_MS);
        auth.disposeOidcDiscovery();
        await userDeviceHub?.close();
        await oauthLogins.abortAll();
        await stopStorageWarnings?.();
        await stopReferralEmails?.();
        await stopHomeRetention?.();
        await stopOrganizationDeletions();
        remoteConnector?.stop();
        await localPresence?.stop();
        await reconciler?.stop();
        await oauthTokenUpgrade;
        await mcpArgsMove;
        await runsStopped;
        await messagingRuntime?.stop();
        await requestsSettled;
        await botEmail?.drain?.();
        await email?.drain?.();
        await closeServerFoundation(foundation, { jobs, connectors });
        await bestEffort("close database pool", created.pool?.end());
        await bestEffort("close job database pool", ownedJobPool?.end());
        await analytics?.flush();
        await logger.flush({ timeoutMs: 2_000 });
      })();
      return stopped;
    },
  };
}
