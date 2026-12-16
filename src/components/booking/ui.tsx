import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View, Text, Pressable, ActivityIndicator, TextInput, Platform, Linking, Share, type TextInputProps } from 'react-native'
import DateTimePicker from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS, RADII } from '../../lib/theme'
import { fmtDate, isoOf } from '../../lib/booking'
import PressableScale from '../PressableScale'

/** The small building blocks Book Unit's hub and wizard share. Light theme only, as the rest of the app. */

export const inputStyle = {
  minHeight: 44, borderRadius: RADII.input, borderWidth: 1, borderColor: COLORS.line, backgroundColor: '#fff',
  paddingHorizontal: 12, fontFamily: FONTS.body, fontSize: 14, color: COLORS.ink,
}
export const labelStyle = { fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.5, textTransform: 'uppercase' as const, color: COLORS.ink4, marginBottom: 8 }
export const smallLabel = { fontFamily: FONTS.bodyBold, fontSize: 10.5, color: COLORS.ink4, marginBottom: 4 }
export const mutedText = { fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }

/** Digits and one point, as a number; '' stays 0. */
export const num = (t: string) => {
  const clean = t.replace(/[^\d.]/g, '')
  const n = Number(clean)
  return Number.isFinite(n) ? n : 0
}

export function Card({ title, subtitle, right, children, tone }: {
  title?: string; subtitle?: string; right?: ReactNode; children: ReactNode; tone?: 'accent' | 'success' | 'muted'
}) {
  const border = tone === 'accent' ? COLORS.purple600 : tone === 'success' ? '#A7F3D0' : COLORS.lineSoft
  const bg = tone === 'success' ? '#F0FDF4' : tone === 'muted' ? COLORS.surfaceAlt : '#fff'
  return (
    <View style={{ backgroundColor: bg, borderRadius: 18, borderWidth: tone === 'accent' ? 2 : 1, borderColor: border, padding: 16 }}>
      {(!!title || !!right) && (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flex: 1 }}>
            {!!title && <Text style={{ fontFamily: FONTS.display, fontSize: 16.5, color: COLORS.ink }}>{title}</Text>}
            {!!subtitle && <Text style={{ marginTop: 2, ...mutedText, fontSize: 12 }}>{subtitle}</Text>}
          </View>
          {right}
        </View>
      )}
      <View style={{ marginTop: title || right ? 12 : 0 }}>{children}</View>
    </View>
  )
}

export function Line({ label, value, bold, color }: { label: string; value: string; bold?: boolean; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 }}>
      <Text style={{ flexShrink: 1, fontFamily: bold ? FONTS.bodyBold : FONTS.body, fontSize: bold ? 15 : 13, color: bold ? COLORS.ink : COLORS.ink3 }}>{label}</Text>
      <Text style={{ flexShrink: 1, textAlign: 'right', fontFamily: FONTS.bodyBold, fontSize: bold ? 15 : 13, color: color ?? COLORS.ink }}>{value}</Text>
    </View>
  )
}

/** A line of the total that can be taken off this quote and put back. */
export function ToggleLine({ on, label, value, offText, addText = '+ Add back', onToggle, disabled }: {
  on: boolean; label: string; value: string; offText: string; addText?: string; onToggle: (v: boolean) => void; disabled?: boolean
}) {
  return on ? (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, gap: 8 }}>
      <Text style={{ flexShrink: 1, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.ink }}>{value}</Text>
        <Pressable disabled={disabled} onPress={() => onToggle(false)} hitSlop={10} accessibilityLabel={`Remove ${label}`}>
          <Ionicons name="close-circle" size={18} color={COLORS.danger} />
        </Pressable>
      </View>
    </View>
  ) : (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, gap: 8 }}>
      <Text style={{ flexShrink: 1, fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink4 }}>{offText}</Text>
      <Pressable disabled={disabled} onPress={() => onToggle(true)} hitSlop={10}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>{addText}</Text>
      </Pressable>
    </View>
  )
}

export function Chip({ label, active, onPress, tone, small }: {
  label: string; active?: boolean; onPress?: () => void; tone?: { bg: string; fg: string }; small?: boolean
}) {
  const bg = tone?.bg ?? (active ? COLORS.purple600 : '#fff')
  const fg = tone?.fg ?? (active ? '#fff' : COLORS.ink2)
  const body = (
    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: small ? 10.5 : 12.5, color: fg }}>{label}</Text>
  )
  const style = {
    paddingHorizontal: small ? 8 : 13, height: small ? 22 : 34, borderRadius: 999, alignItems: 'center' as const, justifyContent: 'center' as const,
    backgroundColor: bg, borderWidth: tone ? 0 : 1, borderColor: active ? COLORS.purple600 : COLORS.line,
  }
  if (!onPress) return <View style={style}>{body}</View>
  return <PressableScale onPress={onPress} style={style}>{body}</PressableScale>
}

type IconName = keyof typeof Ionicons.glyphMap

export function PrimaryButton({ label, icon, busy, disabled, onPress, color, full }: {
  label: string; icon?: IconName; busy?: boolean; disabled?: boolean; onPress: () => void; color?: string; full?: boolean
}) {
  const off = disabled || busy
  return (
    <PressableScale
      onPress={onPress}
      disabled={off}
      style={{
        height: 46, paddingHorizontal: 16, borderRadius: 14, backgroundColor: color ?? COLORS.purple600,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: off ? 0.5 : 1,
        ...(full ? { alignSelf: 'stretch' as const } : {}),
      }}
    >
      {busy ? <ActivityIndicator color="#fff" /> : !!icon && <Ionicons name={icon} size={16} color="#fff" />}
      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONTS.bodyBold, fontSize: 14, color: '#fff' }}>{label}</Text>
    </PressableScale>
  )
}

export function SecondaryButton({ label, icon, busy, disabled, onPress, color, grow }: {
  label: string; icon?: IconName; busy?: boolean; disabled?: boolean; onPress: () => void; color?: string; grow?: boolean
}) {
  const off = disabled || busy
  return (
    <PressableScale
      onPress={onPress}
      disabled={off}
      style={{
        flexGrow: grow ? 1 : 0, flexBasis: grow ? 0 : undefined, height: 46, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line,
        backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: off ? 0.5 : 1,
      }}
    >
      {busy ? <ActivityIndicator color={COLORS.purple600} /> : !!icon && <Ionicons name={icon} size={16} color={color ?? COLORS.purple600} />}
      <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONTS.bodyBold, fontSize: 13.5, color: color ?? COLORS.ink2 }}>{label}</Text>
    </PressableScale>
  )
}

export function LinkText({ label, onPress, color, disabled }: { label: string; onPress: () => void; color?: string; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} style={{ opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: color ?? COLORS.purple600 }}>{label}</Text>
    </Pressable>
  )
}

/** A green "done" line, an amber warning, or a red error. */
export function Banner({ kind, text, action }: { kind: 'ok' | 'warn' | 'error'; text: string; action?: { label: string; onPress: () => void; color?: string } }) {
  const c = kind === 'ok' ? [COLORS.successTint, COLORS.success] : kind === 'warn' ? [COLORS.warnTint, COLORS.warnInk] : [COLORS.dangerTint, COLORS.danger]
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, backgroundColor: c[0] }}>
      {kind === 'ok' && <Ionicons name="checkmark-circle" size={17} color={c[1]} />}
      <Text style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 13, color: c[1] }}>{text}</Text>
      {!!action && (
        <Pressable onPress={action.onPress} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: action.color ?? COLORS.purple600 }}>
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: '#fff' }}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  )
}

export function Field({ label, children, style }: { label: string; children: ReactNode; style?: object }) {
  return (
    <View style={style}>
      <Text style={smallLabel}>{label}</Text>
      {children}
    </View>
  )
}

export function Input(props: TextInputProps) {
  return <TextInput placeholderTextColor={COLORS.ink4} {...props} style={[inputStyle, props.multiline ? { minHeight: 72, paddingTop: 10, textAlignVertical: 'top' } : null, props.style]} />
}

/** A number box that keeps what is typed (so "12." can become "12.5") and reports the number. */
export function NumInput({ value, onChange, placeholder, allowEmpty, style, label }: {
  value: number | null | ''; onChange: (n: number | null) => void; placeholder?: string; allowEmpty?: boolean; style?: object; label?: string
}) {
  const shown = value === null || value === '' || (value === 0 && !allowEmpty) ? '' : String(value)
  const [text, setText] = useState(shown)
  // Follow a change made elsewhere (a reset, a prefill), not the one just typed here.
  const emitted = useRef<number | null | ''>(value)
  useEffect(() => {
    if (value !== emitted.current) { emitted.current = value; setText(shown) }
  }, [value, shown])
  return (
    <Input
      accessibilityLabel={label}
      value={text}
      onChangeText={(t) => {
        const clean = t.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
        setText(clean)
        const n = clean === '' ? (allowEmpty ? null : 0) : num(clean)
        emitted.current = n
        onChange(n)
      }}
      keyboardType="decimal-pad"
      placeholder={placeholder ?? '0'}
      style={style}
    />
  )
}

/** A date shown as "17 Dec 2026"; tapping opens the phone's own date picker. */
export function DateField({ value, onChange, min, placeholder, disabled, compact }: {
  value: string; onChange: (iso: string) => void; min?: string; placeholder?: string; disabled?: boolean; compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <PressableScale
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[inputStyle, { flexDirection: 'row', alignItems: 'center', gap: 6, opacity: disabled ? 0.6 : 1, paddingHorizontal: compact ? 8 : 12 }]}
      >
        <Ionicons name="calendar-outline" size={15} color={COLORS.purple600} />
        <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONTS.bodyMedium, fontSize: compact ? 12.5 : 14, color: value ? COLORS.ink : COLORS.ink4 }}>
          {value ? fmtDate(value) : placeholder ?? 'Pick a date'}
        </Text>
      </PressableScale>
      {open && (
        <DateTimePicker
          value={new Date(`${value || min || isoOf(new Date())}T00:00:00`)}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          minimumDate={min ? new Date(`${min}T00:00:00`) : undefined}
          onChange={(event, date) => {
            setOpen(false)
            if (event.type === 'set' && date) onChange(isoOf(date))
          }}
        />
      )}
    </>
  )
}

/** Copy text: the clipboard when this build has it, else the share sheet. */
export async function copyText(text: string): Promise<'copied' | 'shared'> {
  try {
    const Clipboard = await import('expo-clipboard')
    await Clipboard.setStringAsync(text)
    return 'copied'
  } catch {
    await Share.share({ message: text })
    return 'shared'
  }
}

export function shareText(text: string) {
  return Share.share({ message: text })
}

export function openUrl(url: string) {
  return Linking.openURL(url)
}

/** Profile completeness, coloured as on the web. */
export function profileTone(pct: number) {
  return pct === 100 ? { bg: '#ECFDF5', fg: '#065F46' } : pct >= 60 ? { bg: '#FFFBEB', fg: '#92400E' } : { bg: '#FEF2F2', fg: '#991B1B' }
}

export const STATUS_TONE: Record<string, { bg: string; fg: string }> = {
  draft: { bg: COLORS.control, fg: COLORS.ink3 },
  sent: { bg: '#DBEAFE', fg: '#1D4ED8' },
  accepted: { bg: '#D1FAE5', fg: '#047857' },
  rejected: { bg: '#FEE2E2', fg: '#B91C1C' },
  expired: { bg: '#FEF3C7', fg: '#B45309' },
  active: { bg: '#D1FAE5', fg: '#047857' },
  cancelled: { bg: '#FEE2E2', fg: '#B91C1C' },
  pending_signature: { bg: '#DBEAFE', fg: '#1D4ED8' },
}
