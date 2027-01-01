import { Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { AED, type CardSubscription } from '../../lib/booking'
import { COLORS, FONTS } from '../../lib/theme'
import { Banner, Card, LinkText, mutedText } from './ui'

/* Automatic card payments for the rest of a contract: choosing them on the
   payment link, and seeing how the running ones are doing. */

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export function LinkTypePicker({ sub, oneTime, onChange, disabled }: { sub: CardSubscription; oneTime: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  if (!sub.available) return <Text style={{ ...mutedText, fontSize: 12, marginTop: 12 }}>This will be a one-time link. {sub.reason}</Text>
  return (
    <View style={{ marginTop: 12, gap: 8 }} accessibilityRole="radiogroup">
      <Option on={!oneTime} disabled={disabled} onPress={() => onChange(false)} title="Subscription" text={`They pay the first payment now. Then the card is charged by itself: ${sub.text}.`} />
      <Option on={oneTime} disabled={disabled} onPress={() => onChange(true)} title="One-time" text="Charges the first payment only. You collect the later payments yourself." />
    </View>
  )
}

function Option({ on, title, text, onPress, disabled }: { on: boolean; title: string; text: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }}
      style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: on ? COLORS.purple600 : COLORS.line, backgroundColor: '#fff', opacity: disabled ? 0.6 : 1 }}>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? COLORS.purple600 : COLORS.ink3} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>{title}</Text>
        <Text style={{ ...mutedText, fontSize: 12, marginTop: 2 }}>{text}</Text>
      </View>
    </Pressable>
  )
}

const HEAD = {
  link: 'Waiting for the first payment', starting: 'Starting…', active: 'On — the card is charged by itself on each date', failed: 'Not started',
  stopped: 'Stopped — the card is not charged any more', finished: 'Finished — every payment is in',
} as const

export function AutoPaymentsCard({ sub, onStop }: { sub: NonNullable<CardSubscription['current']>; onStop?: () => void }) {
  return (
    <Card title="Automatic payments" subtitle={HEAD[sub.status]}>
      {sub.status === 'failed' && <Banner kind="warn" text={`The first payment came in, but the later ones are not automatic: ${sub.error}`} />}
      {sub.status === 'active' && sub.changed && (
        <Banner kind="warn" text="The contract’s payments were changed, but the card is still charged the amounts below, which the customer agreed to. Stop the automatic payments if they are no longer right." />
      )}
      <View style={{ marginTop: 6 }}>
        {sub.rows.map((r) => (
          <View key={r.dueDate} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink }}>{day(r.dueDate)}</Text>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: r.paidAt ? COLORS.success : COLORS.ink }}>{AED(r.charged)}{r.paidAt ? ' · paid' : ''}</Text>
            </View>
            {!!r.error && !r.paidAt && <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.danger, marginTop: 2 }}>{r.error}</Text>}
          </View>
        ))}
      </View>
      {!!onStop && ['active', 'starting', 'failed'].includes(sub.status) && <LinkText label="Stop automatic payments" color={COLORS.danger} onPress={onStop} />}
    </Card>
  )
}
