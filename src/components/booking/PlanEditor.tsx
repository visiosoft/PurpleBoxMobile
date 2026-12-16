import { View, Text, Pressable, ScrollView } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS } from '../../lib/theme'
import { AED, addDaysISO, fmtDate, r2, type PlanPreview, type PlanRow } from '../../lib/booking'
import { Chip, DateField, Input, LinkText, NumInput, mutedText } from './ui'

/**
 * The payment plan on the Quotation step — the web's PaymentPlan.tsx
 * (instalments) and AgreementPlanEditor.tsx (the plan worked out from the
 * quotation by POST /quotes/plan-preview, editable). The contract uses it.
 */

const addMonths = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10) }

/** Paying in agreed instalments: amount, due date, what for. */
export function InstalmentRows({ rows, onChange, firstDate, disabled }: { rows: PlanRow[]; onChange: (r: PlanRow[]) => void; firstDate: string; disabled?: boolean }) {
  const sum = r2(rows.reduce((t, r) => t + (Number(r.amount) || 0), 0))
  const set = (i: number, patch: Partial<PlanRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  return (
    <View style={{ gap: 10 }}>
      {rows.map((r, i) => (
        <PlanRowEditor key={i} i={i} row={r} disabled={disabled} onChange={(p) => set(i, p)} onRemove={() => onChange(rows.filter((_, k) => k !== i))} />
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {!disabled && <LinkText label="+ Add a payment" onPress={() => {
          const last = rows[rows.length - 1]
          onChange([...rows, { amount: '', dueDate: last?.dueDate ? addMonths(last.dueDate, 1) : firstDate, notes: '' }])
        }} />}
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.ink }}>Total {AED(sum)}</Text>
      </View>
    </View>
  )
}

/** How many weeks the first payment covers: 4 (standard) up to the whole stay. */
export function UpfrontPicker({ value, max, onChange, disabled, busy }: { value: number; max: number; onChange: (w: number) => void; disabled?: boolean; busy?: boolean }) {
  const choices = [4, 8, 12, 16, 24, 32, 40, 48].filter((w) => w < max)
  if (!choices.includes(max)) choices.push(max)
  const months = (w: number) => (w % 4 === 0 ? `${w / 4} month${w === 4 ? '' : 's'}` : `${w} weeks`)
  const shown = Math.min(Math.max(4, value), max)
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.ink }}>First payment covers{busy ? ' · updating…' : ''}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {choices.map((w) => (
          <Chip key={w} active={shown === w} onPress={disabled ? undefined : () => onChange(w)}
            label={`${w} weeks · ${months(w)}${w === 4 ? ' standard' : w === max && w > 4 ? ' (whole stay)' : ''}`} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={mutedText}>Or exactly</Text>
        <WeeksSetter disabled={disabled} current={shown} max={max} onSet={onChange} />
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.ink }}>{shown} weeks</Text>
      </View>
    </View>
  )
}

/** A typed number of weeks, applied with a tap so a half-typed one does not reprice the invoice. */
function WeeksSetter({ current, max, onSet, disabled }: { current: number; max: number; onSet: (w: number) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      <Pressable disabled={disabled || current <= 4} onPress={() => onSet(Math.max(4, current - 1))} hitSlop={6}
        style={{ width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center', opacity: disabled || current <= 4 ? 0.4 : 1 }}>
        <Ionicons name="remove" size={16} color={COLORS.ink} />
      </Pressable>
      <Pressable disabled={disabled || current >= max} onPress={() => onSet(Math.min(max, current + 1))} hitSlop={6}
        style={{ width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center', opacity: disabled || current >= max ? 0.4 : 1 }}>
        <Ionicons name="add" size={16} color={COLORS.ink} />
      </Pressable>
    </View>
  )
}

/** The plan worked out from the quotation; the first edit copies it into `rows`, which then win. */
export function AgreementPlan({ preview, loading, rows, onChange, disabled }: {
  preview?: PlanPreview; loading?: boolean; rows: PlanRow[]; onChange: (rows: PlanRow[]) => void; disabled?: boolean
}) {
  const edited = rows.length > 0
  const shownRows: PlanRow[] = edited ? rows : (preview?.rows || []).map((r) => ({ dueDate: r.dueDate, amount: r.amount, notes: r.notes }))
  const sum = r2(shownRows.reduce((t, r) => t + (Number(r.amount) || 0), 0))
  const diff = preview ? r2(sum - preview.total) : 0
  const edit = (fn: (rs: PlanRow[]) => PlanRow[]) => onChange(fn(shownRows.map((r) => ({ ...r }))))

  if (!shownRows.length) {
    return <Text style={mutedText}>{loading ? 'Working out the plan…' : 'Pick units and dates — the plan is worked out from them.'}</Text>
  }
  return (
    <View style={{ gap: 10 }}>
      {shownRows.map((r, i) => (
        <PlanRowEditor key={i} i={i} row={r} disabled={disabled} first={i === 0}
          onChange={(p) => edit((rs) => rs.map((x, k) => (k === i ? { ...x, ...p } : x)))}
          onRemove={shownRows.length > 1 ? () => edit((rs) => rs.filter((_, k) => k !== i)) : undefined} />
      ))}
      {!!preview?.covered && (
        <Text style={mutedText}>Weeks {preview.covered.from}–{preview.covered.to}: covered by the advance (from {fmtDate(preview.covered.dueDate)})</Text>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
        {!disabled && (
          <LinkText label="+ Add a payment" onPress={() => edit((rs) => [...rs, { dueDate: rs.length ? addDaysISO(rs[rs.length - 1].dueDate || rs[0].dueDate, 28) : '', amount: '', notes: '' }])} />
        )}
        {edited && !disabled && <LinkText label="Back to the quotation's plan" color={COLORS.ink3} onPress={() => onChange([])} />}
        <View style={{ flex: 1 }} />
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.ink }}>Total {AED(sum)}</Text>
      </View>
      {edited && preview && Math.abs(diff) >= 0.01 && (
        <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.warnInk, backgroundColor: COLORS.warnTintSoft, padding: 8, borderRadius: 8 }}>
          The plan adds up to {AED(sum)} — {AED(Math.abs(diff))} {diff > 0 ? 'more' : 'less'} than the quotation’s {AED(preview.total)}.
        </Text>
      )}
      {edited && <Text style={{ ...mutedText, fontSize: 11.5 }}>Edited — the contract will use this plan.</Text>}
    </View>
  )
}

function PlanRowEditor({ i, row, onChange, onRemove, disabled, first }: {
  i: number; row: PlanRow; onChange: (p: Partial<PlanRow>) => void; onRemove?: () => void; disabled?: boolean; first?: boolean
}) {
  return (
    <View style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: first ? COLORS.purple200 : COLORS.line, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: first ? COLORS.ink : COLORS.ink3, width: 20 }}>{i + 1}</Text>
        <View style={{ flex: 1.2 }}><DateField compact value={row.dueDate} disabled={disabled} onChange={(d) => onChange({ dueDate: d })} /></View>
        <View style={{ flex: 1 }}>
          <NumInput value={row.amount === '' ? null : row.amount} allowEmpty placeholder="Amount" label={`Payment ${i + 1} amount`}
            onChange={(n) => onChange({ amount: n === null ? '' : n })} style={{ textAlign: 'right', fontFamily: first ? FONTS.bodyBold : FONTS.body }} />
        </View>
        {!!onRemove && !disabled && (
          <Pressable onPress={onRemove} hitSlop={8} accessibilityLabel={`Remove payment ${i + 1}`}>
            <Ionicons name="close" size={17} color={COLORS.ink3} />
          </Pressable>
        )}
      </View>
      <Input value={row.notes} editable={!disabled} onChangeText={(t) => onChange({ notes: t })} placeholder="What for (optional)" style={{ minHeight: 38, fontSize: 13 }} />
    </View>
  )
}
