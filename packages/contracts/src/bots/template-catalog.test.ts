import { expect, it } from "vitest";
import { parseTemplateCatalog } from "./template-catalog.js";

it("upgrades a free v1 template without losing its skill", () => {
  const old = {
    id: "thu",
    version: 1,
    category: "Văn phòng",
    requiredPlan: "free",
    name: "Thư",
    summary: "Đọc thư",
    description: "Đọc thư",
    sample: "Một thư mới",
    instructions: "Đọc hộp thư",
    skills: [{ name: "Thu", description: "Đọc thư", body: "Chỉ đọc thư mới." }],
    routines: [],
    apps: ["gmail"],
  };
  expect(parseTemplateCatalog({ version: 1, templates: [old] })).toMatchObject({
    version: 2,
    templates: [
      { access: "free", sampleResult: old.sample, skills: [{ body: old.skills[0]!.body }] },
    ],
  });
});

const simple = {
  id: "thu",
  version: 1,
  name: "Thư",
  summary: "Xếp thư",
  description: "Xếp thư",
  category: "Công việc",
  apps: [],
  demo: false,
  access: "free",
  sampleResult: "Một thư gấp.",
  firstTasks: ["Xếp thư mới.", "Lọc thư gấp."],
  changelog: { "1": "Phát hành." },
  instructions: "Đọc thư.",
  skills: [],
  routines: [],
};
const build = (overrides: Record<string, unknown>) => ({
  version: 2,
  templates: [{ ...simple, ...overrides }],
  skillPacks: [],
  collections: [],
});
it.each([
  [{ version: 2 }, "thiếu changelog"],
  [{ instructions: "Làm theo @BiMat." }, "không tìm thấy skill"],
  [{ name: "RaKaZo" }, "thương hiệu cũ"],
])("rejects publication errors in Vietnamese", (overrides, message) => {
  expect(() => parseTemplateCatalog(build(overrides))).toThrow(message);
});
it("rejects skill bodies in premium previews", () => {
  expect(() =>
    parseTemplateCatalog(
      build({
        access: { plans: ["pro"] },
        skills: [{ name: "Thu", description: "Thư", body: "Nội dung riêng", requires: {} }],
      }),
    ),
  ).toThrow();
});
