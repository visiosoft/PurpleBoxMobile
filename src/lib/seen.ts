import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * Which chats this phone has already looked at — mirrors the web app's
 * lib/whatsappSeen.ts (per-browser localStorage), but per-device here since
 * there is no server-side "read" state (see routes/whatsapp.js: no mark-as-
 * read endpoint exists — the web app doesn't persist this across devices
 * either, so mobile isn't losing anything by keeping its own copy).
 */
const KEY = 'wa_seen_v1'
/** When this phone started keeping track. A chat never opened here is only
 *  unread if the customer wrote after that — otherwise every old chat counted
 *  as new on a fresh install and the badge sat at 9+. */
const SINCE = '__since'

let cache: Record<string, string> | null = null
const listeners = new Set<() => void>()

async function load(): Promise<Record<string, string>> {
  if (cache) return cache
  const raw = await AsyncStorage.getItem(KEY)
  cache = raw ? JSON.parse(raw) : {}
  if (!cache![SINCE]) {
    cache![SINCE] = new Date().toISOString()
    await AsyncStorage.setItem(KEY, JSON.stringify(cache))
  }
  return cache!
}

export async function markSeen(phoneNormalized: string, atIso: string) {
  const map = await load()
  map[phoneNormalized] = atIso
  await AsyncStorage.setItem(KEY, JSON.stringify(map))
  listeners.forEach((fn) => fn())
}

/** Called whenever a chat is marked seen, so badges can recount. */
export function onSeenChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export async function getSeenMap(): Promise<Record<string, string>> {
  return { ...(await load()) }
}

export function isUnread(seenMap: Record<string, string>, phoneNormalized: string, lastAt: string): boolean {
  const seenAt = seenMap[phoneNormalized] || seenMap[SINCE]
  if (!seenAt) return true
  return new Date(lastAt).getTime() > new Date(seenAt).getTime()
}
