import type { ModelCatalogEntry, ModelCredential } from "@rakazo/contracts";
import { modelMark } from "../models/model-marks.js";
import type { ConnectedModelChoice } from "../models/model-providers.js";
import {
  chatModelChoices,
  connectedModelChoices,
  connectionForModelChoice,
  credentialForModel,
  modelOptionKey,
  parseModelOptionKey,
  resolveSelectableModelId,
} from "../models/model-providers.js";
import { modelDefaultThinkingLevel, modelThinkingLevels } from "../models/model-settings-form.js";

/** The picker key of a bot's own model, with the connection it was pinned to; "" when it has none. */
export function botModelKey(bot: {
  modelProvider?: string | null;
  modelId?: string | null;
  modelCredentialId?: string | null;
}) {
  return bot.modelProvider && bot.modelId
    ? modelOptionKey(bot.modelProvider, bot.modelId, bot.modelCredentialId)
    : "";
}

type SpaceDefault = {
  defaultProvider: string | null;
  defaultModel: string | null;
  defaultCredentialId?: string | null;
};

/**
 * A bot's model as its pickers show it: the models it can switch to (the Space default first),
 * its own model as the catalog names it today (`modelKey` is "" for the Space default), the
 * short name a compact picker shows, and the thinking levels the model in effect offers.
 */
export function botModelState({
  credentials,
  catalog,
  me,
  modelKey,
  connectionUnavailable = false,
  spaceDefaultLabel = "",
}: {
  credentials: readonly ModelCredential[];
  catalog: readonly ModelCatalogEntry[];
  me: SpaceDefault | null;
  modelKey: string;
  connectionUnavailable?: boolean;
  spaceDefaultLabel?: string;
}) {
  const stored = modelKey ? parseModelOptionKey(modelKey) : null;
  const selectedModel = stored
    ? {
        provider: stored.provider,
        credentialId: stored.credentialId,
        modelId: resolveSelectableModelId(catalog, stored.provider, stored.modelId),
      }
    : null;
  const selectedModelKey = selectedModel
    ? modelOptionKey(selectedModel.provider, selectedModel.modelId, selectedModel.credentialId)
    : "";
  const defaultEntry = me?.defaultModel
    ? catalogEntry(catalog, me.defaultProvider, me.defaultModel)
    : undefined;
  const connected = connectedModelChoices(credentials, catalog, { byConnection: true });
  const shownKey = selectedModel
    ? connectionRowKey(
        connected,
        credentials,
        selectedModel.provider,
        selectedModel.modelId,
        selectedModel.credentialId,
      )
    : "";
  const choices = chatModelChoices(connected, shownKey, spaceDefaultLabel, defaultEntry?.images);

  // The model in effect as its own row lists it: the bot's, or the Space default's when it follows it.
  const shown = selectedModelKey
    ? choices.find((choice) => choice.key === shownKey)
    : choices.find(
        (choice) =>
          choice.key !== "" &&
          choice.provider === me?.defaultProvider &&
          choice.modelId === me?.defaultModel,
      );
  // Its maker's mark, and its own name without its connection or the product word the mark stands for.
  const selectedMark = modelMark(
    shown ?? {
      provider: me?.defaultProvider,
      modelId: me?.defaultModel,
      modelLabel: defaultEntry?.label,
    },
  );
  const fullName =
    shortModelName(shown?.modelLabel ?? shown?.label) ??
    (selectedModelKey ? undefined : (shortModelName(defaultEntry?.label) ?? me?.defaultModel)) ??
    undefined;
  const family = selectedMark?.family ? `${selectedMark.family} ` : undefined;
  const selectedName =
    family && fullName?.startsWith(family) && fullName.length > family.length
      ? fullName.slice(family.length)
      : fullName;

  const provider = selectedModel?.provider ?? me?.defaultProvider ?? null;
  const modelId = selectedModel?.modelId ?? me?.defaultModel ?? null;
  const entry =
    provider && modelId
      ? catalog.find(
          (item) =>
            item.provider === provider &&
            resolveSelectableModelId(catalog, item.provider, item.id) === modelId,
        )
      : undefined;
  const credential = selectedModel
    ? connectionForModelChoice(credentials, selectedModel)
    : (credentials.find((row) => row.id && row.id === me?.defaultCredentialId) ??
      credentialForModel(credentials, provider, modelId));
  const thinkingLevels = modelThinkingLevels(credential, entry, modelId).filter(
    (level) => level !== "off",
  );
  const defaultThinkingLevel = modelDefaultThinkingLevel(credential, modelId, thinkingLevels);

  return {
    selectedModel,
    selectedModelKey,
    shownKey,
    pickedModelKey: (key: string) => {
      const row = connected.find((choice) => choice.key === key);
      if (connectionUnavailable && row) {
        const connection = connectionForModelChoice(credentials, row);
        if (connection) return modelOptionKey(row.provider, row.modelId, connection.id);
      }
      if (key === selectedModelKey) return;
      if (
        key === shownKey &&
        selectedModel?.credentialId &&
        row &&
        connectionForModelChoice(credentials, row)?.id === selectedModel.credentialId
      )
        return;
      return key;
    },
    defaultEntry,
    choices,
    /** No connected provider offers a model, so a picker should offer to connect one. */
    nothingConnected: connected.length === 0,
    selectedName,
    selectedMark,
    thinkingLevels,
    defaultThinkingLevel,
  };
}

/**
 * The row a saved model shows as. Where a provider lists a row per connection, a model saved
 * without one, or on a connection this member does not have, shows on the connection that
 * would run it.
 */
function connectionRowKey(
  connected: readonly ConnectedModelChoice[],
  credentials: readonly ModelCredential[],
  provider: string,
  modelId: string,
  credentialId?: string,
) {
  const pinned = modelOptionKey(provider, modelId, credentialId);
  if (connected.some((choice) => choice.key === pinned)) return pinned;
  const plain = modelOptionKey(provider, modelId);
  if (connected.some((choice) => choice.key === plain)) return plain;
  const serving = connectionForModelChoice(credentials, { provider, modelId });
  const served = modelOptionKey(provider, modelId, serving?.id);
  if (connected.some((choice) => choice.key === served)) return served;
  // The connection that would run it does not list it, so show it on one that does.
  return (
    connected.find((choice) => choice.provider === provider && choice.modelId === modelId)?.key ??
    plain
  );
}

function catalogEntry(
  catalog: readonly ModelCatalogEntry[],
  provider: string | null | undefined,
  modelId: string,
) {
  if (!provider) return undefined;
  return catalog.find((entry) => entry.provider === provider && entry.id === modelId);
}

/** A catalog label without its "Vendor: " prefix, as the model lists title their rows. */
function shortModelName(label: string | undefined) {
  return label?.match(/^[^:]+: (.+)$/)?.[1] ?? label;
}

/**
 * The bot update for picking a model from a chat picker (`key` "" is the Space default): a new
 * model starts on its own default thinking level, as it does from the bot's settings.
 */
export function botModelPick(key: string) {
  const model = key ? parseModelOptionKey(key) : null;
  return {
    modelProvider: model?.provider ?? null,
    modelId: model?.modelId ?? null,
    modelCredentialId: model?.credentialId ?? null,
    thinkingLevel: null,
  };
}
