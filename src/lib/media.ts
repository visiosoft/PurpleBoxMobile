import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { API_BASE_URL, getStoredToken } from './api'

/**
 * /api/whatsapp-media/:messageId is authenticated, so the bytes can't come
 * from a bare <Image source={{uri}}> the way a public URL could. The web
 * app solves this with an in-memory Map of blob object-URLs; the native
 * equivalent is a Map of local file:// paths, downloaded once with the
 * bearer token attached and then reused by every bubble, re-render, and
 * poll for that message.
 */
const uris = new Map<string, Promise<string>>()

async function loadWebMediaUri(messageId: string): Promise<string> {
  const token = await getStoredToken()
  const response = await fetch(`${API_BASE_URL}/whatsapp-media/${encodeURIComponent(messageId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) throw new Error(`Media request failed with status ${response.status}`)
  return URL.createObjectURL(await response.blob())
}

export function extFromMime(mime: string): string {
  const known: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/3gpp': '3gp',
    'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/aac': 'aac', 'audio/mp4': 'm4a',
    'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv', 'application/zip': 'zip',
    'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-powerpoint': 'ppt', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  }
  return known[mime] || 'bin'
}

/** A customer's voice note is Ogg/Opus, which an iPhone cannot play: the
 *  server hands it over as AAC .m4a when asked (?as=m4a). */
const wantsM4a = (mimeType: string) => Platform.OS === 'ios' && /^audio\/(ogg|opus|webm)/i.test(mimeType || '')

/** An MP4/M4A file has "ftyp" at byte 4. */
function isMp4(file: File): boolean {
  try {
    const h = file.bytesSync().slice(4, 8)
    return String.fromCharCode(...h) === 'ftyp'
  } catch {
    return false
  }
}

export function loadMediaUri(messageId: string, mimeType: string): Promise<string> {
  const cached = uris.get(messageId)
  if (cached) return cached

  const p = (async () => {
    if (Platform.OS === 'web') return loadWebMediaUri(messageId)

    const mediaDir = new Directory(Paths.cache, 'wa-media')
    if (!mediaDir.exists) mediaDir.create({ intermediates: true })

    const m4a = wantsM4a(mimeType)
    // The "-aac" in the name keeps a copy saved before the server could
    // convert (Ogg bytes under an .m4a name, which never plays) from being
    // picked up again.
    const dest = new File(mediaDir, `${encodeURIComponent(messageId)}${m4a ? '-aac' : ''}.${m4a ? 'm4a' : extFromMime(mimeType)}`)
    if (dest.exists && !(m4a && !isMp4(dest))) return dest.uri
    if (dest.exists) dest.delete()

    const token = await getStoredToken()
    const downloaded = await File.downloadFileAsync(
      `${API_BASE_URL}/whatsapp-media/${encodeURIComponent(messageId)}${m4a ? '?as=m4a' : ''}`,
      dest,
      { headers: token ? { Authorization: `Bearer ${token}` } : {}, idempotent: true },
    )
    // Not converted (an error page, or a server without the conversion):
    // don't keep it, so the next look tries again.
    if (m4a && !isMp4(downloaded)) {
      try { downloaded.delete() } catch { /* nothing to clean */ }
      throw new Error('Voice note could not be converted for iPhone')
    }
    return downloaded.uri
  })()

  uris.set(messageId, p)
  p.catch(() => uris.delete(messageId))
  return p
}
