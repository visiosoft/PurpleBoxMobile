import { Platform } from 'react-native'
import { File, Paths } from 'expo-file-system'

/**
 * The app's on-device store for everything it has already loaded — leads,
 * tenants, chats, messages — so a screen opens on what it showed last time
 * and only goes to the network for what changed.
 *
 * - Web: IndexedDB. localStorage caps out around 5 MB and is synchronous,
 *   which a busy inbox outgrows quickly.
 * - Phone: one file per key in the app's document folder. AsyncStorage on
 *   Android is SQLite with a ~2 MB per-row read limit, and the saved cache is
 *   one large value, so a file is the safer home for it.
 *
 * The interface is the getItem/setItem/removeItem shape the React Query
 * persister expects.
 */
export type KeyValueStore = {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}

const DB_NAME = 'purplebox-local'
const STORE = 'kv'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function webStore(): KeyValueStore {
  let dbPromise: Promise<IDBDatabase> | null = null
  const db = () => (dbPromise ??= openDb())
  const run = <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
    db().then((d) => new Promise<T>((resolve, reject) => {
      const req = fn(d.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    }))
  return {
    getItem: async (key) => (await run<string | undefined>('readonly', (s) => s.get(key))) ?? null,
    setItem: async (key, value) => { await run('readwrite', (s) => s.put(value, key)) },
    removeItem: async (key) => { await run('readwrite', (s) => s.delete(key)) },
  }
}

function nativeStore(): KeyValueStore {
  const fileFor = (key: string) => new File(Paths.document, `${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`)
  return {
    getItem: async (key) => {
      const f = fileFor(key)
      return f.exists ? f.text() : null
    },
    setItem: async (key, value) => {
      const f = fileFor(key)
      if (!f.exists) f.create()
      f.write(value)
    },
    removeItem: async (key) => {
      const f = fileFor(key)
      if (f.exists) f.delete()
    },
  }
}

/** Never throws: a broken store just means starting from the network. */
function safe(store: KeyValueStore): KeyValueStore {
  return {
    getItem: (key) => store.getItem(key).catch(() => null),
    setItem: (key, value) => store.setItem(key, value).catch(() => { }),
    removeItem: (key) => store.removeItem(key).catch(() => { }),
  }
}

export const localDb: KeyValueStore = safe(
  Platform.OS === 'web'
    ? (typeof indexedDB === 'undefined'
      ? { getItem: async () => null, setItem: async () => { }, removeItem: async () => { } }
      : webStore())
    : nativeStore(),
)
