import { Platform } from 'react-native'
import { api } from './api'

/**
 * Types and calls mirrored from client/src/lib/api.ts's whatsappApi/leadApi
 * — the same fields, same endpoints, same server. Kept in a dedicated file
 * (the web app keeps them in one big api.ts) because the mobile app splits
 * its API surface by feature as each one gets built.
 */

export type WaMediaKind = 'image' | 'video' | 'audio' | 'voice' | 'document' | 'sticker'
export type WaMedia = {
  kind: WaMediaKind
  mimeType: string
  filename: string
  caption: string
  /** A file we serve ourselves rather than one to fetch back from Meta. */
  link?: string
}

export type WhatsAppMsg = {
  _id: string
  messageId: string
  phone: string
  phoneNormalized: string
  direction: 'inbound' | 'outbound'
  type: string
  text: string
  status: string
  errorCode?: number | null
  errorTitle?: string
  errorDetail?: string
  occurredAt: string
  sentByAi?: boolean
  editedAt?: string | null
  deletedAt?: string | null
  reaction?: string
  correctedAt?: string | null
  replyToMessageId?: string
  media?: WaMedia
  /** 'second' when it went out from, or came in to, the team's second number. */
  line?: 'main' | 'second'
}

export type WhatsAppLeadRef = {
  _id: string
  fullName: string
  status: string
  ownerName?: string
  ownerId?: string | null
  assigned?: boolean
  autoAssigned?: boolean
  assignedByName?: string
  profileName?: string
  followUpAt?: string | null
}

export type WhatsAppLabel = {
  _id: string
  name: string
  color: string
  sortOrder?: number
  chatCount?: number
}

export type OwnerCounts = {
  all: number
  mine: number
  unassigned: number
  tenants: number
  waiting: number
  quiet: number
}

export type WhatsAppConversation = {
  phoneNormalized: string
  phone: string
  count: number
  lastAt: string
  lastMessage: string
  lastMessageMine: boolean
  /** The name to show, already resolved server-side: a person here decided
   *  on it first, then their own WhatsApp profile name, then the number —
   *  never the auto-generated "WhatsApp Contact ####" placeholder a lead
   *  gets at birth. Same field the web console reads. */
  displayName: string
  lastInboundAt?: string | null
  /** Their last message to the MAIN number only — it alone opens Meta's 24-hour window. */
  lastMainInboundAt?: string | null
  lastOutboundAt?: string | null
  waitingSince?: string | null
  quietSince?: string | null
  lead: WhatsAppLeadRef | null
  customer: { _id: string; fullName: string; stage?: 'prospect' | 'customer' } | null
  labels: WhatsAppLabel[]
  botStatus?: '' | 'bot' | 'escalated' | 'paused'
  botDraft?: string
  botEscalationReason?: string
}

export type OwnerTab = 'all' | 'mine' | 'tenants' | 'unassigned' | 'waiting' | 'quiet'

/** Which number a send goes out from. `confirmCold` is the rep's yes to
 *  messaging someone who never wrote to us (second number only). */
export type SendVia = { second?: boolean; confirmCold?: boolean }

function postMedia(form: FormData, onUploadProgress?: (pct: number) => void, via?: SendVia) {
  return api
    .post(via?.second ? '/whatsapp/second/send-media' : '/whatsapp/send-media', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => {
        if (!e.total || !onUploadProgress) return
        onUploadProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)))
      },
    })
    .then((r) => r.data)
}

export const whatsappApi = {
  conversations: (opts: { q?: string; phone?: string; limit?: number; owner?: string } = {}) =>
    api
      .get<
        | WhatsAppConversation[]
        | { list: WhatsAppConversation[]; total: number; matched: number; ownerCounts: OwnerCounts | null; pinned: WhatsAppConversation | null }
      >('/whatsapp/conversations', {
        params: {
          ...(opts.q ? { q: opts.q } : {}),
          ...(opts.phone ? { phone: opts.phone } : {}),
          ...(opts.limit ? { limit: opts.limit } : {}),
          ...(opts.owner && opts.owner !== 'all' ? { owner: opts.owner } : {}),
        },
      })
      .then((r) => {
        if (Array.isArray(r.data)) {
          return { list: r.data, total: r.data.length, matched: r.data.length, ownerCounts: null, pinned: null }
        }
        return {
          list: r.data.list,
          total: r.data.total,
          matched: r.data.matched,
          ownerCounts: r.data.ownerCounts ?? null,
          pinned: r.data.pinned ?? null,
        }
      }),
  /** Server default for a single thread is up to 2000 messages — fine for
   *  the web console's one-time load, but this app refetches on every poll,
   *  so a busy thread's whole history was going over the wire every 3s just
   *  to open a chat. `limit` lets the screen ask for a small recent window
   *  first and grow it only if the rep actually scrolls up for history. */
  messages: (phone?: string, limit?: number) =>
    api.get<WhatsAppMsg[]>('/whatsapp/messages', { params: { ...(phone ? { phone } : {}), ...(limit ? { limit } : {}) } }).then((r) => r.data),
  /** Older history: the `limit` messages before message `beforeId` (newest first). */
  messagesBefore: (phone: string, beforeId: string, limit: number) =>
    api.get<WhatsAppMsg[]>('/whatsapp/messages', { params: { phone, before: beforeId, limit } }).then((r) => r.data),
  send: (to: string, body: string, via?: SendVia) =>
    via?.second
      ? api.post<{ ok: boolean }>('/whatsapp/second/send', { to, body, confirmCold: via.confirmCold === true }).then((r) => r.data)
      : api.post<{ ok: boolean }>('/whatsapp/send', { to, body }).then((r) => r.data),
  /** `uri` is a local file:// picked from the camera roll or camera. */
  sendMedia: (
    to: string,
    file: { uri: string; name: string; mimeType: string },
    caption: string,
    onUploadProgress?: (pct: number) => void,
    via?: SendVia,
  ) => {
    if (Platform.OS === 'web') return whatsappApi.sendMediaWeb(to, file, caption, onUploadProgress, via)
    const form = new FormData()
    form.append('to', to)
    // React Native's FormData accepts this shape for a file part; axios
    // ships it as multipart/form-data the same way a web <input> would.
    form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob)
    if (caption) form.append('caption', caption)
    if (via?.second) form.append('confirmCold', String(via.confirmCold === true))
    return postMedia(form, onUploadProgress, via)
  },
  /** The browser has no such {uri} file part: it has to send the bytes, so a
   *  voice note recorded there (a blob: URL) is read back and attached whole. */
  sendMediaWeb: async (
    to: string,
    file: { uri: string; name: string; mimeType: string },
    caption: string,
    onUploadProgress?: (pct: number) => void,
    via?: SendVia,
  ) => {
    const blob = await (await fetch(file.uri)).blob()
    const form = new FormData()
    form.append('to', to)
    form.append('file', new File([blob], file.name, { type: blob.type || file.mimeType }))
    if (caption) form.append('caption', caption)
    if (via?.second) form.append('confirmCold', String(via.confirmCold === true))
    return postMedia(form, onUploadProgress, via)
  },
  /** `templateId` is a MessageTemplate _id — the server resolves its body
   *  (or its location/media, for a location or video quick reply) and sends
   *  it, exactly like the web console's send-quick-reply button. */
  /** This person's own quotes and contracts, as the web chat's Documents list
   *  shows them (GET /whatsapp/documents). */
  documents: (phone: string) =>
    api.get<{ quotes: ChatDocument[]; contracts: ChatDocument[] }>('/whatsapp/documents', { params: { phone } }).then((r) => r.data),
  /** The server renders the quote or contract PDF and sends it into the chat.
   *  Sending a quote also marks it Sent, as on the web. */
  sendDocument: (to: string, kind: 'quote' | 'contract', id: string) =>
    api.post<{ ok: boolean; filename: string }>('/whatsapp/send-document', { to, kind, id }, { timeout: 90_000 }).then((r) => r.data),
  sendQuickReply: (to: string, templateId: string) =>
    api.post('/whatsapp/send-quick-reply', { to, templateId }).then((r) => r.data),
  /** Meta has no unsend endpoint — this only removes a message we sent from
   *  our own record (the bubble collapses to "This message was deleted"),
   *  never from the customer's phone. Restricted server-side to outbound
   *  messages. */
  deleteMessage: (id: string) => api.delete<WhatsAppMsg>(`/whatsapp/messages/${id}`).then((r) => r.data),
}

/** How many of the latest messages each poll of an open chat asks for. */
export const MESSAGE_POLL_WINDOW = 30
/** The most messages of one chat kept in memory and on the device. */
const MESSAGE_KEEP = 1000

/**
 * Folds a freshly polled window of the latest messages into the ones this
 * device already has, so a poll only brings what is new (and any status,
 * edit or reaction changes on recent messages) instead of the whole thread.
 * Both lists are newest first, as the server returns them.
 *
 * If the fresh window is full and does not reach back to anything saved,
 * there may be a gap in between — then the saved copy is dropped and the
 * window starts over, rather than showing a thread with a hole in it.
 */
export function mergeMessages(saved: WhatsAppMsg[] | undefined, fresh: WhatsAppMsg[], windowSize: number): WhatsAppMsg[] {
  if (!saved?.length) return fresh
  if (!fresh.length) return saved
  const byId = new Map(saved.map((m) => [m._id, m]))
  const overlaps = fresh.some((m) => byId.has(m._id))
  if (!overlaps && fresh.length >= windowSize) return fresh
  for (const m of fresh) byId.set(m._id, m)
  return [...byId.values()]
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, MESSAGE_KEEP)
}

export type ChatDocument = {
  _id: string; number: string; status: string; total?: number; createdAt: string
  startDate?: string; endDate?: string; units: string[]
}

/** Settings → Message Templates, reused as the quick-reply library — same
 *  shape the web console reads (client/src/pages/WhatsApp.tsx). */
export type MessageTemplate = {
  _id: string
  key: string
  label: string
  whatsappBody: string
  category?: string
  sortOrder?: number
  mediaKind?: '' | 'image' | 'video' | 'audio' | 'document' | 'location'
}

export const messageTemplateApi = {
  quickReplies: () =>
    api.get<MessageTemplate[]>('/message-templates', { params: { kind: 'quick_reply' } }).then((r) => r.data ?? []),
}

export type LeadScoreBand = 'high' | 'medium' | 'low'
export interface LeadScoreSignals {
  leadType?: string
  temperature?: string | null
  specific?: boolean
  turnCount?: number
  medianReplyMinutes?: number | null
  override?: string
  intendedStartDate?: string | null
  daysUntilNeeded?: number | null
}
export interface LeadScore {
  score: number | null
  band: LeadScoreBand | null
  reason: string
  signals: LeadScoreSignals
  needsConfirmation: boolean
  staleOverride?: boolean
  override: '' | 'qualifying' | 'not_interested'
  overrideByName: string
  overrideAt: string | null
  aiSummary: {
    headline?: string
    nextAction?: string
    temperature?: string
    leadType?: string
    reason?: string
  } | null
}

export const leadScoreApi = {
  score: (id: string) => api.get<LeadScore>(`/leads/${id}/score`).then((r) => r.data),
  confirm: (id: string, decision: 'qualifying' | 'not_interested' | '') =>
    api.post<LeadScore>(`/leads/${id}/score-confirm`, { decision }).then((r) => r.data),
  setIntendedDate: (id: string, date: string) =>
    api.post<LeadScore>(`/leads/${id}/intended-date`, { intendedStartDate: date || null }).then((r) => r.data),
}
