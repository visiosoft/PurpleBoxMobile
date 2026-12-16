import { View, Text, Pressable, ScrollView } from 'react-native'
import PressableScale from './PressableScale'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useAuth } from '../lib/auth'
import { COLORS, FONTS } from '../lib/theme'

export type IconName = React.ComponentProps<typeof Ionicons>['name']

/**
 * The top bar shared by Chat and Leads: your initial (opens Profile), a big
 * title, round icon buttons on the right, and a sideways row of filter tiles.
 */
export function TitleRow({ title, children }: { title: string; children?: React.ReactNode }) {
  const router = useRouter()
  const { user } = useAuth()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
      <Pressable
        onPress={() => router.push('/profile')}
        accessibilityLabel="Profile"
        style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontFamily: FONTS.display, fontSize: 14, color: COLORS.purple600 }}>
          {(user?.name ?? '?').trim().slice(0, 1).toUpperCase()}
        </Text>
      </Pressable>
      <Text style={{ flex: 1, fontFamily: FONTS.display, fontSize: 28, lineHeight: 36, letterSpacing: -0.5, color: COLORS.ink }}>{title}</Text>
      {children}
    </View>
  )
}

/** A round icon button for the title row; `active` tints it, `dot` marks a filter in use. */
export function HeaderIconButton({ icon, label, onPress, active, dot }: {
  icon: IconName; label: string; onPress: () => void; active?: boolean; dot?: boolean
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={{
        width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
        backgroundColor: active ? COLORS.purple100 : 'transparent' }}
    >
      <Ionicons name={icon} size={22} color={active ? COLORS.purple600 : COLORS.ink} />
      {dot && (
        <View style={{ position: 'absolute', top: 7, right: 7, width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.purple600, borderWidth: 1.5, borderColor: COLORS.white }} />
      )}
    </PressableScale>
  )
}

export function FilterTiles({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
      {children}
    </ScrollView>
  )
}

export function FilterTile({ icon, label, count, active, onPress }: {
  icon: IconName; label: string; count?: number; active: boolean; onPress: () => void
}) {
  const fg = active ? COLORS.purple600 : COLORS.ink2
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count != null ? `${label}, ${count}` : label}
      accessibilityState={{ selected: active }}
      style={{
        minWidth: 72, height: 60, paddingHorizontal: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 4,
        backgroundColor: active ? COLORS.purple100 : COLORS.surfaceAlt,
        borderWidth: 1, borderColor: active ? COLORS.purple200 : COLORS.lineSoft,
      }}
    >
      <Ionicons name={icon} size={20} color={fg} />
      <Text numberOfLines={1} style={{ fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium, fontSize: 11, lineHeight: 14, color: fg }}>
        {label}
        {count != null && <Text style={{ fontFamily: FONTS.body, color: active ? COLORS.purple500 : COLORS.ink4 }}>{` ${count}`}</Text>}
      </Text>
    </Pressable>
  )
}

/** The small grey label above a list, e.g. "Recent". */
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Text style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, fontFamily: FONTS.bodyMedium, fontSize: 13, color: COLORS.ink3 }}>
      {children}
    </Text>
  )
}
