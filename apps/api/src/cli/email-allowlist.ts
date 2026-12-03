import { contentKeyProviderFromEnv } from "@rakazo/adapters";
import {
  authEmailAllowlistMode,
  parseEmailAllowlistArgs,
  parseIdentityExchangeConfig,
  runEmailAllowlist,
} from "@rakazo/auth";
import { loadRootEnv } from "@rakazo/core/node/load-root-env";
import { createDb, runAsSystem } from "@rakazo/db";

loadRootEnv();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");

const command = parseEmailAllowlistArgs(process.argv.slice(2));
const { prisma, pool } = createDb(databaseUrl, {
  applicationName: "rakazo-email-allowlist",
  keyProvider: contentKeyProviderFromEnv(),
});
try {
  const identity = parseIdentityExchangeConfig(process.env.RAKAZO_IDENTITY_EXCHANGE);
  const mode = authEmailAllowlistMode(
    process.env.AUTH_EMAIL_ALLOWLIST,
    identity?.kind === "issuer" ? identity.issuer : undefined,
  );
  const policy = mode === "team" ? "team-only" : "invite-only";
  const text = await runAsSystem("edit the email allowlist", () =>
    runEmailAllowlist(prisma, command, policy),
  );
  process.stdout.write(text);
} finally {
  await prisma.$disconnect();
  await pool.end();
}
