import { useEffect, useMemo, useState, memo, useCallback } from 'react'
import { View, Text, TextInput, FlatList, Pressable, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter, useIsFocused } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { whatsappApi, type WhatsAppConversation } from '../../../src/lib/whatsapp'
import { apiError } from '../../../src/lib/api'
import { getSeenMap, isUnread, markSeen } from '../../../src/lib/seen'
import { statusMeta } from '../../../src/lib/leadStatus'
import { COLORS, FONTS, RADII, avatarStyle } from '../../../src/lib/theme'
import PressableScale from '../../../src/components/PressableScale'
import { TitleRow, HeaderIconButton, FilterTiles, FilterTile, SectionLabel, type IconName } from '../../../src/components/TopBar'

/**
 * Chat: the latest WhatsApp chats, unread always on top, then newest.
 * "Unread" is per phone (src/lib/seen.ts): the customer wrote after this
 * phone last opened the chat.
 */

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

type Filter = 'all' | 'unread' | 'waiting' | 'mine' | 'unassigned' | 'tenants'

/** The filter tiles under the title. Every one but Unread is the server's own
 *  `owner` filter, the same the web inbox uses; Unread is per phone. */
const FILTERS: { key: Filter; label: string; icon: IconName; section: string }[] = [
  { key: 'all', label: 'All', icon: 'chatbubbles-outline', section: 'Recent' },
  { key: 'unread', label: 'Unread', icon: 'mail-unread-outline', section: 'Unread' },
  { key: 'waiting', label: 'Waiting', icon: 'time-outline', section: 'Waiting for a reply' },
  { key: 'mine', label: 'Mine', icon: 'person-outline', section: 'Assigned to me' },
  { key: 'unassigned', label: 'Unassigned', icon: 'person-add-outline', section: 'Unassigned' },
  { key: 'tenants', label: 'Tenants', icon: 'key-outline', section: 'Tenants' },
]

export default function ChatScreen() {
  const router = useRouter()
  const isFocused = useIsFocused()
  const [filter, setFilter] = useState<Filter>('all')
  const [searchOpen, setSearchOpen] = useState(false)
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [seenMap, setSeenMap] = useState<Record<string, string>>({})
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => { getSeenMap().then(setSeenMap) }, [isFocused])
  const chats = useQuery({
    queryKey: ['wa-conversations', filter === 'unread' ? 'all' : filter, debouncedQ],
    queryFn: () => whatsappApi.conversations({ q: debouncedQ || undefined, limit: 100, owner: filter === 'unread' ? 'all' : filter }),
    refetchInterval: isFocused ? 5_000 : false,
    refetchIntervalInBackground: false,
    staleTime: 15_000,
  })
  const unreadOf = useCallback(
    (c: WhatsAppConversation) => !c.lastMessageMine && isUnread(seenMap, c.phoneNormalized, c.lastAt),
    [seenMap],
  )
  const conversations = useMemo(() => {
    const all = chats.data?.list ?? []
    const list = filter === 'unread' ? all.filter(unreadOf) : [...all]
    return list.sort((a, b) => {
      const ua = unreadOf(a) ? 1 : 0
      const ub = unreadOf(b) ? 1 : 0
      if (ua !== ub) return ub - ua
      return new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime()
    })
  }, [chats.data, unreadOf, filter])
  const section = FILTERS.find((f) => f.key === filter)!.section

  const openChat = useCallback((c: WhatsAppConversation) => {
    markSeen(c.phoneNormalized, c.lastAt).then(() => setSeenMap((m) => ({ ...m, [c.phoneNormalized]: c.lastAt })))
    router.push({ pathname: '/whatsapp/[phone]', params: { phone: c.phoneNormalized, name: displayName(c), leadId: c.lead?._id ?? '' } })
  }, [router])

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await chats.refetch()
    } finally { setRefreshing(false) }
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.paper }}>
      <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingTop: 8, paddingBottom: 12, gap: 14 }}>
            <TitleRow title="Chat">
              <HeaderIconButton
                icon={searchOpen ? 'close' : 'search'}
                label={searchOpen ? 'Close search' : 'Search chats'}
                onPress={() => { if (searchOpen) setQ(''); setSearchOpen(!searchOpen) }}
              />
            </TitleRow>

            {searchOpen && (
              <View
                style={{
                  flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.surfaceAlt, marginHorizontal: 16,
                  borderRadius: RADII.input, paddingHorizontal: 14, height: 44,
                }}
              >
                <Ionicons name="search" size={17} color={COLORS.ink4} />
                <TextInput
                  autoFocus
                  value={q}
                  onChangeText={setQ}
                  placeholder="Search chats"
                  placeholderTextColor={COLORS.ink4}
                  style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink }}
                />
                {q.length > 0 && (
                  <Pressable onPress={() => setQ('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={17} color={COLORS.ink4} />
                  </Pressable>
                )}
              </View>
            )}

            <FilterTiles>
              {FILTERS.map((f) => (
                <FilterTile key={f.key} icon={f.icon} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
              ))}
            </FilterTiles>
          </View>
        </SafeAreaView>
      </View>

      <SectionLabel>{section}</SectionLabel>

      {chats.isLoading && conversations.length === 0 ? (
          <Centered><ActivityIndicator color={COLORS.purple600} /></Centered>
        ) : chats.isError && conversations.length === 0 ? (
          <ErrorState message={apiError(chats.error)} onRetry={() => chats.refetch()} />
        ) : conversations.length === 0 ? (
          <Centered>
            <Ionicons name="logo-whatsapp" size={34} color={COLORS.whatsapp} />
            <Text style={{ marginTop: 12, fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>
              {filter === 'unread' ? 'All caught up' : 'No chats'}
            </Text>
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
