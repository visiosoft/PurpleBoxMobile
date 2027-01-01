import { Platform } from 'react-native'
import { File } from 'expo-file-system'

/**
 * A phone records video far bigger than WhatsApp takes: Meta's limit for video
 * is 16 MB, and the API's proxy refuses an upload past about 25 MB outright
 * (413), before the server's own compressor ever sees it. So a video is
 * re-encoded here, on the phone, to land just under 16 MB — which also means
 * far less to upload on mobile data.
 */
const MB = 1024 * 1024
const TARGET_BYTES = 14.5 * MB
/** Small enough for WhatsApp as it is, with a little room. */
const FITS_BYTES = 15.5 * MB
/** Past this the proxy refuses it; up to this the server can still shrink it. */
const MAX_UPLOAD_BYTES = 24 * MB
const AUDIO_BPS = 64_000
const MIN_VIDEO_BPS = 250_000

export type ReadyVideo = { uri: string; name: string; mimeType: string }

function sizeOf(uri: string): number {
  try { return new File(uri).size ?? 0 } catch { return 0 }
}

/** An MP4 with H.264 picture, which WhatsApp plays as it is. Anything unsure
 *  is false: re-encoding it is always safe. */
function isPlainMp4(uri: string, size: number): boolean {
  let handle: ReturnType<File['open']> | null = null
  try {
    handle = new File(uri).open()
    const text = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))
    const chunk = Math.min(size, MB)
    const head = handle.readBytes(chunk)
    // An iPhone .mov is branded "qt  ".
    if (text(head, 4) !== 'ftyp' || text(head, 8) === 'qt  ') return false
    handle.offset = size - chunk
    const tail = handle.readBytes(chunk)
    // "stsd" names each track's codec; it sits at the start or end of the file.
    for (const b of [head, tail]) {
      for (let i = 0; i + 20 <= b.length; i++) {
        if (b[i] === 0x73 && b[i + 1] === 0x74 && b[i + 2] === 0x73 && b[i + 3] === 0x64 && text(b, i + 16) === 'avc1') return true
      }
    }
    return false
  } catch {
    return false
  } finally {
    try { handle?.close() } catch { /* already closed */ }
  }
}

/**
 * Returns a video ready to send. One pass is not enough to rely on: a phone's
 * encoder treats the bitrate as a wish and can come out well over it, and some
 * refuse a size outright. So it tries again, smaller, before giving up.
 */
export async function compressForWhatsApp(
  uri: string,
  durationMs: number | null | undefined,
  onProgress?: (pct: number) => void,
): Promise<ReadyVideo> {
  const mp4 = (u: string): ReadyVideo => ({ uri: u, name: `video-${Date.now()}.mp4`, mimeType: 'video/mp4' })
  if (Platform.OS === 'web') return mp4(uri)

  const original = sizeOf(uri)
  if (original > 0 && original <= FITS_BYTES && isPlainMp4(uri, original)) return mp4(uri)

  const { Video, getVideoMetaData } = await import('react-native-compressor')
  let seconds = durationMs && durationMs > 0 ? durationMs / 1000 : 0
  if (!seconds) {
    try { seconds = Number((await getVideoMetaData(uri)).duration) || 0 } catch { /* guessed below */ }
  }
  if (!seconds) seconds = 90

  let bitrate = Math.round(Math.min(4_000_000, Math.max(MIN_VIDEO_BPS, (TARGET_BYTES * 8) / seconds - AUDIO_BPS)))
  let maxSize = 960
  let best: { uri: string; size: number } | null = null
  let reason = ''

  for (let attempt = 0; attempt < 3; attempt++) {
    onProgress?.(0)
    try {
      const out = await Video.compress(
        uri,
        { compressionMethod: 'manual', maxSize, bitrate, minimumFileSizeForCompress: 0, preserveMetadata: false },
        (p) => onProgress?.(Math.round(p * 100)),
      )
      const size = sizeOf(out)
      // Size unknown: let the server decide.
      if (!size || size <= FITS_BYTES) return mp4(out)
      if (!best || size < best.size) best = { uri: out, size }
      bitrate = Math.max(MIN_VIDEO_BPS, Math.round(bitrate * (TARGET_BYTES / size) * 0.85))
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e)
      bitrate = Math.max(MIN_VIDEO_BPS, Math.round(bitrate * 0.7))
    }
    maxSize = attempt === 0 ? 854 : 640
  }

  // Still over 16 MB, but small enough to upload: the server finishes the job.
  if (best && best.size <= MAX_UPLOAD_BYTES) return mp4(best.uri)
  // This phone cannot re-encode it. Sent as .mov because the server converts
  // those whatever their size, so the customer gets one that plays.
  if (original > 0 && original <= MAX_UPLOAD_BYTES) {
    return { uri, name: `video-${Date.now()}.mov`, mimeType: 'video/quicktime' }
  }
  throw new Error(`This video could not be prepared${reason ? ` (${reason})` : ''}. Try a shorter one.`)
}
