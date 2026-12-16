import { useQuery } from '@tanstack/react-query'
import { whatsappApi } from './whatsapp'

/**
 * The Inbox tab's badge: chats waiting for this rep's reply, the same number
 * the web console's "waiting" owner tab is built from. Follow-ups are no
 * longer counted, since the Inbox no longer lists them.
 */
export function useNotifications() {
  const { data: wa } = useQuery({
    queryKey: ['notif-wa-waiting'],
    queryFn: () => whatsappApi.conversations({ owner: 'waiting', limit: 1 }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  const waiting = wa?.ownerCounts?.waiting ?? wa?.matched ?? 0
  return { count: waiting, waiting }
}
