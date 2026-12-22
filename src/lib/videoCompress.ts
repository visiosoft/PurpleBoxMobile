import { Platform } from 'react-native'
import { File } from 'expo-file-system'

/**
 * A phone records video far bigger than WhatsApp takes: Meta's limit for video
 * is 16 MB, and the API's proxy refuses an upload past about 25 MB outright
 * (413), before the server's own compressor ever sees it. So a video is
 * re-encoded here, on the phone, to land just under 16 MB — which also means
 * far less to upload on mobile data.
 */
const TARGET_BYTES = 14.5 * 1024 * 1024
const AUDIO_BPS = 64_000
const MAX_UPLOAD_BYTES = 24 * 1024 * 1024

export const COMPRESS_FAILED = 'This video could not be prepared. Try a shorter one.'

/** Returns the uri of a video small enough to send. `durationMs` comes from the
 *  picker; when it is missing the bitrate is a safe middle value. */
export async function compressForWhatsApp(
  uri: string,
  durationMs: number | null | undefined,
  onProgress?: (pct: number) => void,
): Promise<string> {
  if (Platform.OS === 'web') return uri
  const { Video } = await import('react-native-compressor')
  const seconds = durationMs && durationMs > 0 ? durationMs / 1000 : 60
  const videoBps = Math.round(Math.min(4_000_000, Math.max(250_000, (TARGET_BYTES * 8) / seconds - AUDIO_BPS)))
  const out = await Video.compress(
    uri,
    { compressionMethod: 'manual', maxSize: 960, bitrate: videoBps, minimumFileSizeForCompress: 0, preserveMetadata: false },
    (p) => onProgress?.(Math.round(p * 100)),
  )
  let size = 0
  try { size = new File(out).size ?? 0 } catch { /* size unknown: let the server decide */ }
  if (size > MAX_UPLOAD_BYTES) throw new Error(COMPRESS_FAILED)
  return out
}
