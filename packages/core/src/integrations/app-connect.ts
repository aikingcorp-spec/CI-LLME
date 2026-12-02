import type { ConnectionCatalogItem, MessageBlock } from "@rakazo/contracts";
import { connectionLabelFrom } from "./connection-catalog.js";
import { featuredConnectorProvidersMatch } from "./featured-connectors.js";

export type AppConnectBlock = Extract<MessageBlock, { kind: "app_connect" }>;

/** The line a connect card saves under the app's name, in English; clients translate it. */
export const APP_CONNECT_DESCRIPTIONS = {
  slack: "Search, read, and send messages.",
  gmail: "Search, read, draft, and send email.",
  googlecalendar: "Search events and schedule meetings.",
  notion: "Search and edit pages and databases.",
  googledocs: "Draft and edit documents.",
  hackernews: "Search stories and discussions.",
} as const satisfies Record<string, string>;

export function matchAppCatalog(catalog: ConnectionCatalogItem[], app: string) {
  const query = app.trim().toLowerCase();
  return (
    catalog.find(
      (entry) => entry.slug.toLowerCase() === query || entry.name.toLowerCase() === query,
    ) ?? catalog.find((entry) => featuredConnectorProvidersMatch(entry.slug, query))
  );
}

/** Like `matchAppCatalog`, but an entry some provider reports connected wins. */
export function matchConnectedAppCatalog(catalog: ConnectionCatalogItem[], app: string) {
  return (
    matchAppCatalog(
      catalog.filter((entry) => entry.connected),
      app,
    ) ?? matchAppCatalog(catalog, app)
  );
}

export function appConnectCard(entry: ConnectionCatalogItem): AppConnectBlock {
  const description =
    Object.entries(APP_CONNECT_DESCRIPTIONS).find(
      ([slug]) =>
        entry.slug.toLowerCase() === slug || featuredConnectorProvidersMatch(entry.slug, slug),
    )?.[1] ?? "";
  return {
    kind: "app_connect",
    connectorId: entry.connectorId,
    provider: entry.slug,
    name: entry.name,
    description,
    logo: entry.logo ?? null,
    status: entry.connected ? "connected" : "pending",
  };
}

/** `defaultConnectorId` is the connector a card that names none belongs to. */
export function matchesAppConnection(
  block: MessageBlock,
  connectorId: string,
  provider: string,
  defaultConnectorId: string,
): block is AppConnectBlock {
  return (
    block.kind === "app_connect" &&
    (block.connectorId ?? defaultConnectorId) === connectorId &&
    (block.provider.toLowerCase() === provider.toLowerCase() ||
      featuredConnectorProvidersMatch(block.provider, provider))
  );
}

/** The block as connecting the app leaves it: the same block unless it is that app's open card. */
export function connectedAppBlock(
  block: MessageBlock,
  connectorId: string,
  provider: string,
  defaultConnectorId: string,
): MessageBlock {
  return matchesAppConnection(block, connectorId, provider, defaultConnectorId) &&
    block.status !== "connected"
    ? { ...block, status: "connected" }
    : block;
}

/** Shared completion input for inline cards on every client. */
export function appConnectedInput(
  botId: string,
  threadId: string,
  block: AppConnectBlock,
  messageId?: string,
) {
  return {
    botId,
    threadId,
    ...(messageId ? { messageId } : {}),
    connectorId: block.connectorId,
    provider: block.provider,
  };
}

/** What an app card sends as the new connection's name: its catalog name, kept to a valid label. */
export function appConnectLabel(block: AppConnectBlock) {
  return connectionLabelFrom(block.name, block.provider);
}

export function catalogRequirementAction(
  block: Extract<MessageBlock, { kind: "catalog_requirement" }>,
) {
  switch (block.target) {
    case "plugin":
      return {
        message: "Việc này cần plugin " + block.name + ".",
        action: "Cài plugin " + block.name,
      };
    case "model":
      return {
        message:
          "Model đang dùng chưa hỗ trợ " +
          (block.name === "image-generation" ? "tạo ảnh" : block.name) +
          ".",
        action: "Chọn model khác",
      };
    case "computer":
      return { message: "Việc này cần dùng Máy của bạn.", action: "Chọn máy" };
    case "app":
      return { message: "Việc này cần " + block.name + ".", action: "Kết nối " + block.name };
  }
}
