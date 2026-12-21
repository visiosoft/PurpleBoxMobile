import { Alert, Platform } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { api } from './api'

/** The team's second WhatsApp number (server: /api/whatsapp/second). It has no
 *  24-hour window, so it can follow up a chat the main number can no longer reach. */
export type SecondLineStatus = {
  status: 'off' | 'starting' | 'needs_scan' | 'connected' | 'disconnected' | 'error'
  phone: string
  name: string
  enabled: boolean
  senders: 'all' | 'admins'
  /** 'closed' = the chat box switches to it once the main number's window has closed. */
  followUp: 'closed' | 'manual'
  canSend: boolean
}

export const secondLineApi = {
  status: () => api.get<SecondLineStatus>('/whatsapp/second/status').then((r) => r.data),
}

export function useSecondLine() {
  return useQuery({
    queryKey: ['wa-second-status'],
    queryFn: secondLineApi.status,
    staleTime: 30_000,
    refetchInterval: 60_000,
  })
}

/** Ready to send from: switched on, linked, and this user allowed. */
export const secondReady = (s?: SecondLineStatus) => Boolean(s?.enabled && s.status === 'connected' && s.canSend)

/** The second number asks before messaging someone who never wrote to us: the
 *  first try goes without the yes, and if the server says "cold" the rep is asked. */
export async function withColdConfirm<T>(go: (confirmCold: boolean) => Promise<T>): Promise<T> {
  try {
    return await go(false)
  } catch (e) {
    const data = (e as { response?: { data?: { coldContact?: boolean; error?: string } } }).response?.data
    if (data?.coldContact && (await askSendAnyway(data.error || 'They have never written to us. Send anyway?'))) return go(true)
    throw e
  }
}

function askSendAnyway(message: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message))
  return new Promise((resolve) => {
    Alert.alert('Message a new contact?', message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Send anyway', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
}
