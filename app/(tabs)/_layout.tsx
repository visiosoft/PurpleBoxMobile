import { View, Text, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Tabs, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { COLORS, FONTS, GRADIENT_PRIMARY, GRADIENT_PRIMARY_LOCATIONS } from '../../src/lib/theme'
import { useNotifications } from '../../src/lib/notifications'
import { leadApi } from '../../src/lib/leads'
import { LinearGradient } from 'expo-linear-gradient'

/**
 * Four tabs, the whole app: Leads, Tenants, Inbox (WhatsApp messages and
 * follow-ups) and Profile. The Inbox tab keeps the route name `whatsapp`
 * because push notifications open /whatsapp/[phone].
 */
export default function TabsLayout() {
  const router = useRouter()
  const { waiting, overdue, dueToday } = useNotifications()
  const { data: stats } = useQuery({ queryKey: ['lead-stats'], queryFn: leadApi.stats, staleTime: 30_000 })
  const insets = useSafeAreaInsets()
  const bottomInset = insets.bottom
  const bottomPadding = bottomInset > 0 ? bottomInset : (Platform.OS === 'android' ? 10 : 8)
  const barHeight = (Platform.OS === 'ios' ? 56 : 62) + bottomPadding

  return (
    <Tabs
      initialRouteName="leads"
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: COLORS.purple600,
        tabBarInactiveTintColor: COLORS.ink4,
        tabBarLabelStyle: { fontFamily: FONTS.bodyBold, fontSize: 10, marginTop: 2 },
        tabBarStyle: {
          height: barHeight,
          paddingTop: 6,
          paddingBottom: bottomPadding,
          backgroundColor: 'rgba(255,255,255,0.96)',
          borderTopWidth: 1,
          borderTopColor: COLORS.line,
          elevation: 8,
        },
      }}
    >
      <Tabs.Screen
        name="leads"
        options={{
          title: 'Leads',
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="people-outline" badge={stats?.byStatus?.new ?? 0} />,
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault()
            router.replace('/leads')
          },
        })}
      />
      <Tabs.Screen
        name="tenants"
        options={{ title: 'Tenants', tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="key-outline" /> }}
        listeners={() => ({
          tabPress: (e) => {
            e.preventDefault()
            router.replace('/tenants')
          },
        })}
      />
      <Tabs.Screen
        name="whatsapp"
        options={{
          title: 'Inbox',
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="chatbubbles-outline" badge={waiting + overdue + dueToday} />,
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault()
            router.replace('/whatsapp')
          },
        })}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="person-circle-outline" /> }}
      />
    </Tabs>
  )
}

/** The active tab's 26×3px gradient pill, flush above its icon — the one
 *  piece of the handoff's nav spec React Navigation's default tab bar has
 *  no slot for, so it's built into the icon itself. */
function TabIcon({ focused, name, badge }: { focused: boolean; name: keyof typeof Ionicons.glyphMap; badge?: number }) {
  return (
    <View style={{ alignItems: 'center', width: 40, justifyContent: 'center' }}>
      <View style={{ height: 3, width: 24, borderRadius: 2, overflow: 'hidden', marginBottom: 3 }}>
        {focused && <LinearGradient colors={GRADIENT_PRIMARY} locations={GRADIENT_PRIMARY_LOCATIONS} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />}
      </View>
      <View>
        <Ionicons name={name} size={22} color={focused ? COLORS.purple600 : COLORS.ink4} style={{ opacity: focused ? 1 : 0.9 }} />
        {!!badge && badge > 0 && (
          <View
            style={{
              position: 'absolute', top: -4, right: -10, minWidth: 17, height: 17, borderRadius: 9,
              backgroundColor: COLORS.whatsapp, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3,
              borderWidth: 1.5, borderColor: '#fff',
            }}
          >
            <Text
              style={{
                fontFamily: FONTS.bodyBold, fontSize: 9.5, lineHeight: 12, color: '#fff',
                // Android pads a Text's glyph box top/bottom by default,
                // which in a circle this small pushes the number visibly
                // off-center (or clips it against the border) — the actual
                // bug behind "the footer number isn't showing properly".
                // Both are no-ops on iOS.
                includeFontPadding: false,
                textAlignVertical: 'center',
              }}
            >
              {badge > 9 ? '9+' : badge}
            </Text>
          </View>
        )}
      </View>
    </View>
  )
}
