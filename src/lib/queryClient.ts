import { QueryClient, defaultShouldDehydrateQuery, type Query } from '@tanstack/react-query'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { localDb } from './localDb'

/**
 * One cache for the whole app, saved to the device (src/lib/localDb.ts).
 *
 * How a screen behaves with it:
 * - Opening any screen shows what was loaded last time straight away — even
 *   after the app was closed — and refreshes in the background.
 * - Data younger than `staleTime` is used as-is with no request at all, so
 *   moving between tabs and back does not refetch.
 * - Lists that need to be live (inbox, open chat) poll on their own timers.
 */
const DAY = 24 * 60 * 60_000
export const CACHE_MAX_AGE = 7 * DAY

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 60_000,
      // Must be at least the persisted max age, or a restored query is
      // dropped from memory before anyone gets to see it.
      gcTime: CACHE_MAX_AGE,
    },
  },
})

/** Answers worked out on demand (AI suggestions) are not worth keeping. */
const NOT_SAVED = new Set(['suggest-lost-reason', 'book-init', 'flow-contract', 'plan-preview', 'customers-search'])

export function shouldSaveQuery(query: Query) {
  return defaultShouldDehydrateQuery(query) && !NOT_SAVED.has(String(query.queryKey[0]))
}

export const persister = createAsyncStoragePersister({
  storage: localDb,
  key: 'pb-query-cache-v1',
  // The inbox and an open chat poll every few seconds; writing the whole
  // cache on each of those would be wasted work.
  throttleTime: 3_000,
})

/** Signing out: nothing of this person's stays on the device. */
export async function clearLocalCache() {
  queryClient.clear()
  await persister.removeClient()
}

/** A record already loaded in any page of a saved list (an infinite query
 *  whose pages are `{ data: T[] }`) — used to open a detail screen on the
 *  list row while the full record loads. */
export function findInPages<T extends { _id: string }>(client: QueryClient, listKey: unknown[], id: string): T | undefined {
  for (const [, data] of client.getQueriesData<{ pages: { data: T[] }[] }>({ queryKey: listKey })) {
    for (const page of data?.pages ?? []) {
      const hit = page.data?.find((row) => row._id === id)
      if (hit) return hit
    }
  }
  return undefined
}
