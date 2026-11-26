import { useEffect, useState, memo, useCallback } from 'react'
import { View, Text, TextInput, FlatList, Pressable, ActivityIndicator, Linking } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { tenantApi, tenantPhone, unitLabel, type Contract } from '../../../src/lib/tenants'
import { apiError } from '../../../src/lib/api'
import { notify } from '../../../src/lib/alert'
import { COLORS, FONTS, RADII, SHADOWS, avatarStyle } from '../../../src/lib/theme'
import PressableScale from '../../../src/components/PressableScale'

/** Everyone with an active contract, searchable by name, phone, unit or contract number. */

function fmtDay(iso?: string | null): string {
  return iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
}
function daysLeft(iso: string): number {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return Math.round((new Date(iso).getTime() - start.getTime()) / 86_400_000)
}

export default function TenantsScreen() {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [manualRefreshing, setManualRefreshing] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  const PAGE_SIZE = 30
  const { data, isLoading, isError, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['tenants', debouncedQ],
    // Soonest check-out first: those are the ones to call about extending or leaving.
    queryFn: ({ pageParam }) => tenantApi.list({ search: debouncedQ || undefined, page: pageParam, limit: PAGE_SIZE, sort: 'end_asc' }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  })
  const tenants = data?.pages.flatMap((p) => p.data) ?? []
  const total = data?.pages[0]?.total

  const open = useCallback((c: Contract) => router.push(`/tenants/${c._id}`), [router])
  const chat = useCallback((c: Contract) => {
    const phone = tenantPhone(c)
    if (!phone) return notify('No phone number', 'This tenant has no phone number on file.')
    router.push({ pathname: '/whatsapp/[phone]', params: { phone, name: c.customer?.fullName ?? phone, leadId: '' } })
  }, [router])

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surfaceAlt }}>
      <View style={{ backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: FONTS.display, fontSize: 26, letterSpacing: -0.5, color: COLORS.ink }}>Tenants</Text>
              {total != null && <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: COLORS.ink3 }}>{total} active</Text>}
            </View>
            <View
              style={{
                marginTop: 12, height: 46, borderRadius: RADII.input, borderWidth: 1, borderColor: COLORS.line,
                backgroundColor: COLORS.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14,
              }}
            >
              <Ionicons name="search" size={17} color={COLORS.ink4} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Name, phone, unit or contract no."
                placeholderTextColor={COLORS.ink4}
                style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink }}
              />
              {q.length > 0 && (
                <Pressable onPress={() => setQ('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={COLORS.ink4} />
                </Pressable>
              )}
            </View>
          </View>
        </SafeAreaView>
      </View>

      {isLoading && tenants.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={COLORS.purple600} /></View>
      ) : isError && tenants.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 }}>
          <Text style={{ fontFamily: FONTS.body, fontSize: 14, color: COLORS.danger, textAlign: 'center' }}>{apiError(error)}</Text>
          <Pressable onPress={() => refetch()}><Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.purple600 }}>Try again</Text></Pressable>
        </View>
      ) : tenants.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 }}>
          <Ionicons name="home-outline" size={34} color={COLORS.purple600} />
          <Text style={{ marginTop: 14, fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>No tenants found</Text>
        </View>
      ) : (
        <FlatList
          data={tenants}
          keyExtractor={(c) => c._id}
          onRefresh={async () => { setManualRefreshing(true); try { await refetch() } finally { setManualRefreshing(false) } }}
          refreshing={manualRefreshing}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (hasNextPage) fetchNextPage() }}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          ListFooterComponent={isFetchingNextPage ? <ActivityIndicator style={{ marginVertical: 16 }} color={COLORS.purple600} /> : null}
          renderItem={({ item, index }) => <TenantTile c={item} index={index} onOpen={() => open(item)} onChat={() => chat(item)} />}
        />
      )}
    </View>
  )
}

const TenantTile = memo(function TenantTile({ c, index, onOpen, onChat }: { c: Contract; index: number; onOpen: () => void; onChat: () => void }) {
  const name = c.customer?.fullName || 'Unknown tenant'
  const av = avatarStyle(index)
  const left = daysLeft(c.endDate)
  const leaving = left <= 14
  const phone = tenantPhone(c)
  return (
    <PressableScale onPress={onOpen} style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: RADII.card, backgroundColor: '#fff', padding: 14, ...SHADOWS.card }}>
      <View style={{ flexDirection: 'row', gap: 11, alignItems: 'center' }}>
        <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: av.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONTS.display, fontSize: 16, color: av.text }}>{name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 15.5, color: COLORS.ink }}>{name}</Text>
          <Text numberOfLines={1} style={{ marginTop: 2, fontFamily: FONTS.bodyMedium, fontSize: 12, color: COLORS.ink3 }}>
            Unit {unitLabel(c)} · {c.contractNo}
          </Text>
        </View>
        {leaving && (
          <View style={{ backgroundColor: left < 0 ? COLORS.badBg : COLORS.warnTint, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: left < 0 ? COLORS.bad : COLORS.warnInk }}>
              {left < 0 ? `${-left}d past check-out` : left === 0 ? 'Leaves today' : `${left}d left`}
            </Text>
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
        <Ionicons name="log-in-outline" size={13} color={COLORS.ink4} />
        <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{fmtDay(c.startDate)}</Text>
        <Ionicons name="arrow-forward" size={11} color={COLORS.ink4} />
        <Ionicons name="log-out-outline" size={13} color={COLORS.ink4} />
        <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{fmtDay(c.endDate)}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <PressableScale
          onPress={() => (phone ? Linking.openURL(`tel:+${phone}`) : notify('No phone number', 'This tenant has no phone number on file.'))}
          style={{ flex: 1, height: 40, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.purple200, backgroundColor: COLORS.purple100, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="call" size={15} color={COLORS.purple600} />
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>Call</Text>
        </PressableScale>
        <PressableScale
          onPress={onChat}
          style={{ flex: 1, height: 40, borderRadius: 12, backgroundColor: COLORS.whatsapp, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', ...SHADOWS.whatsappGlow }}
        >
          <Ionicons name="logo-whatsapp" size={15} color="#fff" />
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: '#fff' }}>WhatsApp</Text>
        </PressableScale>
      </View>
    </PressableScale>
  )
})
