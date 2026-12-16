import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, TextInput, FlatList, Pressable, ActivityIndicator, RefreshControl, ScrollView } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import {
  bookingApi, AED, money, fmtDate, dubaiDay, dubaiToday, addDaysISO, statusLabel, idOf,
  FLOW_STEP_LABELS, QUOTE_STATUSES, type Quote, type DeletedQuote,
} from '../../../src/lib/booking'
import { userApi } from '../../../src/lib/users'
import { useAuth } from '../../../src/lib/auth'
import { apiError } from '../../../src/lib/api'
import { confirmAction, notify } from '../../../src/lib/alert'
import { COLORS, FONTS, RADII, SHADOWS } from '../../../src/lib/theme'
import PressableScale from '../../../src/components/PressableScale'
import { Chip, LinkText, STATUS_TONE, profileTone } from '../../../src/components/booking/ui'

/**
 * Book Unit's hub — the web's /quotes page (client/src/pages/Quotations.tsx):
 * every booking with where it has got to, and "New Booking" to start one.
 *
 * GET /quotes returns every quote, unpaged and unscoped, so the paging and the
 * rep scoping happen here: a sales rep sees only the bookings assigned to
 * them, an admin sees all and can narrow to one rep. The server does not
 * enforce the rep rule — see the hand-over notes.
 */

type View_ = 'active' | 'deleted'
type Row = { kind: 'header'; key: string; label: string } | { kind: 'quote'; key: string; q: Quote }
const PAGE = 30
const STATUS_FILTERS = ['', ...QUOTE_STATUSES] as const

export default function BookingsScreen() {
  const router = useRouter()
  const qc = useQueryClient()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  // Accounts read bookings to invoice against them; they do not make or change them (as on the web).
  const readOnly = user?.role === 'accounts'

  const [view, setView] = useState<View_>('active')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string>('')
  const [rep, setRep] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => { setSearch(q.trim().toLowerCase()); setShown(PAGE) }, 250)
    return () => clearTimeout(t)
  }, [q])

  const quotes = useQuery({ queryKey: ['quotes'], queryFn: () => bookingApi.list(), staleTime: 30_000 })
  const monthContracts = useQuery({ queryKey: ['contracts-this-month'], queryFn: bookingApi.contractsThisMonth, staleTime: 60_000 })
  const reps = useQuery({
    queryKey: ['assignable-users'],
    queryFn: userApi.assignable,
    enabled: isAdmin,
    staleTime: 5 * 60_000,
  })

  // Whose bookings this person may see, then the rep they picked, then the search.
  const searched = useMemo(() => {
    let all = quotes.data ?? []
    if (!isAdmin && !readOnly) all = all.filter((x) => idOf(x.assignedTo) === user?.id)
    if (isAdmin && rep) all = all.filter((x) => idOf(x.assignedTo) === rep)
    if (search) {
      const digits = search.replace(/\D/g, '')
      all = all.filter((x) =>
        x.quoteNo?.toLowerCase().includes(search)
        || (x.subject || '').toLowerCase().includes(search)
        || (x.customer?.fullName || '').toLowerCase().includes(search)
        || (digits.length >= 3 && (x.customer?.phone || '').replace(/\D/g, '').includes(digits)))
    }
    return all
  }, [quotes.data, isAdmin, readOnly, rep, search, user?.id])

  const stats = useMemo(() => ({
    total: searched.length,
    draft: searched.filter((x) => x.status === 'draft').length,
    sent: searched.filter((x) => x.status === 'sent').length,
    accepted: searched.filter((x) => x.status === 'accepted').length,
  }), [searched])

  // Booked this month: the tenant signed, moves in this month, and the first
  // payment is confirmed in Zoho. Only bookings this person can see count.
  const booked = useMemo(() => {
    const paid = new Set((monthContracts.data ?? []).filter((c) => c.paymentGate?.verified).map((c) => c._id))
    const list = searched.filter((x) => { const id = idOf(x.contract); return !!id && paid.has(id) })
    return { count: list.length, value: list.reduce((s, x) => s + (x.total || 0), 0) }
  }, [monthContracts.data, searched])
  const monthName = new Date(dubaiToday() + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

  const filtered = useMemo(() => (status ? searched.filter((x) => x.status === status) : searched), [searched, status])

  // Grouped by the Dubai day each was made, newest first, as the server sorts them.
  const rows = useMemo<Row[]>(() => {
    const today = dubaiToday()
    const yesterday = addDaysISO(today, -1)
    const page = filtered.slice(0, shown)
    const groups: [string, Quote[]][] = [['Today', []], ['Yesterday', []], ['Earlier', []]]
    for (const x of page) {
      const d = dubaiDay(x.createdAt || x.quoteDate)
      groups[d === today ? 0 : d === yesterday ? 1 : 2][1].push(x)
    }
    const out: Row[] = []
    for (const [label, items] of groups) {
      if (!items.length) continue
      const all = filtered.filter((x) => {
        const d = dubaiDay(x.createdAt || x.quoteDate)
        return label === 'Today' ? d === today : label === 'Yesterday' ? d === yesterday : d !== today && d !== yesterday
      }).length
      out.push({ kind: 'header', key: `h-${label}`, label: `${label} (${all})` })
      for (const x of items) out.push({ kind: 'quote', key: x._id, q: x })
    }
    return out
  }, [filtered, shown])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['quotes'] })
    qc.invalidateQueries({ queryKey: ['quotes-deleted'] })
  }

  const remove = useMutation({
    mutationFn: (id: string) => bookingApi.remove(id),
    onSuccess: invalidate,
    onError: (e) => notify('Could not delete', apiError(e)),
  })
  const setQuoteStatus = useMutation({
    mutationFn: ({ id, s }: { id: string; s: 'rejected' | 'draft' }) => bookingApi.setStatus(id, s),
    onSuccess: invalidate,
    onError: (e) => notify('Could not change it', apiError(e)),
  })
  const [requested, setRequested] = useState<Record<string, string>>({})
  const requestDetails = useMutation({
    mutationFn: (x: Quote) => bookingApi.requestDetails(x.customer!.phone!, x.customer!.fullName),
    onSuccess: (r, x) => setRequested((m) => ({ ...m, [x._id]: r?.via === 'template' ? 'Sent (template)' : 'Sent' })),
    onError: (e) => notify('Could not send the form', apiError(e)),
  })

  const onRefresh = async () => {
    setRefreshing(true)
    try { await (view === 'active' ? Promise.all([quotes.refetch(), monthContracts.refetch()]) : qc.refetchQueries({ queryKey: ['quotes-deleted'] })) } finally { setRefreshing(false) }
  }

  const actions = useMemo(() => ({
    open: (x: Quote) => router.push({ pathname: '/book', params: { quoteId: x._id } }),
    del: (x: Quote) => confirmAction(
      `Delete ${x.quoteNo}?`,
      'It moves to Deleted and its units are released. You can restore it from the Deleted tab.',
      'Delete', () => remove.mutate(x._id), { destructive: true },
    ),
    notTaken: (x: Quote) => {
      const units = (x.units || []).map((u) => u.unitNumber).filter(Boolean).join(', ')
      confirmAction(`Mark ${x.quoteNo} as not taken?`, units ? `This frees ${units} for somebody else straight away.` : undefined,
        'Not taken', () => setQuoteStatus.mutate({ id: x._id, s: 'rejected' }))
    },
    reopen: (x: Quote) => confirmAction(`Reopen ${x.quoteNo}?`, 'It goes back to draft and holds its units again.', 'Reopen',
      () => setQuoteStatus.mutate({ id: x._id, s: 'draft' })),
    request: (x: Quote) => confirmAction(
      'Request details?',
      `Send the ID & details form on WhatsApp to ${x.customer?.fullName} (${x.customer?.phone})?`,
      'Send', () => requestDetails.mutate(x),
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [router])

  const salesReps = (reps.data ?? []).filter((u) => u.role === 'sales_rep')

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surfaceAlt }}>
      <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FONTS.display, fontSize: 28, lineHeight: 36, letterSpacing: -0.5, color: COLORS.ink }}>Book unit</Text>
                <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: COLORS.ink3 }}>
                  {stats.total} booking{stats.total === 1 ? '' : 's'} · {booked.count} booked in {monthName}
                </Text>
              </View>
              {!readOnly && (
                <PressableScale
                  onPress={() => router.push('/book')}
                  style={{ height: 40, paddingHorizontal: 14, borderRadius: 12, backgroundColor: COLORS.purple600, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                >
                  <Ionicons name="add" size={18} color="#fff" />
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: '#fff' }}>New Booking</Text>
                </PressableScale>
              )}
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Stat label="Draft" value={String(stats.draft)} />
              <Stat label="Sent" value={String(stats.sent)} color="#1D4ED8" />
              <Stat label="Accepted" value={String(stats.accepted)} color={COLORS.success} />
              <Stat
                label={`Booked · ${monthName.slice(0, 3)}`}
                value={monthContracts.isLoading ? '…' : monthContracts.isError ? '—' : money(booked.value).replace(/\.\d\d$/, '')}
                color={COLORS.success}
                wide
              />
            </View>

            {/* Reps cannot see the deleted list: it does not say whose each one was. */}
            {(isAdmin || readOnly) && (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
                {(['active', 'deleted'] as const).map((v) => (
                  <Pressable key={v} onPress={() => setView(v)}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: view === v ? COLORS.purple100 : COLORS.control }}>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: view === v ? COLORS.purple600 : COLORS.ink3 }}>{v === 'active' ? 'Quotations' : 'Deleted'}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            {view === 'active' && (
              <>
                <View style={{
                  marginTop: 10, height: 44, borderRadius: RADII.input,
                  backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14,
                }}>
                  <Ionicons name="search" size={17} color={COLORS.ink4} />
                  <TextInput
                    value={q}
                    onChangeText={setQ}
                    placeholder="Quote no., customer or subject"
                    placeholderTextColor={COLORS.ink4}
                    style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink }}
                  />
                  {q.length > 0 && <Pressable onPress={() => setQ('')} hitSlop={8}><Ionicons name="close-circle" size={17} color={COLORS.ink4} /></Pressable>}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 10 }}>
                  {STATUS_FILTERS.map((s) => (
                    <Chip key={s || 'all'} label={s ? statusLabel(s) : 'All'} active={status === s} onPress={() => { setStatus(s); setShown(PAGE) }} />
                  ))}
                </ScrollView>
                {isAdmin && salesReps.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 8 }}>
                    <Chip label="All reps" active={!rep} onPress={() => { setRep(''); setShown(PAGE) }} />
                    {salesReps.map((u) => <Chip key={u._id} label={u.name} active={rep === u._id} onPress={() => { setRep(u._id); setShown(PAGE) }} />)}
                  </ScrollView>
                )}
              </>
            )}
          </View>
        </SafeAreaView>
      </View>

      {view === 'deleted' ? (
        <DeletedList readOnly={readOnly} refreshing={refreshing} onRefresh={onRefresh} onRestored={invalidate} />
      ) : quotes.isLoading ? (
        <ActivityIndicator color={COLORS.purple600} style={{ marginTop: 40 }} />
      ) : quotes.isError && !quotes.data ? (
        <ErrorState text={apiError(quotes.error)} onRetry={() => quotes.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          contentContainerStyle={{ padding: 12, paddingBottom: 32, gap: 10 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple600} />}
          onEndReached={() => { if (shown < filtered.length) setShown((n) => n + PAGE) }}
          onEndReachedThreshold={0.4}
          initialNumToRender={12}
          windowSize={7}
          renderItem={({ item }) => item.kind === 'header'
            ? <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase', color: COLORS.ink4, marginTop: 6 }}>{item.label}</Text>
            : <QuoteRow q={item.q} readOnly={readOnly} requested={requested[item.q._id]} sending={requestDetails.isPending && requestDetails.variables?._id === item.q._id} actions={actions} />}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', padding: 32, gap: 8 }}>
              <Ionicons name="cube-outline" size={34} color={COLORS.ink4} />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>No bookings found</Text>
              <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3, textAlign: 'center' }}>
                {search || status ? 'Try another search or status.' : readOnly ? 'Bookings show here once reps make them.' : 'Start one with New Booking.'}
              </Text>
            </View>
          }
          ListFooterComponent={shown < filtered.length ? <ActivityIndicator color={COLORS.purple600} style={{ marginVertical: 12 }} /> : null}
        />
      )}
    </View>
  )
}

function Stat({ label, value, color, wide }: { label: string; value: string; color?: string; wide?: boolean }) {
  return (
    <View style={{ flex: wide ? 1.5 : 1, minWidth: 0, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, paddingVertical: 8, paddingHorizontal: 10 }}>
      <Text numberOfLines={1} style={{ fontFamily: FONTS.body, fontSize: 11, color: COLORS.ink3 }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: FONTS.display, fontSize: 19, color: color ?? COLORS.ink }}>{value}</Text>
    </View>
  )
}

type Actions = {
  open: (q: Quote) => void; del: (q: Quote) => void; notTaken: (q: Quote) => void; reopen: (q: Quote) => void; request: (q: Quote) => void
}

const QuoteRow = memo(function QuoteRow({ q, readOnly, requested, sending, actions }: {
  q: Quote; readOnly: boolean; requested?: string; sending: boolean; actions: Actions
}) {
  const tone = STATUS_TONE[q.status] ?? STATUS_TONE.draft
  const done = q.flowStepsDone ?? []
  const cur = Math.min(FLOW_STEP_LABELS.length - 1, Math.max(0, q.flowStep ?? 0))
  const contract = q.contract && typeof q.contract === 'object' ? q.contract : null
  const approval = contract?.approvalStatus === 'approved' ? ' · Approved' : contract?.approvalStatus === 'pending' ? ' · Pending approval' : contract?.approvalStatus === 'rejected' ? ' · Rejected' : ''
  const profile = q.customer?.profile
  const open = q.status === 'draft' || q.status === 'sent'
  const offerForm = !readOnly && open && !!q.customer?.phone && (!profile || profile.pct < 100)
  const rep = q.assignedTo && typeof q.assignedTo === 'object' ? q.assignedTo.name : ''

  return (
    <PressableScale onPress={() => actions.open(q)} style={{ backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: COLORS.lineSoft, padding: 14, ...SHADOWS.card }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink3 }}>{q.quoteNo}</Text>
        <Chip small label={statusLabel(q.status)} tone={tone} />
        <View style={{ flex: 1 }} />
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14.5, color: COLORS.ink }}>{AED(q.total || 0)}</Text>
      </View>

      <Text numberOfLines={1} style={{ marginTop: 6, fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.ink }}>{q.customer?.fullName || '—'}</Text>
      {!!q.customer?.phone && <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>{q.customer.phone}</Text>}

      {(!!profile || offerForm || !!requested) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 6 }}>
          {!!profile && <Chip small label={`Profile ${profile.pct}%`} tone={profileTone(profile.pct)} />}
          {requested
            ? <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11, color: COLORS.success }}>✓ Form {requested.toLowerCase()}</Text>
            : offerForm && (
              <Pressable disabled={sending} onPress={() => actions.request(q)} hitSlop={6}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 22, borderRadius: 999, borderWidth: 1, borderColor: '#A7F3D0', opacity: sending ? 0.5 : 1 }}>
                <Ionicons name="logo-whatsapp" size={11} color="#047857" />
                <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: '#047857' }}>{sending ? 'Sending…' : 'Request details'}</Text>
              </Pressable>
            )}
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {FLOW_STEP_LABELS.map((label, i) => (
            <View key={label} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: done[i] ? '#047857' : i === cur ? COLORS.purple600 : COLORS.control }} />
          ))}
        </View>
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: COLORS.ink3 }}>{FLOW_STEP_LABELS[cur]}{approval}</Text>
        <Ionicons name="cube-outline" size={13} color={COLORS.ink4} />
        <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: COLORS.ink3 }}>{q.units?.length || 0}</Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ink4 }}>
          {rep || 'Unassigned'} · {fmtDate(q.quoteDate || q.createdAt)}
        </Text>
        {!readOnly && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <LinkText label="Edit" onPress={() => actions.open(q)} />
            {open && !q.contract && <LinkText label="Not taken" color={COLORS.warnInk} onPress={() => actions.notTaken(q)} />}
            {q.status === 'rejected' && <LinkText label="Reopen" onPress={() => actions.reopen(q)} />}
            <Pressable onPress={() => actions.del(q)} hitSlop={8} accessibilityLabel={`Delete ${q.quoteNo}`}>
              <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
            </Pressable>
          </View>
        )}
      </View>
    </PressableScale>
  )
})

function DeletedList({ readOnly, refreshing, onRefresh, onRestored }: { readOnly: boolean; refreshing: boolean; onRefresh: () => void; onRestored: () => void }) {
  const deleted = useQuery({ queryKey: ['quotes-deleted'], queryFn: bookingApi.deleted })
  const restore = useMutation({
    mutationFn: (id: string) => bookingApi.restore(id),
    onSuccess: (r) => { onRestored(); notify('Restored', `${r.quoteNo} is back in Quotations.`) },
    onError: (e) => notify('Could not restore', apiError(e)),
  })
  const ask = useCallback((d: DeletedQuote) => confirmAction(`Restore ${d.quoteNo}?`, 'It goes back to Quotations and holds its units again.', 'Restore', () => restore.mutate(d.id)), [restore])

  if (deleted.isLoading) return <ActivityIndicator color={COLORS.purple600} style={{ marginTop: 40 }} />
  if (deleted.isError) return <ErrorState text={apiError(deleted.error)} onRetry={() => deleted.refetch()} />
  return (
    <FlatList
      data={deleted.data ?? []}
      keyExtractor={(d) => d.id}
      contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.purple600} />}
      renderItem={({ item: d }) => (
        <View style={{ backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.lineSoft, padding: 14, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink3 }}>{d.quoteNo}</Text>
            <Chip small label={statusLabel(d.status)} tone={STATUS_TONE[d.status] ?? STATUS_TONE.draft} />
            <View style={{ flex: 1 }} />
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>{AED(d.total || 0)}</Text>
          </View>
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14.5, color: COLORS.ink }}>{d.customer || '—'}</Text>
          <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>
            {[d.units.join(', '), `deleted ${fmtDate(d.deletedAt)}${d.deletedBy ? ` by ${d.deletedBy}` : ''}`].filter(Boolean).join(' · ')}
          </Text>
          {!readOnly && (
            <View style={{ alignSelf: 'flex-start', marginTop: 4 }}>
              {d.customerDeleted
                ? <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.warnInk }}>The customer was deleted too — restore them first on the web.</Text>
                : <LinkText label={restore.isPending && restore.variables === d.id ? 'Restoring…' : 'Restore'} onPress={() => ask(d)} />}
            </View>
          )}
        </View>
      )}
      ListEmptyComponent={<Text style={{ textAlign: 'center', padding: 32, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3 }}>Nothing has been deleted.</Text>}
    />
  )
}

function ErrorState({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <View style={{ alignItems: 'center', padding: 32, gap: 10 }}>
      <Ionicons name="cloud-offline-outline" size={32} color={COLORS.ink4} />
      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.danger, textAlign: 'center' }}>{text}</Text>
      <LinkText label="Try again" onPress={onRetry} />
    </View>
  )
}
