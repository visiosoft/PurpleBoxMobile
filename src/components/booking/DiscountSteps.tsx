import { View, Text, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS } from '../../lib/theme'
import type { Step } from '../../lib/booking'
import { NumInput, LinkText } from './ui'

/**
 * Discount steps of any length — "5% for 6 weeks, then 8% for 10 weeks, then
 * the normal price" — the web's components/DiscountSteps.tsx. Empty: the three
 * simple boxes apply, and this is only the link that switches to steps.
 */
export default function DiscountSteps({ plan, weeks, onChange, from }: {
  plan: Step[]
  weeks: number
  onChange: (plan: Step[]) => void
  from: { first: number; mid: number | null; rest: number }
}) {
  if (!plan.length) {
    const start = (): Step[] => [
      { weeks: 4, pct: from.first || 0 },
      ...(from.mid != null ? [{ weeks: 4, pct: from.mid }] : []),
      { weeks: 0, pct: from.rest || 0 },
    ]
    return <LinkText label="Custom discount steps…" onPress={() => onChange(start())} />
  }

  const set = (i: number, patch: Partial<Step>) => onChange(plan.map((s, k) => (k === i ? { ...s, ...patch } : s)))
  const remove = (i: number) => onChange(plan.filter((_, k) => k !== i))
  const front = plan.map((s, i) => ({ s, i })).filter(({ s }) => !s.atEnd)
  const back = plan.map((s, i) => ({ s, i })).filter(({ s }) => s.atEnd)
  const last = front.length ? front[front.length - 1].s : null
  const used = front.reduce((t, { s }) => t + (s.weeks || 0), 0)
  const endWeeks = back.reduce((t, { s }) => t + (s.weeks || 0), 0)
  const endFrom = weeks - endWeeks + 1
  const box = { width: 58, minHeight: 36, fontSize: 13, paddingHorizontal: 8 }
  const txt = { fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink }

  return (
    <View style={{ gap: 8, padding: 10, borderRadius: 12, backgroundColor: COLORS.surfaceAlt, borderWidth: 1, borderColor: COLORS.line }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink }}>Discount steps</Text>
        <LinkText label="Use the 3 simple boxes" color={COLORS.ink3} onPress={() => onChange([])} />
      </View>

      {front.map(({ s, i }, k) => {
        const startWk = front.slice(0, k).reduce((t, x) => t + (x.s.weeks || 0), 0) + 1
        const isLast = k === front.length - 1
        return (
          <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <Text style={[txt, { color: COLORS.ink3, minWidth: 70 }]}>From wk {startWk}:</Text>
            <NumInput value={s.pct} onChange={(n) => set(i, { pct: Math.min(100, n ?? 0) })} style={box} label={`Step ${k + 1} discount %`} />
            <Text style={txt}>% off</Text>
            {s.weeks ? (
              <>
                <Text style={txt}>for</Text>
                <NumInput value={s.weeks} onChange={(n) => set(i, { weeks: Math.max(1, Math.round(n ?? 1)) })} style={box} label={`Step ${k + 1} weeks`} />
                <Text style={txt}>week{s.weeks === 1 ? '' : 's'}</Text>
              </>
            ) : (
              <Text style={txt}>{back.length ? 'until the last weeks' : 'to the end of the stay'}</Text>
            )}
            {isLast && <LinkText label={s.weeks ? 'to the end' : 'set weeks'} onPress={() => set(i, { weeks: s.weeks ? 0 : 4 })} />}
            {plan.length > 1 && (
              <Pressable onPress={() => remove(i)} hitSlop={8} accessibilityLabel={`Remove step ${k + 1}`}>
                <Ionicons name="close" size={16} color={COLORS.ink3} />
              </Pressable>
            )}
          </View>
        )
      })}

      {(!last || last.weeks > 0) && weeks > used + endWeeks && (
        <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ink3, padding: 6, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.line, backgroundColor: '#fff' }}>
          Weeks {used + 1}–{weeks - endWeeks}: normal price
        </Text>
      )}

      {back.map(({ s, i }, k) => {
        const at = endFrom + back.slice(0, k).reduce((t, x) => t + (x.s.weeks || 0), 0)
        return (
          <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, padding: 6, borderRadius: 8, backgroundColor: '#F0FDF4', borderWidth: 1, borderColor: '#BBF7D0' }}>
            <Text style={[txt, { color: '#166534', fontFamily: FONTS.bodyBold }]}>Last weeks:</Text>
            <NumInput value={s.pct} onChange={(n) => set(i, { pct: Math.min(100, n ?? 0) })} style={box} label={`Last weeks step ${k + 1} discount %`} />
            <Text style={txt}>% off for the last</Text>
            <NumInput value={s.weeks} onChange={(n) => set(i, { weeks: Math.max(1, Math.round(n ?? 1)) })} style={box} label={`Last weeks step ${k + 1} weeks`} />
            <Text style={txt}>week{s.weeks === 1 ? '' : 's'}</Text>
            {weeks > 0 && <Text style={[txt, { color: COLORS.ink3 }]}>(wk {Math.max(1, at)}–{Math.max(1, at + s.weeks - 1)})</Text>}
            <Pressable onPress={() => remove(i)} hitSlop={8} accessibilityLabel={`Remove last-weeks step ${k + 1}`}>
              <Ionicons name="close" size={16} color={COLORS.ink3} />
            </Pressable>
          </View>
        )
      })}

      {weeks > 0 && used + endWeeks > weeks && (
        <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.warnInk }}>
          The steps add up to more than the {weeks}-week stay; the last weeks take their discount first.
        </Text>
      )}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        {(!last || last.weeks > 0) && plan.length < 8 && (
          <LinkText label="+ Add step" onPress={() => onChange([...plan.filter((x) => !x.atEnd), { weeks: 4, pct: 0 }, ...plan.filter((x) => x.atEnd)])} />
        )}
        {plan.length < 8 && <LinkText label="+ Discount on the last weeks" onPress={() => onChange([...plan, { weeks: 4, pct: 10, atEnd: true }])} />}
      </View>
    </View>
  )
}
