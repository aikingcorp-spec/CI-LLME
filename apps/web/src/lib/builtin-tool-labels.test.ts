import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatter } from "@lingui/format-po";
import { BUILTIN_TOOL_NAMES } from "@rakazo/contracts";
import { humanizeToolName } from "@rakazo/core";
import { expect, it } from "vitest";
import { builtinToolLabel } from "./builtin-tool-labels";

it("labels every built-in tool without exposing its id", () => {
  for (const name of BUILTIN_TOOL_NAMES) expect(builtinToolLabel(name)).not.toContain("_");
  expect(builtinToolLabel("computer_observe")).toBe("Computer observe");
});

it("humanizes an unknown tool id", () => {
  expect(builtinToolLabel("future_tool")).toBe("Future tool");
  expect(builtinToolLabel("GMAIL_SEND_EMAIL")).toBe("Gmail send email");
});

it("translates every built-in tool in vi/messages.po so no English tool ids reach the approval picker", async () => {
  const filename = fileURLToPath(
    new URL("../../../../packages/i18n/locales/vi/messages.po", import.meta.url),
  );
  const catalog = await formatter().parse(readFileSync(filename, "utf8"), {
    locale: "vi",
    sourceLocale: "en",
    filename,
  });
  const byMessage = new Map(
    Object.entries(catalog).map(([id, entry]) => [entry.message || id, entry.translation || ""]),
  );

  const missing: string[] = [];
  for (const name of BUILTIN_TOOL_NAMES) {
    const enLabel = builtinToolLabel(name);
    const viLabel = byMessage.get(enLabel);
    if (!viLabel || viLabel === enLabel || viLabel === humanizeToolName(name)) {
      missing.push(`${name} (${enLabel}) -> ${viLabel ?? "MISSING"}`);
    }
  }
  expect(missing).toEqual([]);
  expect(byMessage.get(builtinToolLabel("add_mcp_server"))).toBe("Thêm kết nối");
  expect(byMessage.get(builtinToolLabel("archive_bot"))).toBe("Lưu trữ bot");
  expect(byMessage.get(builtinToolLabel("ask_user"))).toBe("Hỏi bạn");
  expect(byMessage.get(builtinToolLabel("attach_file"))).toBe("Đính kèm tệp");
  expect(byMessage.get(builtinToolLabel("board_tickets"))).toBe("Phiếu trên bảng");
  expect(byMessage.get(builtinToolLabel("browser_act"))).toBe("Thao tác trình duyệt");
  expect(byMessage.get(builtinToolLabel("complete_reminder"))).toBe("Hoàn tất lời nhắc");
});
