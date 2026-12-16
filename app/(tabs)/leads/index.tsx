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
import { COLORS, FONTS, RADII } from '../../../src/lib/theme'
import { TitleRow, HeaderIconButton, FilterTiles, FilterTile, SectionLabel, type IconName } from '../../../src/components/TopBar'

/**
 * Leads, with the same top bar as Chat: title, search and date-filter
 * buttons, stage tiles, then a count line and rows
 * grouped by the day the lead came in. Each row has the name, stage and
 * time, and round Call and WhatsApp buttons; tapping the row opens the full
 * profile.
 */

/** Chips are short; the full stage name is still on each row and profile. */
const CHIP_LABEL: Record<string, string> = {
  new: 'New', contact_attempted: 'Attempted', contacted: 'Contacted', site_visit_scheduled: 'Site visit',
  follow_up_scheduled: 'Follow-up', quotation_sent: 'Quote sent', won: 'Won', lost: 'Lost',
}
const STAGE_ICON: Record<string, IconName> = {
  new: 'sparkles-outline', contact_attempted: 'call-outline', contacted: 'chatbubble-ellipses-outline',
  site_visit_scheduled: 'location-outline', follow_up_scheduled: 'alarm-outline', quotation_sent: 'document-text-outline',
  won: 'trophy-outline', lost: 'close-circle-outline',
}
const STAGES: { value: string; label: string; icon: IconName }[] = [
  { value: 'all', label: 'All', icon: 'people-outline' },
  ...LEAD_STATUS_FLOW.map((s) => ({ value: s.value, label: CHIP_LABEL[s.value] ?? s.label, icon: STAGE_ICON[s.value] ?? 'ellipse-outline' })),
]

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

function leadDate(lead: Lead): Date | null {
  const iso = lead.leadDateTime || lead.createdAt
  return iso ? new Date(iso) : null
}

/** TODAY, YESTERDAY, or e.g. 12 DEC (with the year when it isn't this one). */
function dayHeading(d: Date): string {
  const today = new Date()
  if (ymd(d) === ymd(today)) return 'TODAY'
  if (ymd(d) === ymd(daysAgo(1))) return 'YESTERDAY'
  const opts: Intl.DateTimeFormatOptions = d.getFullYear() === today.getFullYear()
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' }
  return d.toLocaleDateString('en-GB', opts).toUpperCase()
}

function timeText(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

type Row = { kind: 'day'; key: string; label: string } | { kind: 'lead'; key: string; lead: Lead }

/** The list as day headings followed by that day's leads, in the order the
 *  server sent them (newest first). */
function withDayHeadings(leads: Lead[]): Row[] {
  const rows: Row[] = []
  let current = ''
  for (const lead of leads) {
    const d = leadDate(lead)
    const day = d ? ymd(d) : 'unknown'
    if (day !== current) {
      current = day
      rows.push({ kind: 'day', key: `day-${day}-${rows.length}`, label: d ? dayHeading(d) : 'NO DATE' })
    }
    rows.push({ kind: 'lead', key: lead._id, lead })
  }
  return rows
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
  const [showDates, setShowDates] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)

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
  const rows = withDayHeadings(leads)
  const total = data?.pages[0]?.total
  const filtered = stage !== 'all' || !!debouncedQ || datePreset !== 'any'
  const countLine = filtered
    ? (total != null ? `${total} found` : '')
    : (stats ? `${stats.total} leads · ${stats.byStatus?.contacted ?? 0} contacted` : '')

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

  const renderRow = useCallback(({ item }: { item: Row }) => (
    item.kind === 'day'
      ? <DayHeading label={item.label} />
      : <LeadRow lead={item.lead} onOpen={() => openLead(item.lead)} onChat={() => openChat(item.lead)} />
  ), [openLead, openChat])

  const onRefresh = async () => {
    setManualRefreshing(true)
    try { await refetch() } finally { setManualRefreshing(false) }
  }

  const rangeLabel = datePreset === 'range' && range
    ? (ymd(range.from) === ymd(range.to) ? shortDay(range.from) : `${shortDay(range.from)} – ${shortDay(range.to)}`)
    : 'Pick dates'

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.white }}>
      <SafeAreaView edges={['top']}>
        <View style={{ paddingTop: 8, paddingBottom: 12, gap: 14 }}>
          <TitleRow title="Leads">
            <HeaderIconButton
              icon="options-outline"
              label="Filter by date"
              active={showDates}
              dot={datePreset !== 'any'}
              onPress={() => setShowDates((v) => !v)}
            />
            <HeaderIconButton
              icon={searchOpen ? 'close' : 'search'}
              label={searchOpen ? 'Close search' : 'Search leads'}
              dot={!searchOpen && q.length > 0}
              onPress={() => { if (searchOpen) setQ(''); setSearchOpen(!searchOpen) }}
            />
          </TitleRow>

          {searchOpen && (
            <View
              style={{
                marginHorizontal: 16, height: 44, borderRadius: RADII.input,
                backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14,
              }}
            >
              <Ionicons name="search" size={18} color={COLORS.ink3} />
              <TextInput
                autoFocus
                value={q}
                onChangeText={setQ}
                accessibilityLabel="Search name, phone or email"
                placeholder="Search name, phone or email"
                placeholderTextColor={COLORS.ink3}
                returnKeyType="search"
                style={{ flex: 1, fontFamily: FONTS.body, fontSize: 15, color: COLORS.ink, paddingVertical: 0 }}
              />
              {q.length > 0 && (
                <Pressable onPress={() => setQ('')} hitSlop={10} accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={18} color={COLORS.ink4} />
                </Pressable>
              )}
            </View>
          )}

          <FilterTiles>
            {STAGES.map((item) => (
              <FilterTile
                key={item.value}
                icon={item.icon}
                label={item.label}
                count={item.value === 'all' ? stats?.total : stats?.byStatus?.[item.value]}
                active={stage === item.value}
                onPress={() => setStage(item.value)}
              />
            ))}
          </FilterTiles>
        </View>

        {showDates && (
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={[...DATE_PRESETS, { key: 'range' as const, label: rangeLabel }]}
            keyExtractor={(f) => f.key}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 12 }}
            renderItem={({ item }) => (
              <Chip
                icon={item.key === 'range' ? 'calendar-outline' : undefined}
                label={item.label}
                active={datePreset === item.key}
                onPress={() => (item.key === 'range' ? setPicking('from') : setDatePreset(item.key))}
              />
            )}
          />
        )}
      </SafeAreaView>

      <View style={{ height: 1, backgroundColor: COLORS.line }} />
      {leads.length > 0 && <SectionLabel>{countLine}</SectionLabel>}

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
          <View style={{ width: 64, height: 64, borderRadius: 999, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="people-outline" size={30} color={COLORS.purple600} />
          </View>
          <Text style={{ marginTop: 18, fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>No leads found</Text>
          <Text style={{ marginTop: 6, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3, textAlign: 'center' }}>Try another stage, date or search.</Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          onRefresh={onRefresh}
          refreshing={manualRefreshing}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (hasNextPage) fetchNextPage() }}
          contentContainerStyle={{ paddingBottom: 16 }}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          ListFooterComponent={isFetchingNextPage ? <ActivityIndicator style={{ marginVertical: 16 }} color={COLORS.purple600} /> : null}
          renderItem={renderRow}
        />
      )}
    </View>
  )
}

function Chip({ label, active, onPress, icon }: {
  label: string; active: boolean; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        height: 36, paddingHorizontal: 14, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 6,
        borderWidth: 1, borderColor: active ? COLORS.purple600 : COLORS.line,
        backgroundColor: active ? COLORS.purple600 : COLORS.white, opacity: pressed ? 0.75 : 1,
      })}
    >
      {icon && <Ionicons name={icon} size={15} color={active ? COLORS.white : COLORS.ink} />}
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: active ? COLORS.white : COLORS.ink }}>{label}</Text>
    </Pressable>
  )
}

function DayHeading({ label }: { label: string }) {
  return (
    <Text
      accessibilityRole="header"
      style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4, fontFamily: FONTS.bodyBold, fontSize: 11, lineHeight: 16, letterSpacing: 0.66, color: COLORS.ink3 }}
    >
      {label}
    </Text>
  )
}

const LeadRow = memo(function LeadRow({ lead, onOpen, onChat }: { lead: Lead; onOpen: () => void; onChat: () => void }) {
  const meta = statusMeta(lead.status)
  const name = leadDisplayName(lead)
  const d = leadDate(lead)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${meta.label}`}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ width: 44, height: 44, borderRadius: 999, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONTS.display, fontSize: 17, color: COLORS.purple600 }}>{name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 16, lineHeight: 22, color: COLORS.ink }}>{name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: meta.dot }} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONTS.body, fontSize: 13, lineHeight: 18, color: COLORS.ink3 }}>
              {meta.label}{d ? ` · ${timeText(d)}` : ''}
            </Text>
          </View>
        </View>
      </Pressable>
      <RoundButton
        icon="call-outline"
        label={`Call ${name}`}
        bg={COLORS.surfaceAlt}
        fg={COLORS.ink}
        onPress={() => Linking.openURL(`tel:${lead.phone}`)}
      />
      <RoundButton icon="logo-whatsapp" label={`WhatsApp ${name}`} bg={COLORS.successTint} fg={COLORS.success} onPress={onChat} />
    </View>
  )
})

function RoundButton({ icon, label, bg, fg, onPress }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; bg: string; fg: string; onPress: () => void
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 999, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
    >
      <Ionicons name={icon} size={20} color={fg} />
    </Pressable>
  )
}
