// @vitest-environment jsdom

import { deferred } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import type { NavigateFunction } from "react-router-dom";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let account = deferred<unknown>();

vi.mock("../../lib/query/rpc", () => ({
  selectedSpaceId: () => null,
  rpc: {
    onboarding: { firstBot: vi.fn() },
    preferences: { update: vi.fn(async () => ({})) },
    me: vi.fn(() => {
      account = deferred();
      return account.promise;
    }),
    models: {
      list: vi.fn(async () => [
        {
          provider: "openai-compatible",
          providerName: "OpenAI-compatible",
          id: "",
          label: "Custom",
          billing: "API key",
        },
      ]),
      probeOpenAiCompatible: vi.fn(async () => ({
        models: Array.from({ length: 11 }, (_, index) => `found-${index}`),
      })),
    },
  },
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values);
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children?: ReactNode }) => children,
    Plural: ({ one, other, value }: { one: string; other: string; value: number }) =>
      value === 1 ? one : other,
  };
});

import * as localeModule from "../../lib/locale/i18n";
import { rpc } from "../../lib/query/rpc";
import { OnboardingPage } from "./Onboarding";

const roots = new Set<Root>();

function mountRoot(host = document.body.appendChild(document.createElement("div"))) {
  const root = createRoot(host);
  roots.add(root);
  return root;
}

async function cleanup() {
  await act(async () => {
    for (const root of roots) root.unmount();
    roots.clear();
    // Session stores defer their cleanup after the last subscriber leaves. Run it
    // while jsdom still owns window, before restoring real timers and globals.
    await vi.runOnlyPendingTimersAsync();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(null)),
  );
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});
afterEach(async () => {
  try {
    await cleanup();
  } finally {
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("marks onboarding as usable for the desktop only once a step shows", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = mountRoot(host);
  // The shell sends a new account to /onboarding, which loads before it picks a step.
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  const marked = () => host.querySelector('[data-rakazo-surface="onboarding"]');
  expect(marked()).toBeNull();

  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  expect(host.querySelector("h1")?.textContent).toBe("Connect a model");
  expect(marked()).not.toBeNull();
});

it("recovers a failed discovery and searches a long custom endpoint list during onboarding", async () => {
  const probe = vi.mocked(rpc.models.probeOpenAiCompatible);
  probe.mockClear();
  probe.mockRejectedValueOnce(new Error("Temporary discovery failure"));
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  await act(async () => document.querySelector<HTMLElement>('[aria-label="Provider"]')!.click());
  await act(async () =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent === "OpenAI-compatible")!
      .click(),
  );
  const change = async (label: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await change("OpenAI-compatible server URL", "https://models.example.test/v1");
  await act(async () =>
    vi.waitFor(() => expect(rpc.models.probeOpenAiCompatible).toHaveBeenCalled()),
  );
  expect(document.body.textContent).toContain("Temporary discovery failure");
  await act(async () =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Try again")!
      .click(),
  );
  expect(probe).toHaveBeenCalledTimes(2);
  expect(probe).toHaveBeenLastCalledWith(
    expect.objectContaining({
      baseUrl: "https://models.example.test/v1",
      apiProtocol: "chat-completions",
    }),
  );
  await act(async () =>
    document.querySelector<HTMLElement>('[aria-label="Models from server"]')!.click(),
  );
  await change("Search models", "found-10");
  expect([...document.querySelectorAll("[cmdk-item]")].map((row) => row.textContent)).toEqual([
    "found-10",
    "Other model…",
  ]);
  await act(async () => document.querySelector<HTMLElement>("[cmdk-item]")!.click());
  expect(document.querySelector('[aria-label="Models from server"]')?.textContent).toBe("found-10");
});

it.each([
  [
    "arrives",
    () => account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  ],
  ["fails", () => account.reject(new Error("offline"))],
])("stays on the next page when the account read %s after leaving", async (_outcome, settle) => {
  const router = {} as { navigate: NavigateFunction; pathname: string };
  function Router() {
    router.navigate = useNavigate();
    router.pathname = useLocation().pathname;
    return null;
  }
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Router />
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/sign-in" element={null} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () => router.navigate("/sign-in"));
  expect(router.pathname).toBe("/sign-in");

  await act(async () => settle());
  expect(router.pathname).toBe("/sign-in");
});

it.each([
  ["opens the first bot the server made", "chief-1", "/app/chief-1", "/onboarding"],
  ["opens the Space as it is when the server made none", null, "/app", "/onboarding"],
  [
    "returns to the linked template after onboarding",
    "chief-1",
    "/app?templates=demo-anh-bia",
    "/onboarding?next=%2Fapp%3Ftemplates%3Ddemo-anh-bia",
  ],
])("%s", async (_name, botId, path, entry) => {
  vi.mocked(rpc.onboarding.firstBot).mockResolvedValue({ botId });
  const host = document.body.appendChild(document.createElement("div"));
  const root = mountRoot(host);
  let pathname = "";
  function Location() {
    const location = useLocation();
    pathname = location.pathname + location.search;
    return null;
  }
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[entry!]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/app/*" element={null} />
        </Routes>
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: false, needsSignupSurvey: false, billingEnabled: false }),
  );
  await vi.waitFor(() => expect(pathname).toBe(path));
  expect(rpc.onboarding.firstBot).toHaveBeenCalledOnce();
});

it("cleans up the account session before the browser globals are torn down", async () => {
  const removeListener = vi.spyOn(window, "removeEventListener");
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  expect(document.querySelector('[aria-label="Account"]')).not.toBeNull();

  await cleanup();

  // Model environment teardown without relying on a race with the real clock.
  const browserWindow = window;
  vi.stubGlobal("window", undefined);
  Reflect.deleteProperty(globalThis, "window");
  try {
    await vi.runOnlyPendingTimersAsync();
  } finally {
    vi.stubGlobal("window", browserWindow);
  }
  expect(removeListener).toHaveBeenCalledWith("storage", expect.any(Function));
});

it("saves the active UI locale before creating the first bot", async () => {
  vi.spyOn(localeModule, "getActiveUiLocale").mockReturnValue("en");
  const order: string[] = [];
  vi.mocked(rpc.preferences.update).mockImplementationOnce(async (input) => {
    order.push(`preferences:${input.locale}`);
    return {} as never;
  });
  vi.mocked(rpc.onboarding.firstBot).mockImplementationOnce(async () => {
    order.push("firstBot");
    return { botId: "chief-1" };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = mountRoot(host);
  let pathname = "";
  function Location() {
    pathname = useLocation().pathname;
    return null;
  }
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/app/*" element={null} />
        </Routes>
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: false, needsSignupSurvey: false, billingEnabled: false }),
  );
  await vi.waitFor(() => expect(pathname).toBe("/app/chief-1"));
  expect(order).toEqual(["preferences:en", "firstBot"]);
});

it("shows the 0.5.1 error text and skips firstBot when saving the locale fails", async () => {
  vi.spyOn(localeModule, "getActiveUiLocale").mockReturnValue("en");
  vi.mocked(rpc.preferences.update).mockRejectedValueOnce(new Error(""));
  vi.mocked(rpc.onboarding.firstBot).mockClear();
  const host = document.body.appendChild(document.createElement("div"));
  const root = mountRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: false, needsSignupSurvey: false, billingEnabled: false }),
  );
  await vi.waitFor(() => expect(host.textContent).toContain("Could not save that choice"));
  expect(rpc.onboarding.firstBot).not.toHaveBeenCalled();
});

it("retries model catalog loading without reading the account again", async () => {
  const models = vi.mocked(rpc.models.list);
  models.mockRejectedValueOnce(new Error("Offline"));
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding/model"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  const meReads = vi.mocked(rpc.me).mock.calls.length;
  expect(document.querySelector('[role="alert"]')?.textContent).toBe("Could not load models");
  const retry = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Try again",
  )!;
  await act(async () => retry.click());
  expect(vi.mocked(rpc.me).mock.calls).toHaveLength(meReads);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  await act(async () => document.querySelector<HTMLElement>('[aria-label="Provider"]')!.click());
  expect(
    [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent),
  ).toContain("OpenAI-compatible");
});
