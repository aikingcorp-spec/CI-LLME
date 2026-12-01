import { expect, it, vi } from "vitest";
import { loadRemoteEntry } from "./load-remote-entry";

it("opens an ordinary deployment without requesting remote identity metadata", async () => {
  const request = vi.fn(async () =>
    Response.json({
      passwordAuth: true,
      sso: null,
      passwordReset: false,
      resetUrl: null,
      remoteEntry: false,
    }),
  );
  vi.stubGlobal("fetch", request);
  expect(await loadRemoteEntry()).toBeNull();
  expect(request.mock.calls).toHaveLength(1);
  expect(request).toHaveBeenCalledWith("/api/auth/capabilities", expect.anything());
});
