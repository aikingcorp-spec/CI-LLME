/** Per-user SpaceChange stream scope for bot share link count and status changes. */
export function botSharesChangesScope(userId: string): string {
  return `botShares:${userId}`;
}
