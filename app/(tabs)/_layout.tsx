import { View, Text, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Tabs, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { COLORS, FONTS } from '../../src/lib/theme'
import { useNotifications } from '../../src/lib/notifications'
import { leadApi } from '../../src/lib/leads'

/**
 * Four tabs: Inbox (WhatsApp chats, the landing tab after sign-in), Leads,
 * Book unit (the bookings hub) and Profile. Tenants is opened from Profile. The Inbox tab keeps the route name `whatsapp`
 * because push notifications open /whatsapp/[phone].
 */
export default function TabsLayout() {
  const router = useRouter()
  const { waiting } = useNotifications()
  const { data: stats } = useQuery({ queryKey: ['lead-stats'], queryFn: leadApi.stats, staleTime: 30_000 })
  const insets = useSafeAreaInsets()
  const bottomInset = insets.bottom
  const bottomPadding = bottomInset > 0 ? bottomInset : (Platform.OS === 'android' ? 12 : 10)
  const barHeight = 72 + bottomPadding

  return (
    <Tabs
      initialRouteName="whatsapp"
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: COLORS.purple600,
        tabBarInactiveTintColor: COLORS.ink3,
        tabBarLabelStyle: { fontFamily: FONTS.bodyBold, fontSize: 11, lineHeight: 16, marginTop: 0 },
        // React Navigation puts the label beside the icon on wide screens (tablets,
        // a desktop browser); the pill design needs it underneath at every width.
        tabBarLabelPosition: 'below-icon',
        tabBarIconStyle: { width: 56, height: 32 },
        tabBarItemStyle: { paddingTop: 0, paddingBottom: 0, gap: 4 },
        tabBarStyle: {
          height: barHeight,
          paddingTop: 8,
          paddingHorizontal: 8,
          paddingBottom: bottomPadding,
          backgroundColor: COLORS.white,
          borderTopWidth: 1,
          borderTopColor: COLORS.line,
          elevation: 0,
        },
      }}
    >
      <Tabs.Screen
        name="whatsapp"
        options={{
          title: 'Chat',
          tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="chatbubble-outline" badge={waiting} />,
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault()
            router.replace('/whatsapp')
          },
        })}
      />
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
      {/* Not in the bar: opened from Profile. The route stays here so tenant
          profiles keep the tab bar and their /tenants/... links. */}
      <Tabs.Screen name="tenants" options={{ title: 'Tenants', href: null }} />
      <Tabs.Screen
        name="bookings"
        options={{ title: 'Book unit', tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="cube-outline" /> }}
        listeners={() => ({
          tabPress: (e) => {
            e.preventDefault()
            router.replace('/bookings')
          },
        })}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ focused }) => <TabIcon focused={focused} name="person-outline" /> }}
      />
    </Tabs>
  )
}

/** The redesign's tab icon: a 56×32 pill, brand-soft behind the active
 *  tab, with an unread count in a brand badge at its top right. */
function TabIcon({ focused, name, badge }: { focused: boolean; name: keyof typeof Ionicons.glyphMap; badge?: number }) {
  return (
    <View
      style={{
        width: 56, height: 32, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
        backgroundColor: focused ? COLORS.purple100 : 'transparent',
      }}
    >
      <Ionicons name={name} size={22} color={focused ? COLORS.purple600 : COLORS.ink3} />
      {!!badge && badge > 0 && (
        <View
          style={{
            position: 'absolute', top: -2, right: 6, minWidth: 22, height: 22, borderRadius: 11,
            backgroundColor: COLORS.purple600, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
            borderWidth: 2, borderColor: COLORS.white,
          }}
        >
          <Text
            style={{
              fontFamily: FONTS.display, fontSize: 10, lineHeight: 12, color: COLORS.white,
              // Android pads a Text's glyph box top and bottom, which pushes
              // a number this small off-centre in the circle. No-op on iOS.
              includeFontPadding: false,
              textAlignVertical: 'center',
            }}
          >
            {badge > 9 ? '9+' : badge}
          </Text>
        </View>
      )}
    </View>
  )
}
