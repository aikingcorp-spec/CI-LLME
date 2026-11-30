import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { mountAuditExportRoute } from "./audit-export.js";

vi.mock("@rakazo/db", () => ({
  auditLogAccess: vi.fn(async () => ({ organizationId: "org-1", scope: "all" })),
  auditLogScope: vi.fn((_access: unknown, filter: unknown) => filter),
  exportAuditEvents: vi.fn(async function* () {
    yield '{"id":"e1"}\n';
  }),
  recordAuditEvent: vi.fn(async () => {}),
}));

describe("audit log export", () => {
  it("downloads under the VNBot name, never the upstream one", async () => {
    const app = new Hono();
    mountAuditExportRoute(app, {
      prisma: {} as never,
      sessionActor: async () => ({ userId: "user-1" }) as never,
    });
    const response = await app.request("/api/audit-events/export");
    expect(response.status).toBe(200);
    const disposition = response.headers.get("content-disposition") ?? "";
    expect(disposition).toMatch(/filename="vnbot-audit-log-\d{4}-\d{2}-\d{2}\.jsonl"/);
    expect(disposition.toLowerCase()).not.toContain("rakazo");
    expect(await response.text()).toBe('{"id":"e1"}\n');
  });
});
