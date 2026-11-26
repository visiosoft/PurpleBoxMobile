import { useEffect, useState, memo, useCallback } from 'react'
import { View, Text, TextInput, FlatList, Pressable, ActivityIndicator, Linking, Platform } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import DateTimePicker from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import { leadApi, type Lead } from '../../../src/lib/leads'
import { apiError } from '../../../src/lib/api'
import { LEAD_STATUS_FLOW, statusMeta, leadDisplayName } from '../../../src/lib/leadStatus'
import { COLORS, FONTS, RADII, SHADOWS, avatarStyle } from '../../../src/lib/theme'
import PressableScale from '../../../src/components/PressableScale'

/**
 * Leads: search, stage, and the day (or days) they came in. Each tile has the
 * name, stage, when it was created, Call and WhatsApp; tapping it opens the
 * full profile.
 */

const STAGES: { value: string; label: string }[] = [{ value: 'all', label: 'All stages' }, ...LEAD_STATUS_FLOW]

type DatePreset = 'any' | 'today' | 'yesterday' | 'week' | 'range'
const DATE_PRESETS: { key: Exclude<DatePreset, 'range'>; label: string }[] = [
  { key: 'any', label: 'Any date' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'Last 7 days' },
]

/** The server takes whole days as YYYY-MM-DD (Dubai days). */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function daysAgo(n: number): Date {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d
}
function shortDay(d: Date): string {
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

function dateParams(preset: DatePreset, range: { from: Date; to: Date } | null): { from?: string; to?: string } {
  if (preset === 'today') return { from: ymd(new Date()), to: ymd(new Date()) }
  if (preset === 'yesterday') return { from: ymd(daysAgo(1)), to: ymd(daysAgo(1)) }
  if (preset === 'week') return { from: ymd(daysAgo(6)), to: ymd(new Date()) }
  if (preset === 'range' && range) return { from: ymd(range.from), to: ymd(range.to) }
  return {}
}

function createdText(lead: Lead): string {
  const iso = lead.leadDateTime || lead.createdAt
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

export default function LeadsListScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [stage, setStage] = useState('all')
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [datePreset, setDatePreset] = useState<DatePreset>('any')
  const [range, setRange] = useState<{ from: Date; to: Date } | null>(null)
  // Picking a range is two native date dialogs in a row: first day, then last.
  const [picking, setPicking] = useState<null | 'from' | 'to'>(null)
  const [pickedFrom, setPickedFrom] = useState<Date | null>(null)
  const [manualRefreshing, setManualRefreshing] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])

  const { data: stats } = useQuery({ queryKey: ['lead-stats'], queryFn: leadApi.stats, staleTime: 30_000 })

  const dates = dateParams(datePreset, range)
  const PAGE_SIZE = 30
  const {
    data, isLoading, isError, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['leads', stage, debouncedQ, dates.from ?? '', dates.to ?? ''],
    queryFn: ({ pageParam }) => leadApi.list({
      status: stage === 'all' ? undefined : stage,
      search: debouncedQ || undefined,
      ...dates,
      page: pageParam,
      limit: PAGE_SIZE,
    }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
    // Typing a search or switching stage keeps the current list up until the
    // new one arrives, instead of blanking to a spinner.
    placeholderData: keepPreviousData,
  })

  const leads = data?.pages.flatMap((p) => p.data) ?? []
  const total = data?.pages[0]?.total

  // Opening it is "seen" — it drops out of the "assigned to you" alert.
  const markSeen = useCallback((leadId: string) => {
    leadApi.markSeen(leadId).then(() => queryClient.invalidateQueries({ queryKey: ['leads-newly-assigned'] })).catch(() => {})
  }, [queryClient])

  const openLead = useCallback((lead: Lead) => {
    markSeen(lead._id)
    router.push(`/leads/${lead._id}`)
  }, [router, markSeen])

  const openChat = useCallback((lead: Lead) => {
    markSeen(lead._id)
    router.push({ pathname: '/whatsapp/[phone]', params: { phone: lead.phoneNormalized || lead.phone, name: leadDisplayName(lead), leadId: lead._id } })
  }, [router, markSeen])

  const renderLead = useCallback(({ item, index }: { item: Lead; index: number }) => (
    <LeadTile lead={item} index={index} onOpen={() => openLead(item)} onChat={() => openChat(item)} />
  ), [openLead, openChat])

  const onRefresh = async () => {
    setManualRefreshing(true)
    try { await refetch() } finally { setManualRefreshing(false) }
  }

  const rangeLabel = datePreset === 'range' && range
    ? (ymd(range.from) === ymd(range.to) ? shortDay(range.from) : `${shortDay(range.from)} – ${shortDay(range.to)}`)
    : 'Pick dates'

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surfaceAlt }}>
      <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: FONTS.display, fontSize: 26, letterSpacing: -0.5, color: COLORS.ink }}>Leads</Text>
              {total != null && <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: COLORS.ink3 }}>{total} found</Text>}
            </View>

            <View
              style={{
                marginTop: 12, height: 46, borderRadius: RADII.input, borderWidth: 1, borderColor: COLORS.line,
                backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14,
              }}
            >
              <Ionicons name="search" size={17} color={COLORS.ink4} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search name, phone or email"
                placeholderTextColor={COLORS.ink4}
                style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink }}
              />
              {q.length > 0 && (
                <Pressable onPress={() => setQ('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={COLORS.ink4} />
                </Pressable>
              )}
            </View>

            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={STAGES}
              keyExtractor={(f) => f.value}
              contentContainerStyle={{ gap: 7, paddingTop: 12 }}
              renderItem={({ item }) => {
                const count = item.value === 'all' ? stats?.total : stats?.byStatus?.[item.value]
                return <Chip label={item.label} count={count} active={stage === item.value} onPress={() => setStage(item.value)} />
              }}
            />

            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={[...DATE_PRESETS, { key: 'range' as const, label: rangeLabel }]}
              keyExtractor={(f) => f.key}
              contentContainerStyle={{ gap: 7, paddingVertical: 10 }}
              renderItem={({ item }) => (
                <Chip
                  small
                  icon={item.key === 'range' ? 'calendar-outline' : undefined}
                  label={item.label}
                  active={datePreset === item.key}
                  onPress={() => (item.key === 'range' ? setPicking('from') : setDatePreset(item.key))}
                />
              )}
            />
          </View>
        </SafeAreaView>
      </View>

      {picking === 'from' && (
        <DateTimePicker
          value={range?.from ?? new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          maximumDate={new Date()}
          onChange={(event, d) => {
            if (event.type !== 'set' || !d) { setPicking(null); return }
            setPickedFrom(d)
            setPicking('to')
          }}
        />
      )}
      {picking === 'to' && pickedFrom && (
        <DateTimePicker
          value={pickedFrom}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          minimumDate={pickedFrom}
          maximumDate={new Date()}
          onChange={(event, d) => {
            setPicking(null)
            // Cancelling the second dialog keeps just the one day.
            const to = event.type === 'set' && d ? d : pickedFrom
            setRange({ from: pickedFrom, to })
            setDatePreset('range')
          }}
        />
      )}

      {isLoading && leads.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={COLORS.purple600} />
        </View>
      ) : isError && leads.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 }}>
          <Text style={{ fontFamily: FONTS.body, fontSize: 14, color: COLORS.danger, textAlign: 'center' }}>{apiError(error)}</Text>
          <Pressable onPress={() => refetch()}>
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.purple600 }}>Try again</Text>
          </Pressable>
        </View>
      ) : leads.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 }}>
          <View style={{ width: 66, height: 66, borderRadius: 22, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="people-outline" size={30} color={COLORS.purple600} />
          </View>
          <Text style={{ marginTop: 18, fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>No leads found</Text>
          <Text style={{ marginTop: 6, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3, textAlign: 'center' }}>Try another stage, date or search.</Text>
        </View>
      ) : (
        <FlatList
          data={leads}
          keyExtractor={(l) => l._id}
          onRefresh={onRefresh}
          refreshing={manualRefreshing}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (hasNextPage) fetchNextPage() }}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          ListFooterComponent={isFetchingNextPage ? <ActivityIndicator style={{ marginVertical: 16 }} color={COLORS.purple600} /> : null}
          renderItem={renderLead}
        />
      )}
    </View>
  )
}

function Chip({ label, count, active, onPress, small, icon }: {
  label: string; count?: number; active: boolean; onPress: () => void; small?: boolean; icon?: keyof typeof Ionicons.glyphMap
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={{
        paddingHorizontal: small ? 12 : 14, height: small ? 30 : 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
        backgroundColor: active ? COLORS.purple600 : COLORS.surfaceAlt, borderWidth: active ? 0 : 1, borderColor: active ? undefined : COLORS.chevron,
        flexDirection: 'row', gap: 5, ...(active ? SHADOWS.purpleGlow : {}),
      }}
    >
      {icon && <Ionicons name={icon} size={13} color={active ? '#fff' : COLORS.ink2} />}
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: small ? 11.5 : 12, color: active ? '#fff' : COLORS.ink2 }}>{label}</Text>
      {count != null && (
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11, color: active ? 'rgba(255,255,255,0.75)' : COLORS.ink4 }}>{count}</Text>
      )}
    </PressableScale>
  )
}

const LeadTile = memo(function LeadTile({ lead, index, onOpen, onChat }: { lead: Lead; index: number; onOpen: () => void; onChat: () => void }) {
  const meta = statusMeta(lead.status)
  const av = avatarStyle(index)
  const name = leadDisplayName(lead)
  return (
    <PressableScale
      onPress={onOpen}
      style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: RADII.card, backgroundColor: '#fff', padding: 14, ...SHADOWS.card }}
    >
      <View style={{ flexDirection: 'row', gap: 11, alignItems: 'center' }}>
        <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: av.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONTS.display, fontSize: 16, color: av.text }}>{name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 15.5, color: COLORS.ink }}>{name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }}>
            <Ionicons name="time-outline" size={12} color={COLORS.ink4} />
            <Text numberOfLines={1} style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{createdText(lead)}</Text>
          </View>
        </View>
        <View style={{ backgroundColor: meta.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: meta.text }}>{meta.label}</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <PressableScale
          onPress={() => Linking.openURL(`tel:${lead.phone}`)}
          style={{ flex: 1, height: 40, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.purple200, backgroundColor: COLORS.purple100, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="call" size={15} color={COLORS.purple600} />
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>Call</Text>
        </PressableScale>
        <PressableScale
          onPress={onChat}
          style={{ flex: 1, height: 40, borderRadius: 12, backgroundColor: COLORS.whatsapp, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', ...SHADOWS.whatsappGlow }}
        >
          <Ionicons name="logo-whatsapp" size={15} color="#fff" />
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: '#fff' }}>WhatsApp</Text>
        </PressableScale>
        <PressableScale
          onPress={onOpen}
          style={{ width: 44, height: 40, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="chevron-forward" size={17} color={COLORS.ink2} />
        </PressableScale>
      </View>
    </PressableScale>
  )
})
