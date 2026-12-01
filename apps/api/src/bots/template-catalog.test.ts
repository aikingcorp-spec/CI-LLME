import { BOT_TEMPLATES } from "@rakazo/core";
import { getLogger } from "@rakazo/logging";
import { expect, it, vi } from "vitest";
import { createTemplateCatalog } from "./template-catalog.js";

const entry = {
  ...BOT_TEMPLATES[0],
  id: "lich-hop",
  name: "Lịch họp",
  requiredPlan: "pro",
  category: "Công việc",
};
it("reads and caches one versioned catalog", async () => {
  const fetcher = vi.fn(async () => Response.json({ version: 1, templates: [entry] }));
  const read = createTemplateCatalog(fetcher);
  expect(await read()).toEqual([entry]);
  await read();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each([
  ["bad JSON", () => new Response("{")],
  [
    "oversized",
    () => new Response(JSON.stringify({ version: 1, templates: [entry] }) + " ".repeat(1_048_577)),
  ],
  [
    "invalid plan",
    () => Response.json({ version: 1, templates: [{ ...entry, requiredPlan: "trial" }] }),
  ],
  ["duplicate id", () => Response.json({ version: 1, templates: [entry, entry] })],
  [
    "timeout",
    () => {
      return new Response(new ReadableStream());
    },
  ],
])("C01 uses Vietnamese free templates on %s", async (_, response) => {
  const items = await createTemplateCatalog(async () => response())();
  expect(items.map((item) => item.requiredPlan)).toEqual(["free", "free", "free", "free"]);
  expect(items[0]?.name).toBe("Bản tin buổi sáng");
});

it("reports a failed catalog fetch while serving bundled templates", async () => {
  const warn = vi.spyOn(getLogger(), "warn");
  const error = new Error("offline");
  const read = createTemplateCatalog(async () => {
    throw error;
  });
  expect((await read()).length).toBeGreaterThan(0);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("catalog"), { error });
});
