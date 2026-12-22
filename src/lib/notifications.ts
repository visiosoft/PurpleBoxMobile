import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { whatsappApi } from './whatsapp'
import { leadApi } from './leads'
import { getSeenMap, isUnread, onSeenChange } from './seen'

/** Today in Dubai as YYYY-MM-DD, the form the leads list's date filter takes. */
function dubaiToday(): string {
  return new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10)
}

/**
 * The tab badges.
 *
 * Chat: chats with a new message, by the same rule as the chat list's Unread
 * filter — the customer wrote last, after this phone last opened the chat.
 * Leads: leads that came in today and are still at New.
 */
export function useNotifications() {
  const { data: wa } = useQuery({
    queryKey: ['notif-wa-unread'],
    queryFn: () => whatsappApi.conversations({ owner: 'all', limit: 100 }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  const [seenMap, setSeenMap] = useState<Record<string, string> | null>(null)
  useEffect(() => {
    let alive = true
    const read = () => getSeenMap().then((m) => { if (alive) setSeenMap(m) })
    read()
    const off = onSeenChange(read)
    return () => { alive = false; off() }
  }, [])

  const list = wa && !Array.isArray(wa) ? wa.list : (wa ?? [])
  const unread = seenMap
    ? list.filter((c) => !c.lastMessageMine && isUnread(seenMap, c.phoneNormalized, c.lastAt)).length
    : 0

  const { data: newLeads } = useQuery({
    queryKey: ['notif-new-leads', dubaiToday()],
    queryFn: () => leadApi.list({ status: 'new', from: dubaiToday(), to: dubaiToday(), limit: 1 }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  return { count: unread, unread, newLeads: newLeads?.total ?? 0 }
}
