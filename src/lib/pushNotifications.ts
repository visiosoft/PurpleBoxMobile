import * as Notifications from 'expo-notifications'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { api } from './api'
import { isActiveChat, samePhone } from './activeChat'

/**
 * Push notifications, via Expo — lead assignment, and every inbound WhatsApp
 * reply on a chat somebody already owns.
 *
 * A lead can land on a rep from three places on the server — a person
 * assigning it by hand, the distribution rules, or the SLA reassign clock —
 * and a reply arrives from one, the webhook. All four already funnel through
 * server/src/services/leadNotify.js, which is the single place that decides
 * a person needs to hear about something and builds the notice. This file
 * never needs to know which of those fired; it only ever reacts to the
 * notification shapes that module sends, keyed on `data.type`.
 *
 * Kept apart from src/lib/notifications.ts on purpose — that file is the
 * in-app badge for waiting chats and follow-ups, a client-side read of data
 * already on screen. This file is real OS push: permissions, tokens, and
 * what happens when a person taps one or the app receives one silently.
 */

export type LeadAssignedData = { type: 'lead_assigned'; phone: string; leadId: string; name: string }
export type LeadAssignedSummaryData = { type: 'lead_assigned_summary' }
export type LeadDismissData = { type: 'lead_assigned_dismiss'; leadId: string }
export type WhatsAppMessageData = { type: 'whatsapp_message'; phone: string; leadId: string; name: string }
export type PushData = LeadAssignedData | LeadAssignedSummaryData | LeadDismissData | WhatsAppMessageData | Record<string, unknown>

/**
 * Foreground behaviour. A rep with the app open is exactly who most needs to
 * notice a new lead — they are looking at their phone right now — so a
 * `lead_assigned` push still shows its banner and sound.
 *
 * The one exception is the silent "dismiss" push the server sends the moment
 * a rep replies to a lead on WhatsApp (services/leadNotify.js's
 * dismissAssignmentNotification): it carries no title or body on purpose and
 * exists only to update the badge and, where the OS allows it, remove the
 * original alert from the tray. Showing it as a banner of its own would be
 * exactly the "one more notification on top" the product ask says not to add.
 */
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request.content.data as PushData
    const silent = (data as LeadDismissData)?.type === 'lead_assigned_dismiss'
      // The rep is already reading this customer's chat: the message shows
      // up there, so no banner on top of it (as in WhatsApp).
      || ((data as WhatsAppMessageData)?.type === 'whatsapp_message' && isActiveChat((data as WhatsAppMessageData).phone))
    return {
      shouldShowAlert: !silent,
      shouldShowBanner: !silent,
      shouldShowList: !silent,
      shouldPlaySound: !silent,
      shouldSetBadge: true,
    }
  },
})

const IDENTIFIER_MAP_KEY = 'pb_lead_notification_ids'
// A lookup table, not a history — kept no bigger than the server's own
// "four or five, not more" badge cap (see MAX_ASSIGNMENT_BADGE in
// server/src/services/leadNotify.js), so it can never grow unbounded even if
// a dismiss push is dropped for some leads and their entries are never
// cleared out.
const MAX_TRACKED = 8

async function loadIdentifierMap(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(IDENTIFIER_MAP_KEY)
    return raw ? (JSON.parse(raw) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

async function saveIdentifierMap(map: Record<string, string>) {
  try {
    await AsyncStorage.setItem(IDENTIFIER_MAP_KEY, JSON.stringify(map))
  } catch {
    // Losing this map only degrades tray dismissal for whichever lead was
    // affected — the badge and every other bit of app state are always
    // corrected from the server on the next foreground, never from this.
  }
}

/** Remember which delivered notification belongs to which lead, so a later
 *  dismiss push can find and clear it. */
async function rememberNotification(leadId: string, identifier: string) {
  if (!leadId || !identifier) return
  const map = await loadIdentifierMap()
  map[leadId] = identifier
  const entries = Object.entries(map)
  await saveIdentifierMap(entries.length > MAX_TRACKED ? Object.fromEntries(entries.slice(-MAX_TRACKED)) : map)
}

/** Clear one lead's tray entry, best effort, and forget it either way. */
async function forgetAndDismiss(leadId: string) {
  if (!leadId) return
  const map = await loadIdentifierMap()
  const identifier = map[leadId]
  if (identifier) {
    await Notifications.dismissNotificationAsync(identifier).catch(() => { })
  }
  if (identifier !== undefined) {
    delete map[leadId]
    await saveIdentifierMap(map)
  }
}

/** The app's message tone: assets/message_tone.wav, bundled by app.json. */
const TONE = 'message_tone.wav'

/** Android notification channels. The server names them in each push
 *  (services/expoPush.js), but only to a phone that registered with
 *  `tone: true`, since an older app has no such channels. */
export const MESSAGES_CHANNEL = 'messages-tone'
export const LEADS_CHANNEL = 'leads-tone'

/**
 * One channel for new leads, one for customer messages, so a rep can tune
 * each from the phone's own settings. Safe to call on every launch; Android
 * keeps whatever the person changed.
 *
 * Android never changes the sound of a channel that exists: a new tone needs
 * new channel ids, here, in app.json and on the server.
 */
export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(LEADS_CHANNEL, {
    name: 'New leads',
    description: 'A new lead has been given to you.',
    importance: Notifications.AndroidImportance.HIGH,
    sound: TONE,
    vibrationPattern: [0, 200, 200, 200],
    lightColor: '#34A853',
  })
  await Notifications.setNotificationChannelAsync(MESSAGES_CHANNEL, {
    name: 'Messages',
    description: 'A customer wrote to you on WhatsApp, and other alerts.',
    importance: Notifications.AndroidImportance.HIGH,
    sound: TONE,
    vibrationPattern: [0, 150, 100, 150],
    lightColor: '#25D366',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    showBadge: true,
  })
  // The channels before the tone, so settings do not list each one twice.
  for (const old of ['lead-assignments', 'messages']) {
    await Notifications.deleteNotificationChannelAsync(old).catch(() => { })
  }
}

/** Where a tapped notification should take the rep. */
export type ChatTarget = { phone: string; name: string; leadId: string }

function chatTargetOf(data: PushData | undefined): ChatTarget | 'inbox' | null {
  const type = (data as { type?: string } | undefined)?.type
  if (type === 'lead_assigned' || type === 'whatsapp_message') {
    const d = data as LeadAssignedData | WhatsAppMessageData
    if (!d.phone) return 'inbox'
    return { phone: d.phone, name: d.name || '', leadId: d.leadId || '' }
  }
  if (type === 'lead_assigned_summary') return 'inbox'
  return null
}

/* A tap can be reported twice — once by the launch check below and once by
 * the response listener once it is attached — so each one is acted on once. */
const handledResponses = new Set<string>()
function firstTime(response: Notifications.NotificationResponse): boolean {
  const key = `${response.notification.request.identifier}:${response.actionIdentifier}`
  if (handledResponses.has(key)) return false
  handledResponses.add(key)
  return true
}

/**
 * The notification that started the app from closed, if any, and not yet
 * acted on. Read once the person is signed in, so the startup redirect to
 * the Inbox cannot win the race and leave them on the wrong screen.
 */
export async function takeLaunchTarget(): Promise<ChatTarget | 'inbox' | null> {
  if (Platform.OS === 'web') return null
  try {
    const response = await Notifications.getLastNotificationResponseAsync()
    if (!response || !firstTime(response)) return null
    return chatTargetOf(response.notification.request.content.data as PushData)
  } catch {
    return null
  }
}

/** Opening a chat clears that customer's notifications from the tray. */
export async function dismissChatNotifications(phone: string): Promise<void> {
  if (Platform.OS === 'web' || !phone) return
  try {
    const shown = await Notifications.getPresentedNotificationsAsync()
    await Promise.all(shown
      .filter((n) => samePhone((n.request.content.data as WhatsAppMessageData | undefined)?.phone, phone))
      .map((n) => Notifications.dismissNotificationAsync(n.request.identifier)))
  } catch {
    // Nothing to clear, or the OS refused — the rep can swipe it away.
  }
}

function projectId(): string | undefined {
  return (
    (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
    (Constants.easConfig?.projectId as string | undefined) ??
    '34bf79a9-ebe7-4245-a7bc-521baf6481c3'
  )
}

/**
 * Ask for permission and hand the server a token. Called once after login,
 * and safe to call again on every app launch — `registerExpoPushToken` on
 * the server is `$addToSet`, so a repeat call is free rather than growing
 * the user's token list.
 *
 * Does nothing on web: there is no Expo push service to register with there,
 * and `getExpoPushTokenAsync` would just throw.
 */
export async function registerForPushNotificationsAsync(): Promise<string | null> {
  if (Platform.OS === 'web') return null
  try {
    // First: Android 13+ only shows the permission prompt once a channel exists.
    await ensureNotificationChannels()
    const { status: existing } = await Notifications.getPermissionsAsync()
    let status = existing
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync()
      status = requested.status
    }
    if (status !== 'granted') {
      console.warn('[Push] Permission not granted, status:', status)
      return null
    }

    const pid = projectId()
    const { data: token } = await Notifications.getExpoPushTokenAsync(
      pid ? { projectId: pid } : undefined,
    )
    if (token) {
      console.log('[Push] Successfully obtained push token:', token)
      await api.post('/users/push-token', { token, tone: true }).catch((err) => {
        console.warn('[Push] Failed to save push token to server:', err)
      })
    }
    return token
  } catch (e) {
    console.warn('[Push] could not register for notifications:', e)
    return null
  }
}

/**
 * `expo-notifications` fires this when a device's push token rotates (a
 * fresh install, a restored backup, an OS-level reset). Re-sending it is the
 * whole fix — the server treats it as just another registration for the
 * same person.
 */
export function addTokenRefreshListener(): { remove: () => void } {
  return Notifications.addPushTokenListener(({ data: token }) => {
    api.post('/users/push-token', { token, tone: true }).catch(() => null)
  })
}

/** Sign-out: best effort, and never allowed to block the sign-out itself —
 *  a token that fails to unregister just means one more device keeps
 *  hearing about leads that are no longer this person's to answer, which
 *  self-corrects the moment somebody else registers the same phone. */
export async function unregisterCurrentPushToken(): Promise<void> {
  if (Platform.OS === 'web') return
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync(
      projectId() ? { projectId: projectId() } : undefined,
    )
    if (token) await api.post('/users/push-token/remove', { token }).catch(() => null)
  } catch {
    // Nothing registered yet, or permission was never granted — fine.
  }
}

type Router = { push: (opts: { pathname: string; params?: Record<string, string> }) => void }

export function openTarget(router: Router, target: ChatTarget | 'inbox') {
  if (target === 'inbox') router.push({ pathname: '/whatsapp' })
  else router.push({ pathname: '/whatsapp/[phone]', params: target })
}

/**
 * Wired once from the ROOT layout (app/_layout.tsx). Three things, all keyed
 * off `data.type`:
 *
 *   - a `lead_assigned` push arrives → remember its identifier against the
 *     lead, so a later dismiss push can find and clear it
 *   - a `lead_assigned_dismiss` push arrives → clear that tray entry and
 *     forget it, best effort
 *   - the person taps a notification → open the WhatsApp thread it names,
 *     with the exact param shape app/(tabs)/whatsapp/index.tsx's openChat()
 *     already uses, so the thread screen needs no special-casing for how it
 *     got there
 *
 * Returns a cleanup function for the same effect to return.
 */
export function wireNotificationListeners(router: Router): () => void {
  const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
    const data = notification.request.content.data as PushData
    if ((data as LeadAssignedData)?.type === 'lead_assigned') {
      rememberNotification((data as LeadAssignedData).leadId, notification.request.identifier)
    } else if ((data as LeadDismissData)?.type === 'lead_assigned_dismiss') {
      forgetAndDismiss((data as LeadDismissData).leadId)
    }
  })

  const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
    if (!firstTime(response)) return
    const target = chatTargetOf(response.notification.request.content.data as PushData)
    // Several leads collapsed into one reminder (services/leadAssignReminder.js)
    // has nowhere specific to go — it opens the Inbox list instead of guessing.
    if (target) openTarget(router, target)
  })

  return () => {
    receivedSub.remove()
    responseSub.remove()
  }
}

/**
 * Trigger an immediate test notification to verify OS sound, channel,
 * and banner presentation directly on device.
 */
export async function sendLocalTestNotification(): Promise<void> {
  if (Platform.OS === 'web') return
  try {
    await ensureNotificationChannels()

    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'New Lead Assigned',
        body: 'Lead assigned: Test Lead (+971 50 123 4567) - tap to chat',
        data: {
          type: 'lead_assigned',
          phone: '971501234567',
          name: 'Test Lead',
          leadId: '',
        },
        sound: TONE,
      },
      // Send immediately; Android takes the sound from the channel.
      trigger: Platform.OS === 'android' ? { channelId: LEADS_CHANNEL } : null,
    })
  } catch (err) {
    console.warn('[Push] Failed to send local test notification:', err)
  }
}

/**
 * The badge alone, refreshed independently of any push arriving. Called on
 * every app foreground so the icon is never stale even when the OS tray
 * itself could not be reached — the phone was off when a push was sent, a
 * silent dismiss push was throttled or dropped, or the notification arrived
 * while the app was force-quit. The server is the one place this count can
 * always be trusted, because GET /leads/assignment-badge reads it live
 * rather than from whatever the last push happened to say.
 */
export async function refreshBadgeFromServer(): Promise<void> {
  if (Platform.OS === 'web') return
  try {
    const { data } = await api.get<{ count: number }>('/leads/assignment-badge')
    await Notifications.setBadgeCountAsync(data?.count ?? 0)
  } catch {
    // A failed refresh leaves the last known badge as it was — safer than
    // zeroing it out on a network blip and hiding a real pending lead.
  }
}
