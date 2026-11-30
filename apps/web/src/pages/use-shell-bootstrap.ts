import { useState } from "react";
import { useParams } from "react-router-dom";
import { authClient } from "../lib/auth/auth";
import { peekBootstrapSeed } from "../lib/bootstrap";
import { lastChatKey, lastChatOf, queryClient, spaceSeedKey } from "../lib/query/query";
import { createSpaceRpc, selectedSpaceId } from "../lib/query/rpc";
export function useShellBootstrap() {
  const { botId, groupId } = useParams();
  const [shellSpaceId] = useState(selectedSpaceId);
  const [rpc] = useState(() => createSpaceRpc(shellSpaceId));
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  // A revisited space, or the shell reopened from another page, starts from what it showed
  // last time while its fresh bootstrap loads.
  const [{ seed, startChat }] = useState(() => {
    const primed = peekBootstrapSeed(botId);
    if (primed) return { seed: primed, startChat: undefined };
    const cached = queryClient.getQueryData(spaceSeedKey(userId ?? null, shellSpaceId));
    const lastChat = queryClient.getQueryData(lastChatKey(userId ?? null, shellSpaceId));
    return { seed: cached, startChat: botId || groupId ? undefined : lastChatOf(cached, lastChat) };
  });
  return { botId, groupId, shellSpaceId, rpc, session, userId, seed, startChat };
}
