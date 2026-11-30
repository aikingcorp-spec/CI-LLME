import { expect, it } from "vitest";
import { planText } from "./plan-text";

it("keeps Vietnamese compounds together without joining surrounding words", () => {
  expect(planText("Quy trình công ty, mỗi ngày.")).toBe(
    "Quy\u00a0trình công\u00a0ty, mỗi\u00a0ngày.",
  );
});
