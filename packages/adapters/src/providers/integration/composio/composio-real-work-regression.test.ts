import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AdapterContext, ConnectorEvent, ConnectorWorkspaceFiles } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { COMPOSIO_MULTI_EXECUTE_TOOL } from "./composio-batch.js";
import type { ComposioClient, ComposioSession } from "./composio-connector.js";
import { ComposioConnector } from "./composio-connector.js";

function normalizeWorkspacePath(rawPath: string): string {
  const normalized = path.posix.normalize(rawPath.trim().replace(/\\/g, "/")).replace(/^\/+/, "");
  const clean = normalized.replace(/^\.\//, "");
  if (!clean || clean === "." || clean === ".." || clean.startsWith("../")) {
    throw new Error(`Invalid workspace path: ${rawPath}`);
  }
  return clean;
}

function guessMimeType(filePath: string): string {
  if (filePath.endsWith(".pdf")) return "application/pdf";
  if (filePath.endsWith(".csv")) return "text/csv";
  return "text/plain";
}

function createDiskWorkspaceFiles(root: string): ConnectorWorkspaceFiles {
  return {
    readFile: async (workspacePath: string) => {
      const relative = normalizeWorkspacePath(workspacePath);
      const fullPath = path.join(root, relative);
      const { readFile } = await import("node:fs/promises");
      const bytes = new Uint8Array(await readFile(fullPath));
      return {
        bytes,
        name: path.posix.basename(relative),
        mimeType: guessMimeType(relative),
      };
    },
    writeFile: async (fileName: string, content: Uint8Array) => {
      const relative = normalizeWorkspacePath(`downloads/${fileName}`);
      const fullPath = path.join(root, relative);
      await mkdir(path.dirname(fullPath), { recursive: true });
      await writeFile(fullPath, content);
      return { path: relative };
    },
  };
}

const GMAIL_SEND_EMAIL_SCHEMA = {
  type: "object",
  required: ["recipient_email", "subject", "body"],
  properties: {
    recipient_email: { type: "string" },
    subject: { type: "string" },
    body: { type: "string" },
    attachment: {
      anyOf: [
        {
          type: "object",
          file_uploadable: true,
          description: "File to attach to the email.",
          properties: {
            name: { type: "string" },
            mimetype: { type: "string" },
            s3key: { type: "string" },
          },
          required: ["name", "mimetype", "s3key"],
        },
        { type: "null" },
      ],
    },
  },
};

const GMAIL_CREATE_DRAFT_SCHEMA = {
  type: "object",
  required: ["recipient_email", "subject", "body"],
  properties: {
    recipient_email: { type: "string" },
    subject: { type: "string" },
    body: { type: "string" },
    attachment: {
      type: "object",
      file_uploadable: true,
      properties: {
        name: { type: "string" },
        mimetype: { type: "string" },
        s3key: { type: "string" },
      },
      required: ["name", "mimetype", "s3key"],
    },
    attachments: {
      type: "array",
      items: {
        type: "object",
        file_uploadable: true,
        properties: {
          name: { type: "string" },
          mimetype: { type: "string" },
          s3key: { type: "string" },
        },
      },
    },
  },
};

const GOOGLEDRIVE_UPLOAD_FILE_SCHEMA = {
  type: "object",
  required: ["file_to_upload"],
  properties: {
    file_to_upload: {
      type: "object",
      file_uploadable: true,
      description: "File to upload to Google Drive.",
      properties: {
        name: { type: "string" },
        mimetype: { type: "string" },
        s3key: { type: "string" },
      },
      required: ["name", "mimetype", "s3key"],
    },
    folder_to_upload_to: { type: "string" },
  },
};

async function collectEvents(events: AsyncIterable<ConnectorEvent>): Promise<ConnectorEvent[]> {
  const out: ConnectorEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

describe("Composio real-work regression: create workspace file -> email attachment -> Google Drive upload", () => {
  it("never exposes s3key in schemas and automatically stages Vietnamese workspace files for Gmail and Google Drive", async () => {
    const workspaceRoot = await mkdtemp(path.join(tmpdir(), "composio-regression-"));
    try {
      await mkdir(path.join(workspaceRoot, "reports"), { recursive: true });
      await mkdir(path.join(workspaceRoot, "attachments"), { recursive: true });
      await writeFile(
        path.join(workspaceRoot, "reports/bao-cao-ban-hang.pdf"),
        "%PDF-1.4 Báo cáo bán hàng tháng 12",
        "utf8",
      );
      await writeFile(
        path.join(workspaceRoot, "attachments/hoa-don.csv"),
        "ma_hd,so_tien\nHD001,250000\n",
        "utf8",
      );
      await writeFile(
        path.join(workspaceRoot, "reports/tom-tat.txt"),
        "Tóm tắt doanh thu quý IV",
        "utf8",
      );

      const workspaceFiles = createDiskWorkspaceFiles(workspaceRoot);
      const uploadedFiles: Array<{
        name: string;
        type: string;
        bodyText: string;
        toolSlug: string;
        toolkitSlug: string;
        s3key: string;
      }> = [];
      const executedCalls: Array<{ tool: string; args: Record<string, unknown> }> = [];

      const sessionExecute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
        executedCalls.push({ tool, args });
        if (tool === "COMPOSIO_SEARCH_TOOLS") {
          return {
            data: {
              results: [
                {
                  tool_slug: "GMAIL_SEND_EMAIL",
                  input_schema: structuredClone(GMAIL_SEND_EMAIL_SCHEMA),
                },
                {
                  tool_slug: "GMAIL_CREATE_EMAIL_DRAFT",
                  inputParameters: structuredClone(GMAIL_CREATE_DRAFT_SCHEMA),
                },
              ],
              tool_schemas: {
                GOOGLEDRIVE_UPLOAD_FILE: {
                  input_parameters: structuredClone(GOOGLEDRIVE_UPLOAD_FILE_SCHEMA),
                },
              },
            },
            error: null,
            resultType: "completed",
          };
        }
        if (tool === "COMPOSIO_GET_TOOL_SCHEMAS") {
          return {
            data: {
              schemas: {
                GMAIL_SEND_EMAIL: { input_schema: structuredClone(GMAIL_SEND_EMAIL_SCHEMA) },
                GOOGLEDRIVE_UPLOAD_FILE: {
                  inputSchema: structuredClone(GOOGLEDRIVE_UPLOAD_FILE_SCHEMA),
                },
              },
            },
            error: null,
            resultType: "completed",
          };
        }
        return {
          data: { ok: true, tool, logId: `log-${executedCalls.length}` },
          error: null,
          resultType: "completed",
        };
      });

      const session: ComposioSession = {
        sessionId: "sess-1",
        toolkits: vi.fn(async () => ({
          items: [
            { slug: "gmail", name: "Gmail", connection: { isActive: true } },
            { slug: "googledrive", name: "Google Drive", connection: { isActive: true } },
          ],
          nextCursor: null,
        })) as unknown as ComposioSession["toolkits"],
        tools: vi.fn(async () => [
          {
            type: "function",
            function: {
              name: "GMAIL_SEND_EMAIL",
              description: "Send an email",
              parameters: structuredClone(GMAIL_SEND_EMAIL_SCHEMA),
            },
          },
          {
            slug: "GMAIL_CREATE_EMAIL_DRAFT",
            description: "Create an email draft",
            inputParameters: structuredClone(GMAIL_CREATE_DRAFT_SCHEMA),
          },
          {
            slug: "GOOGLEDRIVE_UPLOAD_FILE",
            description: "Upload a file to Google Drive",
            input_parameters: structuredClone(GOOGLEDRIVE_UPLOAD_FILE_SCHEMA),
          },
        ]) as unknown as ComposioSession["tools"],
        execute: sessionExecute as unknown as ComposioSession["execute"],
        authorize: vi.fn() as unknown as ComposioSession["authorize"],
      };

      let uploadCount = 0;
      const client: ComposioClient = {
        create: vi.fn(async () => session),
        sessions: { use: vi.fn(async () => session) },
        connectedAccounts: {
          list: vi.fn(async () => ({
            items: [{ id: "acc-gmail" }, { id: "acc-drive" }],
            nextCursor: null,
          })),
          waitForConnection: vi.fn(),
          delete: vi.fn(),
        } as unknown as ComposioClient["connectedAccounts"],
        files: {
          upload: vi.fn(async ({ file, toolSlug, toolkitSlug }) => {
            uploadCount += 1;
            const s3key = `s3/uploads/${uploadCount}/${file.name}`;
            uploadedFiles.push({
              name: file.name,
              type: file.type,
              bodyText: await file.text(),
              toolSlug,
              toolkitSlug,
              s3key,
            });
            return { name: file.name, mimetype: file.type, s3key };
          }),
        },
        toolkits: {
          get: vi.fn(async () => [
            { slug: "gmail", noAuth: false },
            { slug: "googledrive", noAuth: false },
          ]),
        },
        getClient: () => ({
          tools: {
            list: vi.fn(async ({ toolkit_slug }) => ({
              items:
                toolkit_slug === "gmail"
                  ? [
                      {
                        slug: "GMAIL_SEND_EMAIL",
                        input_parameters: structuredClone(GMAIL_SEND_EMAIL_SCHEMA),
                      },
                    ]
                  : [
                      {
                        slug: "GOOGLEDRIVE_UPLOAD_FILE",
                        input_parameters: structuredClone(GOOGLEDRIVE_UPLOAD_FILE_SCHEMA),
                      },
                    ],
              next_cursor: null,
            })),
            retrieve: vi.fn(async (toolSlug: string) => {
              if (toolSlug === "GMAIL_SEND_EMAIL") {
                return { input_parameters: structuredClone(GMAIL_SEND_EMAIL_SCHEMA) };
              }
              if (toolSlug === "GMAIL_CREATE_EMAIL_DRAFT") {
                return { inputParameters: structuredClone(GMAIL_CREATE_DRAFT_SCHEMA) };
              }
              return { input_parameters: structuredClone(GOOGLEDRIVE_UPLOAD_FILE_SCHEMA) };
            }),
          },
        }),
        authConfigs: {
          list: vi.fn(async () => ({ items: [], nextCursor: null })),
        },
      };

      const provider = new ComposioConnector({
        apiKey: "test-key",
        client,
      });

      const context: AdapterContext = {
        operationId: "op-regression-1",
        traceId: "trace-regression-1",
        userId: "user-1",
        spaceId: "space-1",
        signal: new AbortController().signal,
        workspaceFiles,
        connectedConnections: [
          { id: "c1", connectorId: "composio", externalId: "gmail", displayName: "Gmail" },
          {
            id: "c2",
            connectorId: "composio",
            externalId: "googledrive",
            displayName: "Google Drive",
          },
        ],
      };

      // Step 1: Direct tool discovery hides s3key completely and instructs passing workspace path.
      const discovered = await provider.discoverTools(context);
      const directJson = JSON.stringify(discovered);
      expect(directJson).not.toContain("s3key");
      const gmailTool = discovered.find((t) => t.name === "GMAIL_SEND_EMAIL")!;
      const gmailAttachment = (
        gmailTool.inputSchema.properties as Record<string, Record<string, unknown>>
      ).attachment;
      expect(String(gmailAttachment?.description)).toContain("bot workspace");

      const driveAppTools = await provider.listAppTools(context, "googledrive");
      expect(JSON.stringify(driveAppTools)).not.toContain("s3key");

      // Step 2: ToolRouter dynamic discovery (COMPOSIO_SEARCH_TOOLS & COMPOSIO_GET_TOOL_SCHEMAS) also strips s3key.
      const searchEvents = await collectEvents(
        provider.execute(
          { executionId: "exec-1", tool: "COMPOSIO_SEARCH_TOOLS", args: { query: "email drive" } },
          context,
        ),
      );
      expect(searchEvents).toHaveLength(1);
      expect(searchEvents[0]?.type).toBe("result");
      expect(JSON.stringify(searchEvents[0])).not.toContain("s3key");

      const schemaEvents = await collectEvents(
        provider.execute(
          {
            executionId: "exec-2",
            tool: "COMPOSIO_GET_TOOL_SCHEMAS",
            args: { tool_slugs: ["GMAIL_SEND_EMAIL", "GOOGLEDRIVE_UPLOAD_FILE"] },
          },
          context,
        ),
      );
      expect(schemaEvents).toHaveLength(1);
      expect(schemaEvents[0]?.type).toBe("result");
      expect(JSON.stringify(schemaEvents[0])).not.toContain("s3key");

      // Step 3: Execute GMAIL_SEND_EMAIL with a workspace path -> stages PDF automatically without model needing s3key.
      const emailEvents = await collectEvents(
        provider.execute(
          {
            executionId: "exec-3",
            tool: "GMAIL_SEND_EMAIL",
            args: {
              recipient_email: "khachhang@example.vn",
              subject: "Báo cáo bán hàng",
              body: "Gửi bạn báo cáo đính kèm.",
              attachment: "reports/bao-cao-ban-hang.pdf",
            },
          },
          context,
        ),
      );
      expect(emailEvents).toEqual([expect.objectContaining({ type: "result" })]);

      const gmailExec = executedCalls.find((call) => call.tool === "GMAIL_SEND_EMAIL")!;
      expect(gmailExec.args.attachment).toEqual({
        name: "bao-cao-ban-hang.pdf",
        mimetype: "application/pdf",
        s3key: "s3/uploads/1/bao-cao-ban-hang.pdf",
      });

      // Step 4: Execute GOOGLEDRIVE_UPLOAD_FILE with relative "./" workspace path -> stages CSV automatically.
      const driveEvents = await collectEvents(
        provider.execute(
          {
            executionId: "exec-4",
            tool: "GOOGLEDRIVE_UPLOAD_FILE",
            args: {
              file_to_upload: "./attachments/hoa-don.csv",
              folder_to_upload_to: "root",
            },
          },
          context,
        ),
      );
      expect(driveEvents).toEqual([expect.objectContaining({ type: "result" })]);

      const driveExec = executedCalls.find((call) => call.tool === "GOOGLEDRIVE_UPLOAD_FILE")!;
      expect(driveExec.args.file_to_upload).toEqual({
        name: "hoa-don.csv",
        mimetype: "text/csv",
        s3key: "s3/uploads/2/hoa-don.csv",
      });
      expect(driveExec.args.folder_to_upload_to).toBe("root");

      // Step 5: Execute batch COMPOSIO_MULTI_EXECUTE_TOOL with multi-attachments & leading-slash workspace path.
      const batchEvents = await collectEvents(
        provider.execute(
          {
            executionId: "exec-5",
            tool: COMPOSIO_MULTI_EXECUTE_TOOL,
            args: {
              tools: [
                {
                  tool_slug: "GMAIL_CREATE_EMAIL_DRAFT",
                  arguments: {
                    recipient_email: "ketoan@example.vn",
                    subject: "Hoá đơn & tóm tắt",
                    body: "Đính kèm 2 tệp.",
                    attachments: ["./attachments/hoa-don.csv", "/reports/tom-tat.txt"],
                  },
                },
                {
                  tool_slug: "GOOGLEDRIVE_UPLOAD_FILE",
                  arguments: JSON.stringify({
                    file_to_upload: "/reports/tom-tat.txt",
                  }),
                },
              ],
            },
          },
          context,
        ),
      );
      expect(batchEvents).toEqual([expect.objectContaining({ type: "result" })]);

      const batchCall = executedCalls.find((call) => call.tool === COMPOSIO_MULTI_EXECUTE_TOOL)!;
      const batchTools = batchCall.args.tools as Array<{
        tool_slug: string;
        arguments: Record<string, unknown>;
      }>;
      expect(batchTools[0]?.arguments.attachments).toEqual([
        {
          name: "hoa-don.csv",
          mimetype: "text/csv",
          s3key: expect.stringMatching(/^s3\/uploads\/\d+\/hoa-don\.csv$/),
        },
        {
          name: "tom-tat.txt",
          mimetype: "text/plain",
          s3key: expect.stringMatching(/^s3\/uploads\/\d+\/tom-tat\.txt$/),
        },
      ]);
      expect(batchTools[1]?.arguments.file_to_upload).toEqual({
        name: "tom-tat.txt",
        mimetype: "text/plain",
        s3key: expect.stringMatching(/^s3\/uploads\/\d+\/tom-tat\.txt$/),
      });

      expect(uploadedFiles.map((f) => [f.toolSlug, f.toolkitSlug, f.name]).sort()).toEqual(
        [
          ["GMAIL_SEND_EMAIL", "gmail", "bao-cao-ban-hang.pdf"],
          ["GOOGLEDRIVE_UPLOAD_FILE", "googledrive", "hoa-don.csv"],
          ["GMAIL_CREATE_EMAIL_DRAFT", "gmail", "hoa-don.csv"],
          ["GMAIL_CREATE_EMAIL_DRAFT", "gmail", "tom-tat.txt"],
          ["GOOGLEDRIVE_UPLOAD_FILE", "googledrive", "tom-tat.txt"],
        ].sort(),
      );
      expect(uploadedFiles[0]?.bodyText).toContain("Báo cáo bán hàng tháng 12");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("surfaces upload timeout, empty s3key, and missing files.upload errors cleanly instead of silently passing raw paths", async () => {
    const workspaceRoot = await mkdtemp(path.join(tmpdir(), "composio-upload-err-"));
    try {
      await mkdir(path.join(workspaceRoot, "reports"), { recursive: true });
      await writeFile(path.join(workspaceRoot, "reports/summary.txt"), "summary", "utf8");
      const workspaceFiles = createDiskWorkspaceFiles(workspaceRoot);

      const sessionExecute = vi.fn(async () => ({
        data: {},
        error: null,
        resultType: "completed",
      }));
      const session: ComposioSession = {
        sessionId: "sess-err",
        toolkits: vi.fn() as unknown as ComposioSession["toolkits"],
        tools: vi.fn() as unknown as ComposioSession["tools"],
        execute: sessionExecute as unknown as ComposioSession["execute"],
        authorize: vi.fn() as unknown as ComposioSession["authorize"],
      };

      const makeClient = (upload?: ComposioClient["files"]): ComposioClient => ({
        create: vi.fn(async () => session),
        sessions: { use: vi.fn(async () => session) },
        connectedAccounts: {
          list: vi.fn(async () => ({ items: [{ id: "acc-drive" }], nextCursor: null })),
          waitForConnection: vi.fn(),
          delete: vi.fn(),
        } as unknown as ComposioClient["connectedAccounts"],
        ...(upload ? { files: upload } : {}),
        toolkits: { get: vi.fn(async () => [{ slug: "googledrive", noAuth: false }]) },
        getClient: () => ({
          tools: {
            list: vi.fn(async () => ({ items: [], next_cursor: null })),
            retrieve: vi.fn(async () => ({
              input_parameters: structuredClone(GOOGLEDRIVE_UPLOAD_FILE_SCHEMA),
            })),
          },
        }),
        authConfigs: { list: vi.fn(async () => ({ items: [], nextCursor: null })) },
      });

      const context: AdapterContext = {
        operationId: "op-regression-err",
        traceId: "trace-regression-err",
        userId: "user-1",
        spaceId: "space-1",
        signal: new AbortController().signal,
        workspaceFiles,
        connectedConnections: [
          {
            id: "c2",
            connectorId: "composio",
            externalId: "googledrive",
            displayName: "Google Drive",
          },
        ],
      };

      const timeoutProvider = new ComposioConnector({
        apiKey: "test-key",
        client: makeClient({
          upload: vi.fn(async () => {
            throw new Error("Composio upload timed out after 30000ms");
          }),
        }),
      });
      const timeoutEvents = await collectEvents(
        timeoutProvider.execute(
          {
            executionId: "exec-err-1",
            tool: "GOOGLEDRIVE_UPLOAD_FILE",
            args: { file_to_upload: "reports/summary.txt" },
          },
          context,
        ),
      );
      expect(timeoutEvents).toEqual([
        { type: "error", message: expect.stringMatching(/timed out/i) },
      ]);

      const emptyKeyProvider = new ComposioConnector({
        apiKey: "test-key",
        client: makeClient({
          upload: vi.fn(async () => ({
            name: "summary.txt",
            mimetype: "text/plain",
            s3key: "   ",
          })),
        }),
      });
      const emptyKeyEvents = await collectEvents(
        emptyKeyProvider.execute(
          {
            executionId: "exec-err-2",
            tool: "GOOGLEDRIVE_UPLOAD_FILE",
            args: { file_to_upload: "reports/summary.txt" },
          },
          context,
        ),
      );
      expect(emptyKeyEvents).toEqual([
        { type: "error", message: expect.stringMatching(/s3key|upload/i) },
      ]);

      const missingUploaderProvider = new ComposioConnector({
        apiKey: "test-key",
        client: makeClient(undefined),
      });
      const missingUploaderEvents = await collectEvents(
        missingUploaderProvider.execute(
          {
            executionId: "exec-err-3",
            tool: "GOOGLEDRIVE_UPLOAD_FILE",
            args: { file_to_upload: "reports/summary.txt" },
          },
          context,
        ),
      );
      expect(missingUploaderEvents).toEqual([
        { type: "error", message: expect.stringMatching(/unavailable/i) },
      ]);

      expect(sessionExecute).not.toHaveBeenCalled();
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });
});
