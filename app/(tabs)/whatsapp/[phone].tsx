import { useEffect, useRef, useState, useMemo, useCallback, memo } from 'react'
import {
  View, Text, TextInput, FlatList, Pressable, ActivityIndicator,
  KeyboardAvoidingView, Platform, Image, Linking, Animated, PanResponder, Dimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter, Stack, useIsFocused } from 'expo-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import {
  useAudioRecorder, useAudioRecorderState, RecordingPresets, requestRecordingPermissionsAsync, getRecordingPermissionsAsync, setAudioModeAsync,
} from 'expo-audio'
import { whatsappApi, messageTemplateApi, mergeMessages, MESSAGE_POLL_WINDOW, type WhatsAppMsg, type MessageTemplate, type WhatsAppConversation } from '../../../src/lib/whatsapp'
import { compressForWhatsApp } from '../../../src/lib/videoCompress'
import { useSecondLine, secondReady as isSecondReady, withColdConfirm } from '../../../src/lib/secondLine'
import { leadApi, type LeadStatus } from '../../../src/lib/leads'
import { userApi } from '../../../src/lib/users'
import { LEAD_STATUS_FLOW, statusMeta } from '../../../src/lib/leadStatus'
import { apiError } from '../../../src/lib/api'
import { notify, confirmAction } from '../../../src/lib/alert'
import { markSeen } from '../../../src/lib/seen'
import { setActiveChat } from '../../../src/lib/activeChat'
import { useAuth } from '../../../src/lib/auth'
import { COLORS, FONTS } from '../../../src/lib/theme'
import Attachment from '../../../src/components/whatsapp/Attachment'
import MessageText from '../../../src/components/whatsapp/MessageText'
import ScoreSheet from '../../../src/components/whatsapp/ScoreSheet'
import PickerSheet from '../../../src/components/PickerSheet'
import FollowUpSheet from '../../../src/components/FollowUpSheet'
import QuickRepliesSheet from '../../../src/components/whatsapp/QuickRepliesSheet'
import VideoRecorder from '../../../src/components/whatsapp/VideoRecorder'
import * as Haptics from 'expo-haptics'
import AttachSheet, { type AttachChoice } from '../../../src/components/whatsapp/AttachSheet'
import CrmDocsSheet from '../../../src/components/whatsapp/CrmDocsSheet'
import UnitSizeSheet from '../../../src/components/UnitSizeSheet'
import LostReasonSheet from '../../../src/components/LostReasonSheet'
import ContactedNoteSheet from '../../../src/components/ContactedNoteSheet'
import PressableScale from '../../../src/components/PressableScale'

type PendingMedia = { uri: string; name: string; mimeType: string; kind: 'image' | 'video' | 'audio' | 'document' }

/* Voice notes in a form WhatsApp takes as audio.
 *
 * The HIGH_QUALITY preset records an MPEG-4 file on Android, and Meta reads
 * Android's MPEG-4 as video/mp4 and refuses it ("Unsupported Audio mime type
 * video/mp4", error 131053) — 75 voice notes failed that way from 20 to 30
 * Nov 2026. Plain AAC (ADTS) has no container for Meta to misread. iOS's
 * .m4a is a true audio MP4 and goes as audio/mp4; the browser records WebM,
 * which the server repackages as Ogg/Opus. Mono and 64 kbps: it is speech. */
const VOICE_RECORDING = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: Platform.OS === 'android' ? '.aac' : '.m4a',
  numberOfChannels: 1,
  bitRate: 64000,
  android: { outputFormat: 'aac_adts' as const, audioEncoder: 'aac' as const },
}
const VOICE_FILE = Platform.select({
  android: { ext: 'aac', mimeType: 'audio/aac' },
  web: { ext: 'webm', mimeType: 'audio/webm' },
  default: { ext: 'm4a', mimeType: 'audio/mp4' },
})

const SCREEN_WIDTH = Dimensions.get('window').width
const SWIPE_NAV_THRESHOLD = 70

function normalizeDigits(p?: string | null): string {
  return (p || '').replace(/\D/g, '')
}

function getConvDisplayName(c: WhatsAppConversation): string {
  return c.displayName || c.lead?.fullName || c.customer?.fullName || c.phone
}

function getConvParams(c: WhatsAppConversation) {
  const cName = getConvDisplayName(c)
  const cPhone = c.phoneNormalized || c.phone
  const cLeadId = c.lead?._id || ''
  return { phone: cPhone, name: cName, leadId: cLeadId }
}

function bubbleTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

function formatRecordingTime(ms: number): string {
  const total = Math.floor(ms / 1000)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function ChatThreadScreen() {
  const { phone, name, leadId } = useLocalSearchParams<{ phone: string; name?: string; leadId?: string }>()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [draft, setDraft] = useState('')
  const [pendingMedia, setPendingMedia] = useState<PendingMedia | null>(null)
  const [uploadPct, setUploadPct] = useState<number | null>(null)
  // Shrinking a picked or recorded video on the phone before it can be sent.
  const [prepPct, setPrepPct] = useState<number | null>(null)
  const [videoOpen, setVideoOpen] = useState(false)
  const [sendErr, setSendErr] = useState('')
  const [scoreOpen, setScoreOpen] = useState(false)
  const [statusOpen, setStatusOpen] = useState(false)
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const [quickRepliesOpen, setQuickRepliesOpen] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [locationsOpen, setLocationsOpen] = useState(false)
  const [docsOpen, setDocsOpen] = useState(false)
  const [unitSizeOpen, setUnitSizeOpen] = useState(false)
  const [lostOpen, setLostOpen] = useState(false)
  // When this chat was opened — "is the visit still ahead" is read against it.
  const [openedAt] = useState(() => Date.now())
  const [contactedNoteOpen, setContactedNoteOpen] = useState(false)
  const [siteVisitOpen, setSiteVisitOpen] = useState(false)
  const [ownerOpen, setOwnerOpen] = useState(false)
  // A pushed screen stays mounted under whatever's on top of it — switch to
  // another bottom tab, or back to the thread list, and this poll would
  // otherwise keep firing for a chat nobody is looking at.
  const isFocused = useIsFocused()

  // While this chat is on screen: no banners for its messages, and its
  // notifications leave the tray (as in WhatsApp).
  useEffect(() => {
    if (!isFocused || !phone) return undefined
    setActiveChat(phone)
    if (Platform.OS !== 'web') import('../../../src/lib/pushNotifications').then((p) => p.dismissChatNotifications(phone)).catch(() => {})
    return () => setActiveChat(null)
  }, [isFocused, phone])

  const recorder = useAudioRecorder(VOICE_RECORDING)
  const recorderState = useAudioRecorderState(recorder, 200)

  // Messages already on this device show straight away; each 3s poll then
  // asks only for the latest few and merges them in (mergeMessages), so a
  // long thread is never re-downloaded just to keep the chat live. Older
  // history is paged in with the server's `before` cursor when the rep
  // scrolls up, and joins the same saved list.
  const [loadingMore, setLoadingMore] = useState(false)
  const [reachedStart, setReachedStart] = useState(false)
  const { data: messages = [], isLoading } = useQuery({
    queryKey: ['wa-messages', phone],
    queryFn: async () => {
      const saved = queryClient.getQueryData<WhatsAppMsg[]>(['wa-messages', phone])
      const size = saved?.length ? MESSAGE_POLL_WINDOW : 60
      const fresh = await whatsappApi.messages(phone, size)
      if (!saved?.length && fresh.length < size) setReachedStart(true)
      return mergeMessages(saved, fresh, size)
    },
    enabled: !!phone,
    staleTime: 0,
    refetchInterval: isFocused ? 3_000 : false,
    refetchIntervalInBackground: false,
  })

  const { data: lead } = useQuery({
    queryKey: ['lead', leadId],
    queryFn: () => leadApi.get(leadId!),
    enabled: !!leadId,
  })
  const invalidateLead = () => queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
  const changeStatus = useMutation({
    mutationFn: ({ status, comment }: { status: LeadStatus; comment?: string }) => leadApi.updateStatus(leadId!, status, comment),
    onSuccess: invalidateLead,
    onError: (e) => notify('Could not update status', apiError(e)),
  })
  const markLost = useMutation({
    mutationFn: (reason: string) => leadApi.markLost(leadId!, reason),
    onSuccess: () => { setLostOpen(false); invalidateLead() },
    onError: (e) => notify('Could not update status', apiError(e)),
  })
  const scheduleFollowUp = useMutation({
    mutationFn: (iso: string) => leadApi.scheduleFollowUp(leadId!, iso),
    onSuccess: invalidateLead,
    onError: (e) => notify('Could not schedule follow-up', apiError(e)),
  })
  // Sending a message IS the follow-up contact — once it goes out, a
  // due/overdue reminder for this lead no longer reflects reality, so clear
  // it everywhere (dashboard, Follow-ups tab, badge counts) rather than
  // leaving it to nag until someone reschedules or dismisses it by hand.
  const clearDueFollowUp = useMutation({
    mutationFn: () => leadApi.scheduleFollowUp(leadId!, null),
    onSuccess: () => {
      invalidateLead()
      queryClient.invalidateQueries({ queryKey: ['follow-ups'] })
      queryClient.invalidateQueries({ queryKey: ['lead-stats'] })
      queryClient.invalidateQueries({ queryKey: ['notif-new-leads'] })
    },
  })
  function clearFollowUpIfDue() {
    if (!leadId || !lead?.followUpAt) return
    // "Due today" clears too, not just "already past" — a 5pm follow-up
    // messaged at 10am was still just resolved, it shouldn't keep nagging
    // for the rest of the day. Anything scheduled for a later day is a
    // deliberate future reminder and is left alone.
    const followUpDay = new Date(lead.followUpAt)
    followUpDay.setHours(0, 0, 0, 0)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    if (followUpDay.getTime() <= today.getTime()) {
      clearDueFollowUp.mutate()
    }
  }
  // A brand-new lead is "New" only until someone actually reaches out —
  // the first WhatsApp message we send them (even just "hi") is that first
  // outreach, so move it to Contact Attempted automatically instead of
  // leaving it sitting as New until a rep remembers to flip the status by
  // hand. Anything past New was already touched, so this only ever fires once.
  function autoMarkContactAttempted() {
    if (!leadId || !lead) return
    if (lead.status === 'new') {
      changeStatus.mutate({ status: 'contact_attempted' })
    }
  }
  const scheduleSiteVisit = useMutation({
    mutationFn: (iso: string) => leadApi.scheduleSiteVisit(leadId!, iso),
    // A booked visit is the stage, so the board shows it — forward only,
    // never back from a quote, a win or a loss.
    onSuccess: () => {
      invalidateLead()
      if (lead && ['new', 'contact_attempted', 'contacted', 'follow_up_scheduled'].includes(lead.status)) {
        changeStatus.mutate({ status: 'site_visit_scheduled' })
      }
    },
    onError: (e) => notify('Could not schedule site visit', apiError(e)),
  })
  const updateUnitSize = useMutation({
    mutationFn: (body: { storageSizeValue: number; durationValue: number; durationUnit: 'week' | 'month' }) =>
      leadApi.updateUnitSize(leadId!, body),
    onSuccess: () => { setUnitSizeOpen(false); invalidateLead() },
    onError: (e) => notify('Could not save', apiError(e)),
  })

  // Reassigning to a different rep is admin-only — the server enforces this
  // too (a sales rep's own PUT /leads/:id always keeps them as the owner),
  // this just avoids offering a control that would silently no-op for
  // anyone else.
  const { data: assignableUsers } = useQuery({
    queryKey: ['users-assignable'],
    queryFn: userApi.assignable,
    enabled: isAdmin && !!leadId,
    staleTime: 5 * 60_000,
  })
  const reps = (assignableUsers ?? []).filter((u) => u.role === 'sales_rep' || u.role === 'accounts')
  const reassign = useMutation({
    mutationFn: (ownerId: string | null) => leadApi.reassign(leadId!, ownerId),
    onSuccess: () => { setOwnerOpen(false); invalidateLead() },
    onError: (e) => notify('Could not reassign', apiError(e)),
  })

  // "Contacted" is the one status where what was actually said matters —
  // captured while the call is still fresh via ContactedNoteSheet, folded
  // into the very same status-change request the server already supports
  // (PATCH /leads/:id/status accepts an optional comment), rather than a
  // second, easy-to-skip step.
  function finishContacted(note: string, thenScheduleVisit: boolean) {
    changeStatus.mutate({ status: 'contacted', comment: note || undefined })
    setContactedNoteOpen(false)
    if (thenScheduleVisit) setSiteVisitOpen(true)
  }

  // Load conversation list to allow swiping to previous/next chats
  const { data: convData } = useQuery({
    // Same key and call as the inbox list, so it comes from that cache.
    queryKey: ['wa-conversations', 'all', ''],
    queryFn: () => whatsappApi.conversations({ limit: 100 }),
    staleTime: 30_000,
  })

  const convList = convData?.list ?? []
  const currentDigits = normalizeDigits(phone)

  const currentIndex = useMemo(() => {
    if (!convList.length || !phone) return -1
    return convList.findIndex((c) => {
      const p1 = normalizeDigits(c.phone)
      const p2 = normalizeDigits(c.phoneNormalized)
      return p1 === currentDigits || p2 === currentDigits || c.phone === phone || c.phoneNormalized === phone
    })
  }, [convList, phone, currentDigits])

  const prevConv = currentIndex > 0 ? convList[currentIndex - 1] : null
  const nextConv = currentIndex >= 0 && currentIndex < convList.length - 1 ? convList[currentIndex + 1] : null

  /* The team's second number has no 24-hour window: once the main number's has
     closed (or they wrote to the second), a chat sends from it by default,
     unless Settings says only by hand. A choice made here holds for this chat. */
  const { data: second } = useSecondLine()
  const secondReady = isSecondReady(second)
  const conv = currentIndex >= 0 ? convList[currentIndex] : null
  const wroteOnSecond = Boolean(conv?.lastInboundAt && conv.lastMainInboundAt !== undefined && conv.lastInboundAt !== conv.lastMainInboundAt)
  const mainWindowClosed = (() => {
    if (!conv) return false
    const last = conv.lastMainInboundAt !== undefined ? conv.lastMainInboundAt : conv.lastInboundAt
    return !last || new Date(last).getTime() + 24 * 3600_000 < Date.now()
  })()
  const defaultLine: 'main' | 'second' = secondReady && (wroteOnSecond || (second?.followUp === 'closed' && mainWindowClosed)) ? 'second' : 'main'
  const [lineChoice, setLineChoice] = useState<{ phone: string; line: 'main' | 'second' } | null>(null)
  const line = lineChoice && lineChoice.phone === phone ? lineChoice.line : defaultLine
  const onSecond = line === 'second' && secondReady

  const prevName = prevConv ? getConvDisplayName(prevConv) : ''
  const nextName = nextConv ? getConvDisplayName(nextConv) : ''

  const goToPrevChat = () => {
    if (!prevConv) return
    const target = getConvParams(prevConv)
    router.replace({ pathname: '/whatsapp/[phone]', params: target })
  }

  const goToNextChat = () => {
    if (!nextConv) return
    const target = getConvParams(nextConv)
    router.replace({ pathname: '/whatsapp/[phone]', params: target })
  }

  const panX = useRef(new Animated.Value(0)).current
  const [swipeDir, setSwipeDir] = useState<'prev' | 'next' | null>(null)

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        // Capture horizontal swipe when moving sideways more than vertically
        return (
          Math.abs(gestureState.dx) > 16 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5
        )
      },
      onPanResponderMove: (_, gestureState) => {
        panX.setValue(gestureState.dx)
        if (gestureState.dx > 25 && prevConv) {
          setSwipeDir('prev')
        } else if (gestureState.dx < -25 && nextConv) {
          setSwipeDir('next')
        } else {
          setSwipeDir(null)
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > SWIPE_NAV_THRESHOLD && prevConv) {
          // Swiped Right -> Go to Previous Chat
          Animated.timing(panX, {
            toValue: SCREEN_WIDTH,
            duration: 160,
            useNativeDriver: true,
          }).start(() => {
            panX.setValue(0)
            setSwipeDir(null)
            goToPrevChat()
          })
        } else if (gestureState.dx < -SWIPE_NAV_THRESHOLD && nextConv) {
          // Swiped Left -> Go to Next Chat
          Animated.timing(panX, {
            toValue: -SCREEN_WIDTH,
            duration: 160,
            useNativeDriver: true,
          }).start(() => {
            panX.setValue(0)
            setSwipeDir(null)
            goToNextChat()
          })
        } else {
          // Reset
          Animated.spring(panX, {
            toValue: 0,
            friction: 7,
            tension: 40,
            useNativeDriver: true,
          }).start(() => {
            setSwipeDir(null)
          })
        }
      },
    })
  ).current

  useEffect(() => {
    if (!phone || messages.length === 0) return
    // Newest first: messages[0] is the latest one.
    markSeen(phone, messages[0].occurredAt)
  }, [phone, messages])

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['wa-messages', phone] })

  // Claude reads this conversation, the lead's details and the real price
  // sheet, and the draft lands in the message box — the rep edits and sends.
  const draftReply = useMutation({
    mutationFn: () => leadApi.suggestMessage(leadId!),
    onSuccess: (message) => { setDraft(message); setSendErr('') },
    onError: (e) => setSendErr(apiError(e)),
  })

  const sendText = useMutation({
    mutationFn: (body: string) => onSecond
      ? withColdConfirm((ok) => whatsappApi.send(phone, body, { second: true, confirmCold: ok }))
      : whatsappApi.send(phone, body),
    onSuccess: () => { setDraft(''); setSendErr(''); invalidate(); clearFollowUpIfDue(); autoMarkContactAttempted() },
    onError: (e) => setSendErr(apiError(e)),
  })

  const sendMedia = useMutation({
    mutationFn: (payload: PendingMedia & { caption: string }) => {
      setUploadPct(0)
      return onSecond
        ? withColdConfirm((ok) => whatsappApi.sendMedia(phone, payload, payload.caption, setUploadPct, { second: true, confirmCold: ok }))
        : whatsappApi.sendMedia(phone, payload, payload.caption, setUploadPct)
    },
    onSuccess: () => { setDraft(''); setPendingMedia(null); setUploadPct(null); setSendErr(''); invalidate(); clearFollowUpIfDue(); autoMarkContactAttempted() },
    onError: (e) => { setUploadPct(null); setSendErr(apiError(e)) },
  })

  const sendQuickReply = useMutation({
    // Text quick replies can go from the second number; a location or media
    // one is the main number's, as the server only sends those from there.
    mutationFn: (t: MessageTemplate) => onSecond && !t.mediaKind && t.whatsappBody
      ? withColdConfirm((ok) => whatsappApi.send(phone, t.whatsappBody, { second: true, confirmCold: ok }))
      : whatsappApi.sendQuickReply(phone, t._id),
    onSuccess: () => { invalidate(); clearFollowUpIfDue(); autoMarkContactAttempted() },
    onError: (e) => setSendErr(apiError(e)),
  })

  const sendDocument = useMutation({
    mutationFn: (d: { kind: 'quote' | 'contract'; id: string }) => whatsappApi.sendDocument(phone, d.kind, d.id),
    onSuccess: (_r, d) => {
      setSendErr(''); invalidate(); clearFollowUpIfDue(); autoMarkContactAttempted()
      if (d.kind === 'quote') queryClient.invalidateQueries({ queryKey: ['quotes'] })
    },
    onError: (e) => setSendErr(apiError(e)),
  })

  const deleteMessage = useMutation({
    mutationFn: (id: string) => whatsappApi.deleteMessage(id),
    onSuccess: invalidate,
    onError: (e) => notify('Could not delete', apiError(e)),
  })
  const confirmDeleteMessage = useCallback((id: string) => {
    confirmAction(
      'Delete this message?',
      'WhatsApp gives businesses no way to unsend a message — the customer will still have it on their phone. This only removes it from our own record.',
      'Delete',
      () => deleteMessage.mutate(id),
      { destructive: true },
    )
  }, [deleteMessage])

  const sending = sendText.isPending || sendMedia.isPending || sendDocument.isPending
  const hasMoreHistory = !reachedStart && messages.length > 0

  const loadMoreHistory = useCallback(async () => {
    if (!hasMoreHistory || loadingMore) return
    const oldest = messages[messages.length - 1]
    setLoadingMore(true)
    try {
      const older = await whatsappApi.messagesBefore(phone, oldest._id, 60)
      if (older.length < 60) setReachedStart(true)
      queryClient.setQueryData<WhatsAppMsg[]>(['wa-messages', phone], (cur) => mergeMessages(cur, older, Infinity))
    } catch {
      // Scrolling up again will retry.
    } finally {
      setLoadingMore(false)
    }
  }, [hasMoreHistory, loadingMore, messages, phone, queryClient])

  const renderMessageItem = useCallback(
    ({ item }: { item: WhatsAppMsg }) => <MemoizedMessageBubble msg={item} onDelete={confirmDeleteMessage} />,
    [confirmDeleteMessage]
  )

  function handleSend() {
    if (sending) return
    if (pendingMedia) {
      sendMedia.mutate({ ...pendingMedia, caption: draft.trim() })
      return
    }
    const body = draft.trim()
    if (!body) return
    sendText.mutate(body)
  }

  /* Voice notes, as in WhatsApp: hold the mic and talk, let go to send, slide
     left to cancel, slide up to lock it on (then tap send). A quick tap only
     shows a hint. */
  type RecMode = 'idle' | 'holding' | 'locked'
  const [recMode, setRecMode] = useState<RecMode>('idle')
  const [willCancel, setWillCancel] = useState(false)
  const [micHint, setMicHint] = useState(false)
  const holding = useRef(false)
  const recModeRef = useRef<RecMode>('idle')
  const holdStart = useRef(0)
  const cancelRef = useRef(false)
  const setMode = (m: RecMode) => { recModeRef.current = m; setRecMode(m) }

  async function beginHold() {
    const have = await getRecordingPermissionsAsync()
    if (!have.granted) {
      // First time: the system asks; the rep holds again once it is allowed.
      const asked = await requestRecordingPermissionsAsync()
      if (!asked.granted) notify('Microphone access needed', 'Allow microphone access to record a voice message.')
      holding.current = false
      return
    }
    setMode('holding')
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      // Let go while it was getting ready: nothing to record.
      if (!holding.current && recModeRef.current !== 'locked') { setMode('idle'); return }
      recorder.record()
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    } catch {
      setMode('idle')
    }
  }

  async function finishRecording(send: boolean) {
    setMode('idle'); setWillCancel(false)
    try { await recorder.stop() } catch { /* never started */ }
    // Back to playback mode, or iOS keeps routing sound to the earpiece.
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {})
    const uri = recorder.uri
    if (send && uri) {
      // Sent at once, like WhatsApp — no extra tap.
      sendMedia.mutate({ uri, name: `voice-${Date.now()}.${VOICE_FILE.ext}`, mimeType: VOICE_FILE.mimeType, kind: 'audio', caption: '' })
    }
  }

  const micGesture = useRef({ grant: () => {}, move: (_dx: number, _dy: number) => {}, release: () => {} })
  micGesture.current = {
    grant: () => {
      holding.current = true; cancelRef.current = false; holdStart.current = Date.now()
      setMicHint(false)
      beginHold()
    },
    move: (dx, dy) => {
      if (recModeRef.current !== 'holding') return
      if (dy < -70) { holding.current = false; setMode('locked'); setWillCancel(false); Haptics.selectionAsync().catch(() => {}); return }
      const cancel = dx < -90
      if (cancel !== cancelRef.current) { cancelRef.current = cancel; setWillCancel(cancel) }
    },
    release: () => {
      const wasHolding = holding.current
      holding.current = false
      if (!wasHolding || recModeRef.current !== 'holding') return
      const quick = Date.now() - holdStart.current < 700
      if (quick) { setMicHint(true); setTimeout(() => setMicHint(false), 2500) }
      finishRecording(!quick && !cancelRef.current)
    },
  }
  const micResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Nothing else (the chat's swipe-to-switch) may take the gesture over.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => micGesture.current.grant(),
      onPanResponderMove: (_, g) => micGesture.current.move(g.dx, g.dy),
      onPanResponderRelease: () => micGesture.current.release(),
      onPanResponderTerminate: () => { cancelRef.current = true; micGesture.current.release() },
    })
  ).current

  /* Re-encoded on the phone to fit WhatsApp's 16 MB; the original is far larger
     than the API's proxy lets through. */
  async function prepareVideo(uri: string, durationMs?: number | null) {
    setSendErr('')
    setPrepPct(0)
    try {
      const small = await compressForWhatsApp(uri, durationMs, setPrepPct)
      setPendingMedia({ uri: small, name: `video-${Date.now()}.mp4`, mimeType: 'video/mp4', kind: 'video' })
    } catch (e) {
      setSendErr(e instanceof Error ? e.message : 'This video could not be prepared.')
    } finally {
      setPrepPct(null)
    }
  }

  async function launchPicker(source: 'library' | 'camera') {
    const recording = source === 'camera'
    const perm = recording
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { if (recording) notify('Camera access needed', 'Allow camera access to record a video.'); return }

    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images', 'videos'], quality: 0.8, videoMaxDuration: 120 }
    const result = recording ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts)
    if (result.canceled || !result.assets?.[0]) return

    const asset = result.assets[0]
    const kind: 'image' | 'video' = asset.type === 'video' ? 'video' : 'image'
    if (kind === 'video') { await prepareVideo(asset.uri, asset.duration); return }
    setPendingMedia({
      uri: asset.uri,
      name: asset.fileName || `upload-${Date.now()}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
      kind,
    })
  }

  async function pickDocument() {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false })
    if (result.canceled || !result.assets?.[0]) return
    const asset = result.assets[0]
    setPendingMedia({ uri: asset.uri, name: asset.name || `file-${Date.now()}`, mimeType: asset.mimeType || 'application/octet-stream', kind: 'document' })
  }

  function onAttach(choice: AttachChoice) {
    // Opening a picker straight from a closing Modal can be swallowed on iOS,
    // so each waits for the sheet's slide-out.
    const later = (fn: () => void) => setTimeout(fn, Platform.OS === 'ios' ? 350 : 0)
    if (choice === 'photos') later(() => launchPicker('library'))
    else if (choice === 'camera') later(() => launchPicker('camera'))
    else if (choice === 'video') later(() => setVideoOpen(true))
    else if (choice === 'document') later(pickDocument)
    else if (choice === 'location') setLocationsOpen(true)
    else if (choice === 'crm') setDocsOpen(true)
    else if (choice === 'quick') setQuickRepliesOpen(true)
  }

  const meta = lead ? statusMeta(lead.status) : null

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={{ backgroundColor: COLORS.purple600 }}>
        <SafeAreaView edges={['top']}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 }}>
            <PressableScale
              onPress={() => {
                if (router.canGoBack()) {
                  router.back()
                } else {
                  router.replace('/whatsapp')
                }
              }}
              style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="chevron-back" size={18} color="#fff" />
            </PressableScale>
            {/* Tap the name for their profile: lead, tenancy, calls and notes alongside this chat. */}
            <PressableScale
              onPress={() => router.push({ pathname: '/person', params: { phone: phone || '', leadId: leadId || '' } })}
              style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: FONTS.display, fontSize: 15, color: '#fff' }}>{(name || phone || '?').slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: '#fff' }}>{name || phone}</Text>
                <Text numberOfLines={1} style={{ marginTop: 1, fontFamily: FONTS.body, fontSize: 11, color: 'rgba(255,255,255,0.8)', fontVariant: ['tabular-nums'] }}>{phone} · Profile ›</Text>
              </View>
            </PressableScale>
            <PressableScale onPress={() => Linking.openURL(`tel:${phone}`)} style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="call-outline" size={16} color="#fff" />
            </PressableScale>
            {!!leadId && (
              <PressableScale onPress={() => setScoreOpen(true)} style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="sparkles" size={16} color="#fff" />
              </PressableScale>
            )}
          </View>

          {/* Swipe / Next-Prev Chat Quick Bar */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(0,0,0,0.18)', paddingHorizontal: 12, paddingVertical: 5, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)' }}>
            <PressableScale
              disabled={!prevConv}
              onPress={goToPrevChat}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 8, backgroundColor: prevConv ? 'rgba(255,255,255,0.15)' : 'transparent', opacity: prevConv ? 1 : 0.4 }}
            >
              <Ionicons name="chevron-back" size={14} color="#fff" />
              <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyMedium, fontSize: 11, color: '#fff', maxWidth: 90 }}>
                {prevConv ? prevName : 'First chat'}
              </Text>
            </PressableScale>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons name="swap-horizontal" size={12} color="rgba(255,255,255,0.7)" />
              <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 10.5, color: 'rgba(255,255,255,0.85)' }}>
                {currentIndex >= 0 ? `${currentIndex + 1} of ${convList.length}` : 'Swipe to switch'}
              </Text>
            </View>

            <PressableScale
              disabled={!nextConv}
              onPress={goToNextChat}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 8, backgroundColor: nextConv ? 'rgba(255,255,255,0.15)' : 'transparent', opacity: nextConv ? 1 : 0.4 }}
            >
              <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyMedium, fontSize: 11, color: '#fff', maxWidth: 90 }}>
                {nextConv ? nextName : 'Last chat'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#fff" />
            </PressableScale>
          </View>
        </SafeAreaView>
      </View>

      {!!leadId && lead && meta && (
        <View style={{ width: '100%', gap: 8, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingHorizontal: 12, paddingVertical: 9 }}>
          <View style={{ width: '100%', flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <PressableScale
              onPress={() => setStatusOpen(true)}
              style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 13, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11 }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: meta.dot }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, letterSpacing: 0.3, textTransform: 'uppercase', color: COLORS.ink4 }}>Status</Text>
                <Text numberOfLines={1} style={{ marginTop: 1, fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.ink }}>{meta.label}</Text>
              </View>
            </PressableScale>
            <PressableScale
              onPress={() => setFollowUpOpen(true)}
              style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 13, borderWidth: 1, borderColor: COLORS.purple200, backgroundColor: COLORS.purple50, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9 }}
            >
              <Ionicons name="calendar-outline" size={15} color={COLORS.purple600} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, letterSpacing: 0.3, textTransform: 'uppercase', color: COLORS.purple400 }}>Follow-up</Text>
                <Text numberOfLines={1} style={{ marginTop: 1, fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>
                  {lead.followUpAt ? new Date(lead.followUpAt).toLocaleDateString([], { day: 'numeric', month: 'short' }) : 'Set date'}
                </Text>
              </View>
            </PressableScale>
            {/* A visit is booked straight from here, with the day and time agreed
                in the chat — not only by way of a status change. */}
            <PressableScale
              onPress={() => setSiteVisitOpen(true)}
              style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 13, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9 }}
            >
              <Ionicons name="location-outline" size={15} color={COLORS.ink3} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, letterSpacing: 0.3, textTransform: 'uppercase', color: COLORS.ink4 }}>Visit</Text>
                <Text numberOfLines={1} style={{ marginTop: 1, fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.ink }}>
                  {lead.siteVisitAt && new Date(lead.siteVisitAt).getTime() > openedAt - 86400_000
                    ? new Date(lead.siteVisitAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
                    : 'Book'}
                </Text>
              </View>
            </PressableScale>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PressableScale
              onPress={() => setUnitSizeOpen(true)}
              style={{ flex: 1, minWidth: 0, height: 38, borderRadius: 13, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11 }}
            >
              <Ionicons name="cube-outline" size={15} color={COLORS.ink3} />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, letterSpacing: 0.5, textTransform: 'uppercase', color: COLORS.ink4 }}>Unit</Text>
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: COLORS.ink }}>
                {lead.storageSizeValue > 0
                  ? `${lead.storageSizeValue} sqft · ${lead.durationValue} ${lead.durationUnit}${lead.durationValue === 1 ? '' : 's'}`
                  : 'Not set — tap to add'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={COLORS.faint} />
            </PressableScale>
            <PressableScale
              onPress={() => router.push({ pathname: '/book', params: { leadId: lead._id } })}
              style={{ height: 38, borderRadius: 13, backgroundColor: COLORS.brand, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14 }}
            >
              <Ionicons name="document-text-outline" size={15} color="#fff" />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: '#fff' }}>Quote</Text>
            </PressableScale>
          </View>
          {isAdmin && (
            <PressableScale
              onPress={() => setOwnerOpen(true)}
              style={{ height: 38, borderRadius: 13, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11 }}
            >
              <Ionicons name="person-outline" size={15} color={COLORS.ink3} />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, letterSpacing: 0.5, textTransform: 'uppercase', color: COLORS.ink4 }}>Owner</Text>
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: COLORS.ink }}>
                {lead.owner?.name || 'Unassigned — tap to assign'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={COLORS.faint} />
            </PressableScale>
          )}
        </View>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#F6F0E4' }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
      >
        <Animated.View
          {...panResponder.panHandlers}
          style={{ flex: 1, transform: [{ translateX: panX }] }}
        >
          {/* Visual Swipe Direction Prompts */}
          {swipeDir === 'prev' && prevConv && (
            <View style={{ position: 'absolute', top: 12, left: 16, zIndex: 10, backgroundColor: COLORS.success, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, elevation: 4 }}>
              <Ionicons name="arrow-back" size={14} color="#fff" />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: '#fff' }}>Previous: {prevName}</Text>
            </View>
          )}

          {swipeDir === 'next' && nextConv && (
            <View style={{ position: 'absolute', top: 12, right: 16, zIndex: 10, backgroundColor: COLORS.purple600, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, elevation: 4 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: '#fff' }}>Next: {nextName}</Text>
              <Ionicons name="arrow-forward" size={14} color="#fff" />
            </View>
          )}

          {isLoading && messages.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={COLORS.brand} />
            </View>
          ) : (
            <FlatList
              // The server already returns newest-first (occurredAt: -1), which
              // is exactly what an inverted list wants — data[0] renders at the
              // bottom (what you see on open), data[last] at the top (oldest,
              // reached by scrolling up). Reversing it here was flipping that:
              // the customer's first message rendered at the bottom instead of
              // the top.
              data={messages}
              keyExtractor={(m) => m._id}
              inverted
              contentContainerStyle={{ padding: 12, gap: 8 }}
              initialNumToRender={15}
              maxToRenderPerBatch={10}
              windowSize={5}
              removeClippedSubviews={true}
              renderItem={renderMessageItem}
              // Inverted flips "end" to mean the far side of the data array —
              // data[last] is the oldest message and renders at the visual
              // top, so reaching it is exactly "scrolled up for history".
              onEndReached={loadMoreHistory}
              onEndReachedThreshold={0.4}
              ListFooterComponent={
                loadingMore ? (
                  <ActivityIndicator style={{ paddingVertical: 12 }} color={COLORS.brand} />
                ) : null
              }
            />
          )}
        </Animated.View>

        {!!sendErr && (
          <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.bad, paddingHorizontal: 16, paddingTop: 4 }}>{sendErr}</Text>
        )}

        {!secondReady && second?.enabled && mainWindowClosed && (
          <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.muted, paddingHorizontal: 16, paddingTop: 6 }}>
            {second.status === 'starting'
              ? 'The second number is reconnecting — it can send this follow-up in a minute.'
              : 'The second number is disconnected, so this chat can only get a template. An admin can link it again in Settings on the web.'}
          </Text>
        )}

        {secondReady && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8 }}>
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink3 }}>Send from</Text>
            <View style={{ flexDirection: 'row', borderRadius: 999, padding: 2, backgroundColor: 'rgba(20,8,31,0.07)' }}>
              {(['main', 'second'] as const).map((l) => (
                <Pressable
                  key={l}
                  onPress={() => setLineChoice({ phone, line: l })}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: line === l }}
                  style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: line === l ? (l === 'second' ? '#5B2BC9' : '#14081F') : 'transparent' }}
                >
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: line === l ? '#fff' : COLORS.ink3 }}>
                    {l === 'main' ? 'Main number' : 'Second number'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {prepPct != null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8 }}>
            <ActivityIndicator size="small" color={COLORS.brand} />
            <Text style={{ flex: 1, fontFamily: FONTS.body, fontSize: 12, color: COLORS.muted }}>Preparing video… {prepPct}%</Text>
          </View>
        )}

        {pendingMedia && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 8 }}>
            {pendingMedia.kind === 'image' ? (
              <Image source={{ uri: pendingMedia.uri }} style={{ width: 48, height: 48, borderRadius: 8 }} />
            ) : (
              <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: 'rgba(31,31,31,0.08)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={pendingMedia.kind === 'audio' ? 'mic' : pendingMedia.kind === 'document' ? 'document-outline' : 'videocam'} size={20} color={COLORS.brandDark} />
              </View>
            )}
            <Text style={{ flex: 1, fontFamily: FONTS.body, fontSize: 12, color: COLORS.muted }}>
              {uploadPct != null
                ? `Uploading… ${uploadPct}%`
                : pendingMedia.kind === 'audio' ? 'Voice message ready to send'
                  : pendingMedia.kind === 'document' ? `${pendingMedia.name} — add a caption or send as-is`
                    : 'Ready to send — add a caption or send as-is'}
            </Text>
            {uploadPct == null && (
              <Pressable onPress={() => setPendingMedia(null)} hitSlop={8}>
                <Ionicons name="close-circle" size={20} color={COLORS.faint} />
              </Pressable>
            )}
          </View>
        )}

        {micHint && (
          <Text style={{ textAlign: 'center', fontFamily: FONTS.bodyMedium, fontSize: 12, color: COLORS.muted, paddingTop: 6 }}>
            Hold the mic to record, release to send
          </Text>
        )}
        <View style={{ flexDirection: 'row', alignItems: recMode === 'idle' ? 'flex-end' : 'center', gap: 8, padding: 12 }}>
          {recMode !== 'idle' ? (
            <>
              {recMode === 'locked' && (
                <PressableScale
                  onPress={() => finishRecording(false)}
                  accessibilityLabel="Discard recording"
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="trash-outline" size={19} color={COLORS.bad} />
                </PressableScale>
              )}
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, backgroundColor: '#fff', borderRadius: 22, paddingHorizontal: 16 }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.bad }} />
                <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 14, color: COLORS.ink, fontVariant: ['tabular-nums'] }}>
                  {formatRecordingTime(recorderState.durationMillis)}
                </Text>
                <Text numberOfLines={1} style={{ flex: 1, textAlign: 'right', fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: willCancel ? COLORS.bad : COLORS.faint }}>
                  {recMode === 'locked' ? 'Recording…' : willCancel ? 'Release to cancel' : '‹ Slide to cancel   ↑ Lock'}
                </Text>
              </View>
            </>
          ) : (
            <>
              <PressableScale
                onPress={() => setAttachOpen(true)}
                disabled={sending || prepPct != null}
                accessibilityLabel="Attach"
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="add" size={22} color={COLORS.brand} />
              </PressableScale>
              {!!leadId && (
                <PressableScale
                  onPress={() => draftReply.mutate()}
                  disabled={sending || draftReply.isPending}
                  accessibilityLabel="Draft a reply with AI"
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}
                >
                  {draftReply.isPending
                    ? <ActivityIndicator size="small" color={COLORS.brand} />
                    : <Ionicons name="sparkles" size={18} color={COLORS.brand} />}
                </PressableScale>
              )}
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={pendingMedia ? 'Add a caption…' : 'Message'}
                placeholderTextColor={COLORS.faint}
                multiline
                style={{
                  flex: 1, maxHeight: 100, backgroundColor: '#fff', borderRadius: 20,
                  paddingHorizontal: 16, paddingVertical: 10, fontFamily: FONTS.body, fontSize: 14.5, color: COLORS.ink,
                }}
              />
            </>
          )}
          {recMode === 'locked' ? (
            <PressableScale
              onPress={() => finishRecording(true)}
              accessibilityLabel="Send voice message"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.brand, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="send" size={18} color="#fff" />
            </PressableScale>
          ) : !draft.trim() && !pendingMedia ? (
            // Same element while held, so the finger never loses it.
            <View
              {...micResponder.panHandlers}
              accessibilityRole="button"
              accessibilityLabel="Hold to record a voice message"
              style={{
                width: 40, height: 40, borderRadius: 20, backgroundColor: sending ? COLORS.faint : COLORS.brand, alignItems: 'center', justifyContent: 'center',
                transform: [{ scale: recMode === 'holding' ? 1.5 : 1 }],
              }}
              pointerEvents={sending ? 'none' : 'auto'}
            >
              <Ionicons name="mic" size={19} color="#fff" />
            </View>
          ) : (
            <PressableScale
              onPress={handleSend}
              disabled={sending || (!draft.trim() && !pendingMedia)}
              style={{
                width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
                backgroundColor: sending || (!draft.trim() && !pendingMedia) ? COLORS.faint : COLORS.brand,
              }}
            >
              {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={17} color="#fff" />}
            </PressableScale>
          )}
        </View>
      </KeyboardAvoidingView>

      <VideoRecorder
        visible={videoOpen}
        onClose={() => setVideoOpen(false)}
        onRecorded={(uri, ms) => { setVideoOpen(false); prepareVideo(uri, ms) }}
      />
      <AttachSheet
        visible={attachOpen}
        hide={Platform.OS === 'web' ? ['camera', 'video'] : undefined}
        onPick={onAttach}
        onClose={() => setAttachOpen(false)}
      />
      <QuickRepliesSheet
        visible={quickRepliesOpen}
        onSelect={(t: MessageTemplate) => sendQuickReply.mutate(t)}
        onClose={() => setQuickRepliesOpen(false)}
      />
      <QuickRepliesSheet
        visible={locationsOpen}
        locationsOnly
        onSelect={(t: MessageTemplate) => sendQuickReply.mutate(t)}
        onClose={() => setLocationsOpen(false)}
      />
      <CrmDocsSheet
        visible={docsOpen}
        phone={phone}
        onClose={() => setDocsOpen(false)}
        onSelect={(kind, d) => confirmAction(
          `Send ${d.number} to ${name || phone}?`,
          kind === 'quote'
            ? 'The quote goes to the customer on WhatsApp as a PDF, and is marked Sent.'
            : 'The contract goes to the customer on WhatsApp as a PDF.',
          'Send',
          () => sendDocument.mutate({ kind, id: d._id }),
        )}
      />

      {!!leadId && (
        <>
          <ScoreSheet leadId={leadId} leadName={name || phone} visible={scoreOpen} onClose={() => setScoreOpen(false)} />
          <PickerSheet
            visible={statusOpen}
            title="Change status"
            options={LEAD_STATUS_FLOW}
            selected={lead?.status}
            onSelect={(s) => {
              // Contacted is the one change worth a note — captured before
              // the status actually changes, both folded into one request.
              if (s === 'contacted') { setContactedNoteOpen(true); return }
              if (s === 'lost') { setLostOpen(true); return }
              changeStatus.mutate({ status: s })
            }}
            onClose={() => setStatusOpen(false)}
          />
          <LostReasonSheet
            visible={lostOpen}
            leadId={leadId}
            onSelect={(reason) => markLost.mutate(reason)}
            onClose={() => setLostOpen(false)}
          />
          <FollowUpSheet
            visible={followUpOpen}
            current={lead?.followUpAt}
            onSchedule={(iso) => { scheduleFollowUp.mutate(iso); setFollowUpOpen(false) }}
            onClose={() => setFollowUpOpen(false)}
          />
          <FollowUpSheet
            visible={siteVisitOpen}
            title="Schedule site visit"
            current={lead?.siteVisitAt}
            onSchedule={(iso) => { scheduleSiteVisit.mutate(iso); setSiteVisitOpen(false) }}
            onClose={() => setSiteVisitOpen(false)}
          />
          <ContactedNoteSheet
            visible={contactedNoteOpen}
            onSave={(note) => finishContacted(note, false)}
            onScheduleVisit={(note) => finishContacted(note, true)}
            onClose={() => setContactedNoteOpen(false)}
          />
          {!!lead && (
            <UnitSizeSheet
              visible={unitSizeOpen}
              storageSizeValue={lead.storageSizeValue}
              durationValue={lead.durationValue}
              durationUnit={lead.durationUnit}
              onSave={(v) => updateUnitSize.mutate(v)}
              onClose={() => setUnitSizeOpen(false)}
            />
          )}
          {isAdmin && (
            <PickerSheet
              visible={ownerOpen}
              title="Assign to"
              options={[{ value: '', label: 'Unassigned' }, ...reps.map((u) => ({ value: u._id, label: u.name || u.email }))]}
              selected={lead?.owner?._id ?? ''}
              onSelect={(v) => reassign.mutate(v || null)}
              onClose={() => setOwnerOpen(false)}
            />
          )}
        </>
      )}
    </>
  )
}

const MemoizedMessageBubble = memo(function MessageBubble({ msg, onDelete }: { msg: WhatsAppMsg; onDelete: (id: string) => void }) {
  const outbound = msg.direction === 'outbound'
  // Deleting only ever applies to a message we sent, and only once — Meta
  // gives no unsend, so there's nothing left to delete a second time.
  const deletable = outbound && !msg.deletedAt
  return (
    <View style={{ alignItems: outbound ? 'flex-end' : 'flex-start' }}>
      <Pressable
        onLongPress={deletable ? () => onDelete(msg._id) : undefined}
        style={{
          maxWidth: '80%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8,
          backgroundColor: outbound ? '#D9FDD3' : '#fff',
          borderBottomRightRadius: outbound ? 4 : 14,
          borderBottomLeftRadius: outbound ? 14 : 4,
        }}
      >
        {msg.deletedAt ? (
          <Text style={{ fontFamily: FONTS.body, fontSize: 13, fontStyle: 'italic', color: COLORS.faint }}>This message was deleted</Text>
        ) : msg.media ? (
          <Attachment messageId={msg.messageId} media={msg.media} onLongPress={deletable ? () => onDelete(msg._id) : undefined} />
        ) : (
          <MessageText text={msg.text} onLongPress={deletable ? () => onDelete(msg._id) : undefined} />
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 6, marginTop: 3 }}>
          {msg.line === 'second' && (
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, color: '#5B2BC9', backgroundColor: 'rgba(91,43,201,0.10)', borderRadius: 4, paddingHorizontal: 4 }}>2nd number</Text>
          )}
          <Text style={{ fontFamily: FONTS.body, fontSize: 10.5, color: COLORS.faint }}>{bubbleTime(msg.occurredAt)}</Text>
        </View>
      </Pressable>
    </View>
  )
})
