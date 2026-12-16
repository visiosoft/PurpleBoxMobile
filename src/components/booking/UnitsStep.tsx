import { useMemo, useState } from 'react'
import { View, Text, ScrollView, ActivityIndicator, Pressable } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import {
  bookingApi, WEEK_OPTIONS, addWeeksISO, daysBetween, termWeeks, fmtLongDate, money, AED,
  unitAmount, rateNote, dubaiToday, type AvailableUnit, type UnitRow,
} from '../../lib/booking'
import { apiError } from '../../lib/api'
import { COLORS, FONTS } from '../../lib/theme'
import PressableScale from '../PressableScale'
import DiscountSteps from './DiscountSteps'
import { Banner, Card, Chip, DateField, Field, Input, NumInput, labelStyle, mutedText } from './ui'

type UnitFilter = 'available' | 'free' | 'rented' | 'reserved' | 'booked' | 'all'
const UNIT_FILTERS: { key: UnitFilter; label: string }[] = [
  { key: 'available', label: 'Available' }, { key: 'free', label: 'Free in period' }, { key: 'rented', label: 'Rented' },
  { key: 'reserved', label: 'Reserved' }, { key: 'booked', label: 'Booked in period' }, { key: 'all', label: 'All' },
]
const PAGE = 40

/**
 * Step 2 — the rental period, then the units for it. The list only appears
 * once there is a period, because availability depends on it. Each picked
 * unit carries its own dates, rate and discounts, priced as the server will.
 */
export default function UnitsStep({ from, to, customEnd, setPeriod, units, setUnits, customerId, defaultSize, unitParam, readOnly }: {
  from: string
  to: string
  customEnd: boolean
  setPeriod: (from: string, to: string, customEnd: boolean) => void
  units: UnitRow[]
  setUnits: (fn: (u: UnitRow[]) => UnitRow[]) => void
  customerId?: string
  defaultSize: number
  unitParam?: string
  readOnly: boolean
}) {
  const [filter, setFilter] = useState<UnitFilter>('available')
  const [size, setSize] = useState<number | null>(defaultSize || null)
  const [floor, setFloor] = useState('')
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(PAGE)

  const rangeDays = daysBetween(from, to)
  const stayDays = rangeDays > 0 ? rangeDays + 1 : 0
  const derivedWeeks = stayDays > 0 && stayDays % 7 === 0 ? stayDays / 7 : null
  const weeksChip = customEnd ? null : derivedWeeks && WEEK_OPTIONS.includes(derivedWeeks) ? derivedWeeks : null
  const showCustom = customEnd || (!!to && !weeksChip)
  const ready = !!from && !!to && to > from

  const all = useQuery({
    queryKey: ['available-units', from, to, customerId ?? ''],
    queryFn: () => bookingApi.availableUnits(from, to, customerId),
    enabled: ready && !readOnly,
  })

  const addUnit = (u: AvailableUnit) => setUnits((prev) => (prev.some((r) => r.unitId === u._id) ? prev : [...prev, {
    unitId: u._id, unitNumber: u.unitNumber, sizeSqf: u.sizeSqf, floor: u.floor,
    startDate: from, endDate: to, rate: u.price || 0, discountPct: u.discountPct || 0,
    restDiscountPct: 0, midDiscountPct: null, discountPlan: [],
  }]))

  // The unit the rep started from, added once the list is in.
  const [preselected, setPreselected] = useState(!unitParam)
  if (!preselected && all.data) {
    setPreselected(true)
    const u = all.data.find((x) => x._id === unitParam || x.unitNumber === unitParam)
    if (u) addUnit(u)
  }

  const sizes = useMemo(() => [...new Set((all.data ?? []).map((u) => u.sizeSqf))].sort((a, b) => a - b), [all.data])
  const floors = useMemo(() => [...new Set([...(all.data ?? []).map((u) => u.floor).filter(Boolean), 'F1', 'F2', 'F3', 'Shed'])].sort(), [all.data])
  const sizeOn = size && sizes.includes(size) ? size : null
  const selected = new Set(units.map((u) => u.unitId))
  const list = (all.data ?? []).filter((u) => {
    if (search && !u.unitNumber.toLowerCase().includes(search.trim().toLowerCase())) return false
    if (sizeOn && u.sizeSqf !== sizeOn) return false
    if (floor && u.floor !== floor) return false
    switch (filter) {
      case 'free': return !u.bookedInPeriod && u.status !== 'maintenance'
      case 'available': return u.status === 'available'
      case 'rented': return u.status === 'occupied'
      case 'reserved': return u.status === 'reserved'
      case 'booked': return Boolean(u.bookedInPeriod)
      default: return true
    }
  })
  const reset = () => setShown(PAGE)

  return (
    <>
      <Card title="Units" subtitle="Set the rental period, then search and pick units">
        <Text style={labelStyle}>Rental period</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field label="Start Date" style={{ flex: 1 }}>
            <DateField value={from} min={dubaiToday()} disabled={readOnly}
              onChange={(d) => setPeriod(d, !customEnd && derivedWeeks ? addWeeksISO(d, derivedWeeks) : to, customEnd)} />
          </Field>
          {showCustom && (
            <Field label="End Date" style={{ flex: 1 }}>
              <DateField value={to} min={from} placeholder="Pick the end" disabled={readOnly} onChange={(d) => setPeriod(from, d, true)} />
            </Field>
          )}
        </View>
        <Text style={[labelStyle, { marginTop: 14 }]}>Duration</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {WEEK_OPTIONS.map((w) => (
            <Chip key={w} label={`${w} wks`} active={weeksChip === w} onPress={readOnly ? undefined : () => setPeriod(from || dubaiToday(), addWeeksISO(from || dubaiToday(), w), false)} />
          ))}
          <Chip label="Custom end date" active={showCustom} onPress={readOnly ? undefined : () => setPeriod(from, to, true)} />
        </ScrollView>
        {!!from && !!to && (
          rangeDays <= 0
            ? <Text style={{ marginTop: 10, fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: COLORS.danger }}>The end date must be after the start date</Text>
            : (
              <Text style={{ marginTop: 10, ...mutedText }}>
                Ends on <Text style={{ fontFamily: FONTS.bodyBold, color: COLORS.ink }}>{fmtLongDate(to)}</Text>
                {' '}· {stayDays} day{stayDays !== 1 ? 's' : ''} · {Math.ceil(rangeDays / 7)} week{Math.ceil(rangeDays / 7) !== 1 ? 's' : ''}
              </Text>
            )
        )}
        {!to && <Text style={{ marginTop: 10, ...mutedText }}>Pick how long — the units show once the period is set.</Text>}
      </Card>

      {units.length > 0 && (
        <Card title={`Selected units (${units.length})`} subtitle="Rate is per 4 weeks">
          <View style={{ gap: 12 }}>
            {units.map((u, i) => <SelectedUnit key={u.unitId} u={u} readOnly={readOnly}
              set={(patch) => setUnits((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))}
              remove={() => setUnits((rows) => rows.filter((_, j) => j !== i))} />)}
          </View>
        </Card>
      )}

      {ready && !readOnly && (
        <Card title="Pick units">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {UNIT_FILTERS.map((f) => <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => { setFilter(f.key); reset() }} />)}
          </ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, height: 44, borderRadius: 15, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 12 }}>
            <Ionicons name="search" size={15} color={COLORS.ink4} />
            <Input value={search} onChangeText={(t) => { setSearch(t); reset() }} placeholder="Unit number" autoCapitalize="characters"
              style={{ flex: 1, borderWidth: 0, minHeight: 40, paddingHorizontal: 0 }} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 10 }}>
            <Chip label="All sizes" active={!sizeOn} onPress={() => { setSize(null); reset() }} />
            {sizes.map((s) => <Chip key={s} label={`${s} sqft`} active={sizeOn === s} onPress={() => { setSize(s); reset() }} />)}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 8 }}>
            <Chip label="All floors" active={!floor} onPress={() => { setFloor(''); reset() }} />
            {floors.map((f) => <Chip key={f} label={f} active={floor === f} onPress={() => { setFloor(f); reset() }} />)}
          </ScrollView>

          {all.isLoading ? (
            <ActivityIndicator color={COLORS.purple600} style={{ marginVertical: 24 }} />
          ) : all.isError ? (
            <View style={{ marginTop: 12 }}><Banner kind="error" text={apiError(all.error)} action={{ label: 'Retry', onPress: () => all.refetch() }} /></View>
          ) : (
            <>
              <Text style={{ marginTop: 12, fontFamily: FONTS.bodyBold, fontSize: 11.5, color: COLORS.ink3 }}>{list.length} unit{list.length === 1 ? '' : 's'}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, marginTop: 8 }}>
                {list.slice(0, shown).map((u) => {
                  const on = selected.has(u._id)
                  const blocked = u.status === 'maintenance'
                  const badge = u.bookedInPeriod ? ['Booked', '#FEE2E2', '#B91C1C'] : u.status === 'occupied' ? ['Rented', '#FEE2E2', '#B91C1C']
                    : u.status === 'reserved' ? ['Reserved', '#FEF3C7', '#B45309'] : blocked ? ['Maintenance', COLORS.control, COLORS.ink3] : ['Available', '#D1FAE5', '#047857']
                  // The width sits on a plain wrapper: PressableScale puts a percentage width on both of its layers.
                  return (
                    <View key={u._id} style={{ width: '48.8%' }}>
                    <PressableScale
                      disabled={blocked}
                      accessibilityLabel={`${u.unitNumber}, ${on ? 'selected' : badge[0]}`}
                      onPress={() => (on ? setUnits((rows) => rows.filter((r) => r.unitId !== u._id)) : addUnit(u))}
                      style={{
                        padding: 12, borderRadius: 14, borderWidth: on ? 2 : 1,
                        borderColor: on ? COLORS.purple600 : COLORS.line, backgroundColor: on ? COLORS.purple50 : '#fff', opacity: blocked ? 0.5 : 1,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                        <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONTS.display, fontSize: 16, color: COLORS.ink }}>{u.unitNumber}</Text>
                        {on ? <Ionicons name="checkmark-circle" size={19} color={COLORS.purple600} /> : (
                          <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, backgroundColor: badge[1] }}>
                            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 9.5, color: badge[2] }}>{badge[0]}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={{ marginTop: 2, fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{u.sizeSqf} sqft · Floor {u.floor || '—'}</Text>
                      <Text style={{ marginTop: 6, fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.ink }}>{money(u.price || 0)} AED/4wk</Text>
                    </PressableScale>
                    </View>
                  )
                })}
              </View>
              {list.length > shown && (
                <Pressable onPress={() => setShown((n) => n + PAGE)} style={{ alignSelf: 'center', marginTop: 12, padding: 8 }}>
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.purple600 }}>Show more ({list.length - shown})</Text>
                </Pressable>
              )}
              {list.length === 0 && (
                <Text style={{ marginTop: 12, textAlign: 'center', ...mutedText }}>No units match these filters. Try “Free in period”, another size or floor.</Text>
              )}
            </>
          )}
        </Card>
      )}
    </>
  )
}

function SelectedUnit({ u, set, remove, readOnly }: { u: UnitRow; set: (p: Partial<UnitRow>) => void; remove: () => void; readOnly: boolean }) {
  const tw = termWeeks(u.startDate, u.endDate)
  const simple = !u.discountPlan.length
  return (
    <View style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14.5, color: COLORS.ink }}>
          {u.unitNumber} <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>· {u.sizeSqf} sqft · Floor {u.floor || '—'}</Text>
        </Text>
        {!readOnly && (
          <Pressable onPress={remove} hitSlop={10} accessibilityLabel={`Remove ${u.unitNumber}`}>
            <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
          </Pressable>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Field label="Start" style={{ flex: 1 }}><DateField compact value={u.startDate} disabled={readOnly} onChange={(d) => set({ startDate: d })} /></Field>
        <Field label="End" style={{ flex: 1 }}><DateField compact value={u.endDate} min={u.startDate} disabled={readOnly} onChange={(d) => set({ endDate: d })} /></Field>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Field label="Rate / 4 wks" style={{ flexGrow: 1, flexBasis: '45%' }}>
          <NumInput value={u.rate} onChange={(n) => set({ rate: n ?? 0 })} label={`${u.unitNumber} rate per 4 weeks`} />
        </Field>
        {simple && (
          <>
            <Field label="Disc first 4 wks %" style={{ flexGrow: 1, flexBasis: '45%' }}>
              <NumInput value={u.discountPct} onChange={(n) => set({ discountPct: Math.min(100, n ?? 0) })} label="Discount first 4 weeks" />
            </Field>
            <Field label="Disc wks 5–8 %" style={{ flexGrow: 1, flexBasis: '45%' }}>
              <NumInput value={u.midDiscountPct} allowEmpty placeholder="same as after" onChange={(n) => set({ midDiscountPct: n === null ? null : Math.min(100, n) })} label="Discount weeks 5 to 8" />
            </Field>
            <Field label={u.midDiscountPct != null ? 'Disc after 8 wks %' : 'Disc after 4 wks %'} style={{ flexGrow: 1, flexBasis: '45%' }}>
              <NumInput value={u.restDiscountPct} onChange={(n) => set({ restDiscountPct: Math.min(100, n ?? 0) })} label="Discount for the rest of the term" />
            </Field>
          </>
        )}
      </View>
      {!readOnly && (
        <DiscountSteps plan={u.discountPlan} weeks={tw} onChange={(p) => set({ discountPlan: p })}
          from={{ first: u.discountPct, mid: u.midDiscountPct, rest: u.restDiscountPct }} />
      )}
      {tw > 0 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
          <Text style={{ flex: 1, fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{rateNote(u)}</Text>
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>{AED(unitAmount(u))}</Text>
        </View>
      ) : (
        <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.danger }}>Set a start and an end after it.</Text>
      )}
    </View>
  )
}
