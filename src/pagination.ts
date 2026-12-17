/** A page as returned by a list endpoint: an object holding the items, or a plain array. */
export type Page = Record<string, unknown> | unknown[];

function itemsOf<T>(page: Page, itemsKey: string): T[] {
  if (Array.isArray(page)) return page as T[];
  const items = page[itemsKey];
  return Array.isArray(items) ? (items as T[]) : [];
}

/**
 * Auto-paginate an offset-based endpoint, yielding items one at a time.
 *
 * Stops when the page is empty, when `total` (if the response has it) is reached,
 * or, without `total`, when a page is shorter than the page size.
 *
 * @param fn - Function that fetches a single page given options with limit/offset.
 * @param options - Initial options (limit/offset are managed internally).
 * @param itemsKey - Key in the response that holds the items array (default "items").
 *   Ignored when the endpoint returns a plain array.
 */
export async function* paginateOffset<T>(
  fn: (options: { limit?: number; offset?: number }) => Promise<Page>,
  options?: { limit?: number; offset?: number },
  itemsKey = "items",
): AsyncGenerator<T> {
  const pageSize = options?.limit ?? 100;
  let offset = options?.offset ?? 0;

  while (true) {
    const page = await fn({ ...options, limit: pageSize, offset });
    const items = itemsOf<T>(page, itemsKey);
    for (const item of items) {
      yield item;
    }
    if (items.length === 0) break;
    offset += items.length;

    const total = Array.isArray(page) ? undefined : page.total;
    if (typeof total === "number") {
      // The server may cap the page size below `limit`: trust `total`.
      if (offset >= total) break;
    } else if (items.length !== pageSize) {
      // Shorter page: the end. Longer page: the server ignores limit/offset.
      break;
    }
  }
}

/**
 * Auto-paginate a cursor-based endpoint, yielding items one at a time.
 *
 * Stops when the response has no next cursor, when `has_more` is false, or
 * when the server returns the same cursor twice.
 *
 * @param fn - Function that fetches a single page given options with limit/cursor.
 * @param options - Initial options (cursor is managed internally).
 * @param itemsKey - Key in the response that holds the items array (default "items").
 * @param cursorKey - Key in the response that holds the next cursor (default "cursor").
 */
export async function* paginateCursor<T>(
  fn: (options: { limit?: number; cursor?: string }) => Promise<Page>,
  options?: { limit?: number; cursor?: string },
  itemsKey = "items",
  cursorKey = "cursor",
): AsyncGenerator<T> {
  let cursor: string | undefined = options?.cursor;
  const seen = new Set<string>();

  while (true) {
    const page = await fn({ ...options, ...(cursor ? { cursor } : {}) });
    const items = itemsOf<T>(page, itemsKey);
    for (const item of items) {
      yield item;
    }
    if (Array.isArray(page)) break;
    const nextCursor = page[cursorKey];
    if (typeof nextCursor !== "string" || nextCursor === "") break;
    if (page.has_more === false) break;
    if (seen.has(nextCursor)) break;
    seen.add(nextCursor);
    cursor = nextCursor;
  }
}
