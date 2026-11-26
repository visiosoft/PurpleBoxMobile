import { useEffect, useMemo, useState, memo, useCallback } from 'react'
import { View, Text, TextInput, FlatList, SectionList, Pressable, ActivityIndicator, Linking } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter, useIsFocused } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { whatsappApi, type WhatsAppConversation } from '../../../src/lib/whatsapp'
import { leadApi, type FollowUpLeadRow } from '../../../src/lib/leads'
import { followUpTaskApi } from '../../../src/lib/tenants'
import { apiError } from '../../../src/lib/api'
import { getSeenMap, isUnread, markSeen } from '../../../src/lib/seen'
import { statusMeta, leadDisplayName } from '../../../src/lib/leadStatus'
import { COLORS, FONTS, RADII, SHADOWS, avatarStyle } from '../../../src/lib/theme'
import PressableScale from '../../../src/components/PressableScale'

/**
 * Messages & follow-ups.
 *
 * Messages: the latest WhatsApp chats, unread always on top, then newest.
 * "Unread" is per phone (src/lib/seen.ts): the customer wrote after this
 * phone last opened the chat.
 *
 * Follow-ups: leads' follow-ups and tenants' follow-up tasks together,
 * ordered by what matters right now — what is due (or overdue), the most
 * recently due first; then the rest of today; then the coming days.
 */

type Segment = 'messages' | 'followups'

function displayName(c: WhatsAppConversation): string {
  return c.displayName || c.lead?.fullName || c.customer?.fullName || c.phone
}

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

type FollowUpItem = {
  key: string
  kind: 'lead' | 'tenant'
  name: string
  phone: string
  dueAt: number
  leadId?: string
  contractId?: string
  status?: string
}

function dueText(at: number): { text: string; late: boolean } {
  const d = new Date(at)
  const now = Date.now()
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const sameDay = d.toDateString() === new Date().toDateString()
  if (at <= now) {
    const mins = Math.round((now - at) / 60000)
    const late = mins < 60 ? `${Math.max(1, mins)}m` : mins < 1440 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`
    return { text: `${sameDay ? `Today ${time}` : d.toLocaleDateString([], { day: 'numeric', month: 'short' })} · ${late} late`, late: true }
  }
  if (sameDay) return { text: `Today ${time}`, late: false }
  return { text: `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`, late: false }
}

/** Raw phone in the 971… form chats are filed under. */
function waNumber(raw: string): string {
  const d = (raw || '').replace(/\D/g, '')
  if (d.startsWith('00')) return d.slice(2)
  if (d.startsWith('0')) return `971${d.slice(1)}`
  return d
}

export default function InboxScreen() {
  const router = useRouter()
  const isFocused = useIsFocused()
  const [segment, setSegment] = useState<Segment>('messages')
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [seenMap, setSeenMap] = useState<Record<string, string>>({})
  const [refreshing, setRefreshing] = useState(false)
  // Re-sorts the follow-ups as the clock moves, not only when data arrives.
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => { getSeenMap().then(setSeenMap) }, [isFocused])
  useEffect(() => {
    if (!isFocused) return undefined
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [isFocused])

  const chats = useQuery({
    queryKey: ['wa-conversations', 'all', debouncedQ],
    queryFn: () => whatsappApi.conversations({ q: debouncedQ || undefined, limit: 100 }),
    refetchInterval: isFocused && segment === 'messages' ? 5_000 : false,
    refetchIntervalInBackground: false,
    staleTime: 15_000,
  })
  const leadFollowUps = useQuery({ queryKey: ['follow-ups'], queryFn: leadApi.followUps, staleTime: 30_000, refetchInterval: isFocused ? 60_000 : false })
  const tenantFollowUps = useQuery({ queryKey: ['followup-tasks'], queryFn: followUpTaskApi.open, staleTime: 30_000, refetchInterval: isFocused ? 60_000 : false })

  const unreadOf = useCallback(
    (c: WhatsAppConversation) => !c.lastMessageMine && isUnread(seenMap, c.phoneNormalized, c.lastAt),
    [seenMap],
  )
  const conversations = useMemo(() => {
    const list = [...(chats.data?.list ?? [])]
    return list.sort((a, b) => {
      const ua = unreadOf(a) ? 1 : 0
      const ub = unreadOf(b) ? 1 : 0
      if (ua !== ub) return ub - ua
      return new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime()
    })
  }, [chats.data, unreadOf])
  const unreadCount = useMemo(() => conversations.filter(unreadOf).length, [conversations, unreadOf])

  const followUpSections = useMemo(() => {
    const items: FollowUpItem[] = []
    const fu = leadFollowUps.data
    const rows: FollowUpLeadRow[] = [...(fu?.overdue ?? []), ...(fu?.today ?? []), ...(fu?.upcoming ?? [])]
    for (const r of rows) {
      if (!r.followUpAt) continue
      items.push({
        key: `lead-${r._id}`, kind: 'lead', name: leadDisplayName(r), phone: r.phoneNormalized || waNumber(r.phone),
        dueAt: new Date(r.followUpAt).getTime(), leadId: r._id, status: r.status,
      })
    }
    for (const t of tenantFollowUps.data ?? []) {
      if (t.leadType !== 'contract' || !t.leadId || !t.dueDate) continue
      items.push({
        key: `task-${t._id}`, kind: 'tenant', name: t.leadName || t.title.replace(/^Follow up:\s*/i, ''), phone: waNumber(t.leadPhone || ''),
        dueAt: new Date(t.dueDate).getTime(), contractId: t.leadId,
      })
    }
    const term = debouncedQ.toLowerCase()
    const shown = term ? items.filter((i) => i.name.toLowerCase().includes(term) || i.phone.includes(term)) : items
    const endOfToday = new Date(now)
    endOfToday.setHours(23, 59, 59, 999)
    const dueNow = shown.filter((i) => i.dueAt <= now).sort((a, b) => b.dueAt - a.dueAt)
    const laterToday = shown.filter((i) => i.dueAt > now && i.dueAt <= endOfToday.getTime()).sort((a, b) => a.dueAt - b.dueAt)
    const comingUp = shown.filter((i) => i.dueAt > endOfToday.getTime()).sort((a, b) => a.dueAt - b.dueAt)
    return [
      { title: `Due now · ${dueNow.length}`, data: dueNow },
      { title: `Later today · ${laterToday.length}`, data: laterToday },
      { title: `Coming up · ${comingUp.length}`, data: comingUp },
    ].filter((s) => s.data.length)
  }, [leadFollowUps.data, tenantFollowUps.data, debouncedQ, now])
  const dueNowCount = followUpSections.find((s) => s.title.startsWith('Due now'))?.data.length ?? 0

  const openChat = useCallback((c: WhatsAppConversation) => {
    markSeen(c.phoneNormalized, c.lastAt).then(() => setSeenMap((m) => ({ ...m, [c.phoneNormalized]: c.lastAt })))
    router.push({ pathname: '/whatsapp/[phone]', params: { phone: c.phoneNormalized, name: displayName(c), leadId: c.lead?._id ?? '' } })
  }, [router])

  const openFollowUp = useCallback((i: FollowUpItem) => {
    if (i.kind === 'lead' && i.leadId) router.push(`/leads/${i.leadId}`)
    else if (i.contractId) router.push(`/tenants/${i.contractId}`)
  }, [router])
  const chatFollowUp = useCallback((i: FollowUpItem) => {
    if (!i.phone) return
    router.push({ pathname: '/whatsapp/[phone]', params: { phone: i.phone, name: i.name, leadId: i.leadId ?? '' } })
  }, [router])

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      if (segment === 'messages') await chats.refetch()
      else await Promise.all([leadFollowUps.refetch(), tenantFollowUps.refetch()])
    } finally { setRefreshing(false) }
  }

  const loadingFollowUps = (leadFollowUps.isLoading || tenantFollowUps.isLoading) && followUpSections.length === 0
  const followUpError = leadFollowUps.error || tenantFollowUps.error

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.paper }}>
      <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 12 }}>
            <Text style={{ fontFamily: FONTS.display, fontSize: 26, letterSpacing: -0.5, color: COLORS.ink }}>Inbox</Text>

            <View style={{ flexDirection: 'row', backgroundColor: COLORS.control, borderRadius: 12, padding: 3 }}>
              {([
                { key: 'messages', label: 'Messages', count: unreadCount },
                { key: 'followups', label: 'Follow-ups', count: dueNowCount },
              ] as const).map((s) => {
                const active = segment === s.key
                return (
                  <PressableScale
                    key={s.key}
                    onPress={() => setSegment(s.key)}
                    style={{ flex: 1, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, backgroundColor: active ? '#fff' : 'transparent', ...(active ? SHADOWS.card : {}) }}
                  >
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: active ? COLORS.purple600 : COLORS.ink3 }}>{s.label}</Text>
                    {s.count > 0 && (
                      <View style={{ minWidth: 20, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: s.key === 'messages' ? COLORS.whatsapp : COLORS.danger }}>
                        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: '#fff' }}>{s.count > 99 ? '99+' : s.count}</Text>
                      </View>
                    )}
                  </PressableScale>
                )
              })}
            </View>

            <View
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.surfaceAlt,
                borderRadius: RADII.input, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 14, height: 44,
              }}
            >
              <Ionicons name="search" size={17} color={COLORS.ink4} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={segment === 'messages' ? 'Search chats' : 'Search follow-ups'}
                placeholderTextColor={COLORS.ink4}
                style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink }}
              />
              {q.length > 0 && (
                <Pressable onPress={() => setQ('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={COLORS.ink4} />
                </Pressable>
              )}
            </View>
          </View>
        </SafeAreaView>
      </View>

      {segment === 'messages' ? (
        chats.isLoading && conversations.length === 0 ? (
          <Centered><ActivityIndicator color={COLORS.purple600} /></Centered>
        ) : chats.isError && conversations.length === 0 ? (
          <ErrorState message={apiError(chats.error)} onRetry={() => chats.refetch()} />
        ) : conversations.length === 0 ? (
          <Centered>
            <Ionicons name="logo-whatsapp" size={34} color={COLORS.whatsapp} />
            <Text style={{ marginTop: 12, fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>No chats</Text>
          </Centered>
        ) : (
          <FlatList
            data={conversations}
            keyExtractor={(c) => c.phoneNormalized}
            onRefresh={onRefresh}
            refreshing={refreshing}
            contentContainerStyle={{ paddingBottom: 24 }}
            initialNumToRender={12}
            windowSize={5}
            renderItem={({ item, index }) => <ConversationRow item={item} index={index} unread={unreadOf(item)} onOpen={openChat} />}
          />
        )
      ) : loadingFollowUps ? (
        <Centered><ActivityIndicator color={COLORS.purple600} /></Centered>
      ) : followUpError && followUpSections.length === 0 ? (
        <ErrorState message={apiError(followUpError)} onRetry={onRefresh} />
      ) : followUpSections.length === 0 ? (
        <Centered>
          <Ionicons name="checkmark-circle" size={38} color={COLORS.success} />
          <Text style={{ marginTop: 12, fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>No follow-ups</Text>
          <Text style={{ marginTop: 6, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3, textAlign: 'center' }}>Nothing due in the next 7 days.</Text>
        </Centered>
      ) : (
        <SectionList
          sections={followUpSections}
          keyExtractor={(i) => i.key}
          stickySectionHeadersEnabled
          onRefresh={onRefresh}
          refreshing={refreshing}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
          renderSectionHeader={({ section }) => (
            <View style={{ paddingTop: 12, paddingBottom: 6, backgroundColor: COLORS.paper }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase', color: COLORS.ink3 }}>{section.title}</Text>
            </View>
          )}
          renderItem={({ item }) => (
            <FollowUpRow item={item} onOpen={() => openFollowUp(item)} onChat={() => chatFollowUp(item)} />
          )}
        />
      )}
    </View>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 }}>{children}</View>
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Centered>
      <Text style={{ fontFamily: FONTS.body, fontSize: 14, color: COLORS.danger, textAlign: 'center' }}>{message}</Text>
      <Pressable onPress={onRetry} style={{ marginTop: 10 }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.purple600 }}>Try again</Text>
      </Pressable>
    </Centered>
  )
}

const ConversationRow = memo(function ConversationRow({
  item, index, unread, onOpen,
}: { item: WhatsAppConversation; index: number; unread: boolean; onOpen: (c: WhatsAppConversation) => void }) {
  const name = displayName(item)
  const av = avatarStyle(index)
  const leadBadge = item.lead ? statusMeta(item.lead.status) : null
  const tenant = !item.lead && item.customer?.stage === 'customer'
  return (
    <PressableScale
      onPress={() => onOpen(item)}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13,
        borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft, backgroundColor: unread ? COLORS.purple50 : undefined,
      }}
    >
      <View style={{ width: 46, height: 46, borderRadius: 16, backgroundColor: av.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: FONTS.display, fontSize: 16, color: av.text }}>{name.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Text numberOfLines={1} style={{ fontFamily: unread ? FONTS.bodyBold : FONTS.bodyMedium, fontSize: 14.5, color: COLORS.ink, flexShrink: 1 }}>{name}</Text>
          {leadBadge && (
            <View style={{ backgroundColor: leadBadge.bg, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, color: leadBadge.text }}>{leadBadge.label}</Text>
            </View>
          )}
          {tenant && (
            <View style={{ backgroundColor: COLORS.successTint, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, color: COLORS.success }}>Tenant</Text>
            </View>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {item.lastMessageMine && <Ionicons name="checkmark-done" size={14} color={COLORS.readTick} />}
          <Text numberOfLines={1} style={{ fontFamily: unread ? FONTS.bodyMedium : FONTS.body, fontSize: 12.5, color: unread ? COLORS.ink : COLORS.ink3, flex: 1 }}>
            {item.lastMessage}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 10.5, color: unread ? COLORS.purple600 : COLORS.ink4 }}>{timeAgo(item.lastAt)}</Text>
        {unread && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.whatsapp }} />}
      </View>
    </PressableScale>
  )
})

const FollowUpRow = memo(function FollowUpRow({ item, onOpen, onChat }: { item: FollowUpItem; onOpen: () => void; onChat: () => void }) {
  const due = dueText(item.dueAt)
  const meta = item.kind === 'lead' && item.status ? statusMeta(item.status) : null
  return (
    <PressableScale onPress={onOpen} style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: RADII.card, backgroundColor: '#fff', overflow: 'hidden', ...SHADOWS.card }}>
      <View style={{ height: 3, backgroundColor: due.late ? COLORS.danger : COLORS.purple600 }} />
      <View style={{ padding: 13 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.ink }}>{item.name}</Text>
          {meta ? (
            <View style={{ backgroundColor: meta.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: meta.text }}>Lead · {meta.label}</Text>
            </View>
          ) : (
            <View style={{ backgroundColor: COLORS.successTint, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: COLORS.success }}>Tenant</Text>
            </View>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7 }}>
          <Ionicons name="alarm-outline" size={14} color={due.late ? COLORS.danger : COLORS.purple600} />
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: due.late ? COLORS.danger : COLORS.ink2 }}>{due.text}</Text>
        </View>
        {!!item.phone && (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            <PressableScale
              onPress={() => Linking.openURL(`tel:+${item.phone}`)}
              style={{ flex: 1, height: 38, borderRadius: 11, borderWidth: 1.5, borderColor: COLORS.purple200, backgroundColor: COLORS.purple100, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="call" size={14} color={COLORS.purple600} />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>Call</Text>
            </PressableScale>
            <PressableScale
              onPress={onChat}
              style={{ flex: 1, height: 38, borderRadius: 11, backgroundColor: COLORS.whatsapp, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="logo-whatsapp" size={14} color="#fff" />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: '#fff' }}>WhatsApp</Text>
            </PressableScale>
          </View>
        )}
      </View>
    </PressableScale>
  )
})
