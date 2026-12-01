const denied = "authorization-denied";

export function watchAppDenial(onDenied: () => void) {
  if (typeof BroadcastChannel === "undefined" || !globalThis.crypto?.randomUUID)
    return { attempt: undefined, close: () => {} };
  const attempt = crypto.randomUUID();
  const channel = new BroadcastChannel(`vnbot-app-auth-${attempt}`);
  channel.onmessage = (event) => {
    if (event.data === denied) onDenied();
  };
  return { attempt, close: () => channel.close() };
}

export function reportAppDenial(attempt: string) {
  const channel = new BroadcastChannel(`vnbot-app-auth-${attempt}`);
  channel.postMessage(denied);
  channel.close();
}
