import { parseTemplateCatalog } from "@rakazo/contracts";
import { commerceDemoEnabled } from "@rakazo/contracts/commerce-config.server";
import { catalogBotAvatar, paintVnbotAvatarSvg } from "@rakazo/core";
import catalog from "@rakazo/core/bot-template-catalog.json" with { type: "json" };

export function getStaticPaths() {
  return parseTemplateCatalog(catalog, commerceDemoEnabled()).templates.map(({ id }) => ({
    params: { id },
  }));
}

export function GET({ params: { id } }: { params: { id: string } }) {
  const { shape, body } = catalogBotAvatar(id);
  return new Response(paintVnbotAvatarSvg(shape, body), {
    headers: { "Content-Type": "image/svg+xml" },
  });
}
