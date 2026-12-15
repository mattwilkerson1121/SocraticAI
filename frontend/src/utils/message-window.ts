/**
 * Offset of the newest `limit` rows in an oldest-first list of `total` rows.
 * The messages API pages from the start of the transcript, so opening a chat
 * must request this offset or everything after the first page stays hidden.
 */
export function latestPageOffset(total: number, limit: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(limit) || limit <= 0 || total <= limit) {
    return 0;
  }
  return total - limit;
}
