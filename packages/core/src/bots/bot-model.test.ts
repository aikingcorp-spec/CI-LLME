import type { ModelCatalogEntry, ModelCredential } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { botModelPick, botModelState } from "./bot-model.js";

const credentials = [{ provider: "acme", label: "Acme" }] as unknown as ModelCredential[];
const catalog = [
  { provider: "acme", id: "fast", label: "Fast", thinkingLevels: ["off", "low", "high"] },
  { provider: "acme", id: "plain", label: "Plain" },
] as unknown as ModelCatalogEntry[];
const me = { defaultProvider: "acme", defaultModel: "fast" };

describe("botModelState", () => {
  it("offers the Space default's thinking levels while the bot follows it", () => {
    const state = botModelState({
      credentials,
      catalog,
      me,
      modelKey: "",
      spaceDefaultLabel: "Space default",
    });
    expect(state.selectedModelKey).toBe("");
    expect(state.defaultEntry?.label).toBe("Fast");
    expect(state.choices.map((choice) => choice.key)).toEqual(["", "acme::fast", "acme::plain"]);
    expect(state.thinkingLevels).toEqual(["low", "high"]);
    expect(state.defaultThinkingLevel).toBe("high");
  });

  it("names the level the model's own settings chose as its default", () => {
    const state = botModelState({
      credentials: [
        {
          provider: "acme",
          label: "Acme",
          modelId: "fast",
          modelSettings: { fast: { reasoning: true, thinkingLevel: "high" } },
        },
      ] as unknown as ModelCredential[],
      catalog,
      me,
      modelKey: "",
      spaceDefaultLabel: "Space default",
    });
    expect(state.defaultThinkingLevel).toBe("high");
  });

  it("follows the bot's own model", () => {
    const state = botModelState({
      credentials,
      catalog,
      me,
      modelKey: "acme::plain",
      spaceDefaultLabel: "Space default",
    });
    expect(state.selectedModelKey).toBe("acme::plain");
    expect(state.thinkingLevels).toEqual([]);
  });

  it("names the model without its catalog vendor prefix", () => {
    const state = botModelState({
      credentials,
      catalog: [
        { provider: "acme", id: "fast", label: "Vendor: Fast" },
        { provider: "acme", id: "plain", label: "Plain" },
      ] as unknown as ModelCatalogEntry[],
      me,
      modelKey: "",
      spaceDefaultLabel: "Space default",
    });
    expect(state.selectedName).toBe("Fast");
  });

  it("turns a pick into the bot update, starting the new model on its default thinking", () => {
    expect(botModelPick("acme::fast")).toEqual({
      modelProvider: "acme",
      modelId: "fast",
      modelCredentialId: null,
      thinkingLevel: null,
    });
    expect(botModelPick("acme@sub::fast")).toMatchObject({ modelCredentialId: "sub" });
    expect(botModelPick("acme::lab@@foo")).toMatchObject({
      modelId: "lab@@foo",
      modelCredentialId: null,
    });
    expect(botModelPick("")).toEqual({
      modelProvider: null,
      modelId: null,
      modelCredentialId: null,
      thinkingLevel: null,
    });
  });

  it("lists a provider's models once per connection and shows a model saved without one on the connection that runs it", () => {
    const state = botModelState({
      credentials: [
        { id: "key", provider: "acme", label: "Work", preferenceRank: 0 },
        { id: "sub", provider: "acme", label: "Home", preferenceRank: 1 },
      ] as unknown as ModelCredential[],
      catalog,
      me,
      modelKey: "acme::plain",
    });
    expect(state.choices.map((choice) => choice.key)).toEqual([
      "",
      "acme@key::fast",
      "acme@key::plain",
      "acme@sub::fast",
      "acme@sub::plain",
    ]);
    expect(new Set(state.choices.slice(1).map((choice) => choice.providerLabel)).size).toBe(2);
    expect(state.shownKey).toBe("acme@key::plain");
    expect(state.selectedModelKey).toBe("acme::plain");
    expect(state.pickedModelKey("acme@key::fast")).toBe("acme@key::fast");
  });

  it("keeps a checked named pin when it is also the Space default row", () => {
    const options = {
      credentials: [
        { id: "a", provider: "acme", label: "A" },
        { id: "b", provider: "acme", label: "B" },
      ] as unknown as ModelCredential[],
      catalog,
      me: { ...me, defaultCredentialId: "a" },
    };
    const a = "acme@a::fast";
    const b = "acme@b::fast";
    const pinned = botModelState({ ...options, modelKey: a });
    expect(pinned.shownKey).toBe(a);
    expect(pinned.pickedModelKey(a)).toBeUndefined();
    expect(pinned.pickedModelKey(b)).toBe(b);
    expect(pinned.pickedModelKey("")).toBe("");
    expect(botModelState({ ...options, modelKey: b }).pickedModelKey(a)).toBe(a);
  });

  it("keeps a checked compatible pin when only that lower-ranked connection enables the model", () => {
    const credentials = [
      {
        id: "primary",
        provider: "openai-compatible",
        label: "Primary",
        preferenceRank: 0,
        modelId: "primary-default",
        enabledModelIds: ["primary-default"],
      },
      {
        id: "secondary",
        provider: "openai-compatible",
        label: "Secondary",
        preferenceRank: 1,
        modelId: "secondary-default",
        enabledModelIds: ["secondary-default", "shared-enabled"],
      },
    ] as unknown as ModelCredential[];
    const compatibleMe = {
      defaultProvider: "openai-compatible",
      defaultModel: "shared-enabled",
    };
    const pinned = botModelState({
      credentials,
      catalog,
      me: compatibleMe,
      modelKey: "openai-compatible@secondary::shared-enabled",
    });
    expect(pinned.shownKey).toBe("openai-compatible@secondary::shared-enabled");
    expect(pinned.pickedModelKey(pinned.shownKey)).toBeUndefined();
    const removed = botModelState({
      credentials,
      catalog,
      me: compatibleMe,
      modelKey: "openai-compatible@removed::shared-enabled",
    });
    expect(removed.pickedModelKey(removed.shownKey)).toBe(removed.shownKey);
  });

  it("repairs a disconnected pin by explicitly selecting the remaining account", () => {
    const state = botModelState({
      credentials: [{ id: "remaining", provider: "acme", label: "Work" }] as ModelCredential[],
      catalog,
      me,
      modelKey: "acme::plain",
      connectionUnavailable: true,
    });
    expect(state.pickedModelKey("acme::plain")).toBe("acme@remaining::plain");
  });

  it("shows a saved model on a connection that lists it when the usual one does not", () => {
    const state = botModelState({
      credentials: [
        { id: "key", provider: "acme", label: "Work", preferenceRank: 0, modelId: "plain" },
        { id: "sub", provider: "acme", label: "Home", preferenceRank: 1 },
      ] as unknown as ModelCredential[],
      catalog: catalog.map((entry) =>
        entry.id === "plain" ? { ...entry, credentialIds: ["sub"] } : entry,
      ),
      me,
      modelKey: "acme::plain",
    });
    expect(state.choices.map((choice) => choice.key)).toEqual([
      "",
      "acme@key::fast",
      "acme@sub::fast",
      "acme@sub::plain",
    ]);
    expect(state.shownKey).toBe("acme@sub::plain");
  });

  it("marks the model with its maker's mark, through a router too", () => {
    const routed = botModelState({
      credentials: [{ provider: "router", label: "Router" }] as unknown as ModelCredential[],
      catalog: [
        { provider: "router", id: "anthropic/claude-x", label: "Anthropic: Claude X" },
        { provider: "router", id: "unknown/model", label: "Model" },
      ] as unknown as ModelCatalogEntry[],
      me: { defaultProvider: "router", defaultModel: "anthropic/claude-x" },
      modelKey: "",
      spaceDefaultLabel: "Space default",
    });
    expect(routed.selectedMark).toBeDefined();
    // The mark stands for "Claude", so the name leaves it off.
    expect(routed.selectedName).toBe("X");
    const unknown = botModelState({
      credentials: [{ provider: "router", label: "Router" }] as unknown as ModelCredential[],
      catalog: [
        { provider: "router", id: "unknown/model", label: "Model" },
      ] as unknown as ModelCatalogEntry[],
      me,
      modelKey: "router::unknown/model",
      spaceDefaultLabel: "Space default",
    });
    expect(unknown.selectedMark).toBeUndefined();
  });

  it("knows nothing is connected even while a disconnected model is still saved", () => {
    const state = botModelState({
      credentials: [],
      catalog,
      me,
      modelKey: "gone::old-model",
      spaceDefaultLabel: "Space default",
    });
    expect(state.choices.length).toBe(2);
    expect(state.nothingConnected).toBe(true);
  });
});
