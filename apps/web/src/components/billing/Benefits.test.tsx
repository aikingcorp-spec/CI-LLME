// @vitest-environment jsdom

import type { BenefitItem, CommerceBenefits } from "@rakazo/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BenefitsList, PlanGifts } from "./Benefits";

const community: BenefitItem = {
  id: "community",
  title: "Cộng đồng AIKING",
  description: "Hơn 1.000 thành viên",
  action: "Tham gia nhóm",
  link: "https://example.com",
  demo: false,
  group: "ecosystem",
  plans: ["free"],
  conditions: "",
  enabled: true,
};
const free: CommerceBenefits = {
  plan: "free",
  usagePercent: null,
  renewal: null,
  resetAt: null,
  teamPreview: [],
  offers: [],
  items: [community],
};
function render(element: Parameters<typeof renderToStaticMarkup>[0]) {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(element);
  return root;
}

it("gives Free members the ecosystem and one upgrade invitation", () => {
  const page = render(<BenefitsList benefits={free} />);
  expect(page.textContent).toContain("Hệ sinh thái AIKING");
  expect([...page.querySelectorAll("a")].map((a) => a.textContent)).toEqual([
    "Tham gia nhóm",
    "Khám phá gói Starter và gói Team →",
  ]);
  expect(page.textContent).not.toContain("Mở khi lên gói Team");
});
it("marks example offers and shows their conditions and referral label", () => {
  const page = render(
    <BenefitsList
      benefits={{
        ...free,
        plan: "team",
        items: [
          {
            ...community,
            title: "Voucher",
            group: "partner",
            demo: true,
            conditions: "Một lần",
            disclosure: "Liên kết giới thiệu",
            link: "https://www.hostinger.com/vn?REFERRALCODE=SLJAIKINGASO",
          },
        ],
      }}
    />,
  );
  expect(page.textContent).toContain("Mẫu");
  expect(page.textContent).toContain("Điều kiện: Một lần");
  expect(page.querySelector("a[rel~=sponsored]")?.getAttribute("href")).toBe(
    "https://www.hostinger.com/vn?REFERRALCODE=SLJAIKINGASO",
  );
  expect(page.textContent).toContain("Liên kết giới thiệu");
});
it("shows a gift box only on a card with an enabled gift", () => {
  const offers: CommerceBenefits["offers"] = [
    { title: "Quà mẫu", demo: true, conditions: "", plans: ["team"], group: "gift" },
  ];
  expect(render(<PlanGifts plan="starter" offers={offers} />).textContent).toBe("");
  expect(render(<PlanGifts plan="team" offers={offers} />).textContent).toContain(
    "Quà khi tham giaQuà mẫu Mẫu",
  );
});
