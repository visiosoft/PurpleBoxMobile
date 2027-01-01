import { Linking, Platform, ToastAndroid } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { Directory, File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { startActivityAsync } from 'expo-intent-launcher'
import { API_BASE_URL } from './api'
import { notify } from './alert'
import { extFromMime, loadMediaUri } from './media'
import type { WaMedia } from './whatsapp'

/**
 * Opening and saving what is in a chat: the files customers send, and the
 * PDF links (quotations, invoices) we send them.
 *
 * Save puts the file in Downloads on Android and opens the share sheet on an
 * iPhone ("Save Image", "Save to Files"). In a browser it is a plain download.
 */

type SaveFileModule = { toDownloads(fileUri: string, name: string, mimeType: string): Promise<boolean> }
// Missing in builds made before it was added; those fall back to the share sheet.
const SaveFile = Platform.OS === 'android' ? requireOptionalNativeModule<SaveFileModule>('SaveFile') : null

type LocalFile = { uri: string; name: string; mimeType: string }

const FLAG_GRANT_READ_URI_PERMISSION = 1

const DEFAULT_MIME: Record<WaMedia['kind'], string> = {
  image: 'image/jpeg', video: 'video/mp4', audio: 'audio/mpeg', voice: 'audio/ogg', sticker: 'image/webp', document: 'application/octet-stream',
}

/** The sender chooses the name, so it must not be able to point at a folder. */
const safeName = (s: string) =>
  Array.from(s, (c) => (c < ' ' || '\\/:*?"<>|%#'.includes(c) ? '_' : c)).join('').replace(/^\.+/, '').trim().slice(-100)

function folder(...parts: string[]): Directory {
  const dir = new Directory(Paths.cache, 'chat-files', ...parts)
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  return dir
}

/** The attachment as a file carrying the name its sender gave it. */
async function attachmentFile(messageId: string, media: WaMedia): Promise<LocalFile> {
  let mimeType = (media.mimeType || DEFAULT_MIME[media.kind]).split(';')[0].trim().toLowerCase()
  const source = media.link || await loadMediaUri(messageId, media.mimeType)
  // An iPhone is given voice notes converted to .m4a (see loadMediaUri).
  const converted = !media.link && source.endsWith('.m4a')
  if (converted) mimeType = 'audio/mp4'

  let name = safeName(media.filename || '')
  if (!name) name = `PurpleBox-${media.kind}-${messageId.replace(/[^a-z0-9]/gi, '').slice(-8)}`
  if (converted) name = `${name.replace(/\.[a-z0-9]{1,5}$/i, '')}.m4a`
  else if (!/\.[a-z0-9]{1,5}$/i.test(name)) name = `${name}.${extFromMime(mimeType)}`

  if (Platform.OS === 'web') return { uri: source, name, mimeType }

  // One folder per message: two customers can both send "passport.pdf".
  const file = new File(folder(messageId.replace(/[^a-z0-9]/gi, '_').slice(-80)), name)
  if (media.link) await File.downloadFileAsync(media.link, file, { idempotent: true })
  else await new File(source).copy(file, { overwrite: true })
  return { uri: file.uri, name, mimeType }
}

const OUR_PDF = new RegExp(`^${API_BASE_URL.replace(/[.]/g, '\\.')}/[^?#]+/pdf$`, 'i')
/** A quotation or invoice PDF on our own server — the links we offer to save. */
export const isOurPdfLink = (url: string) => OUR_PDF.test(url)

/** Fetched again each time: a quotation can change after it was sent. */
async function pdfLinkFile(url: string, messageText: string): Promise<LocalFile> {
  const number = messageText.match(/\b[A-Z]{2,5}-\d{3,}\b/)?.[0]
  const name = `${number || 'PurpleBox-document'}.pdf`
  if (Platform.OS === 'web') return { uri: url, name, mimeType: 'application/pdf' }
  const key = url.slice(API_BASE_URL.length).replace(/[^a-z0-9]/gi, '_').slice(-80)
  const file = new File(folder(key), name)
  await File.downloadFileAsync(url, file, { idempotent: true })
  return { uri: file.uri, name, mimeType: 'application/pdf' }
}

async function share(f: LocalFile) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot open files from the app.')
  await Sharing.shareAsync(f.uri, { mimeType: f.mimeType, dialogTitle: 'Open or save' })
}

async function openFile(f: LocalFile) {
  if (Platform.OS === 'web') { window.open(f.uri, '_blank', 'noopener'); return }
  if (Platform.OS === 'android') {
    try {
      // Android refuses file:// paths handed to another app; it wants a content:// one.
      await startActivityAsync('android.intent.action.VIEW', {
        data: new File(f.uri).contentUri, type: f.mimeType, flags: FLAG_GRANT_READ_URI_PERMISSION,
      })
      return
    } catch { /* no app for this type: offer the share sheet */ }
  }
  await share(f)
}

async function saveFile(f: LocalFile) {
  if (Platform.OS === 'web') {
    const a = document.createElement('a')
    a.href = f.uri
    a.download = f.name
    a.target = '_blank'
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    return
  }
  if (SaveFile && await SaveFile.toDownloads(f.uri, f.name, f.mimeType)) {
    ToastAndroid.show(`Saved to Downloads: ${f.name}`, ToastAndroid.LONG)
    return
  }
  await share(f)
}

async function attempt(title: string, run: () => Promise<void>) {
  try {
    await run()
  } catch (e) {
    notify(title, e instanceof Error ? e.message : 'Please check your connection and try again.')
  }
}

export const openAttachment = (messageId: string, media: WaMedia) =>
  attempt('Could not open the file', async () => openFile(await attachmentFile(messageId, media)))

export const saveAttachment = (messageId: string, media: WaMedia) =>
  attempt('Could not download the file', async () => saveFile(await attachmentFile(messageId, media)))

/** Our PDFs open in the phone's PDF app; any other link opens in the browser. */
export const openLink = (url: string, messageText: string) =>
  attempt('Could not open the link', async () => {
    if (isOurPdfLink(url) && Platform.OS !== 'web') await openFile(await pdfLinkFile(url, messageText))
    else await Linking.openURL(url)
  })

export const savePdfLink = (url: string, messageText: string) =>
  attempt('Could not download the PDF', async () => saveFile(await pdfLinkFile(url, messageText)))
