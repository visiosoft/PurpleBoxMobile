import { useState } from 'react'
import { View, Text, TextInput, ActivityIndicator, ScrollView, Linking, Platform } from 'react-native'
import { useLocalSearchParams, useRouter, Stack } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import DateTimePicker from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import { leadApi, type Lead, type LeadStatus } from '../../../src/lib/leads'
import { findInPages } from '../../../src/lib/queryClient'
import { LEAD_STATUS_FLOW, statusMeta, leadDisplayName } from '../../../src/lib/leadStatus'
import { apiError } from '../../../src/lib/api'
import { notify } from '../../../src/lib/alert'
import { COLORS, FONTS, GRADIENT_PRIMARY, GRADIENT_PRIMARY_LOCATIONS, RADII, SHADOWS } from '../../../src/lib/theme'
import PickerSheet from '../../../src/components/PickerSheet'
import LostReasonSheet from '../../../src/components/LostReasonSheet'
import FollowUpSheet from '../../../src/components/FollowUpSheet'
import UnitSizeSheet from '../../../src/components/UnitSizeSheet'
import PressableScale from '../../../src/components/PressableScale'

/**
 * One lead: call, email, set the stage, when they need storage and what
 * size, the next follow-up, a WhatsApp message, notes, and booking a unit.
 */

function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
/** Noon local, so the day survives any time zone it is read back in. */
function middayIso(d: Date): string {
  const x = new Date(d)
  x.setHours(12, 0, 0, 0)
  return x.toISOString()
}

export default function LeadProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [stageOpen, setStageOpen] = useState(false)
  const [lostOpen, setLostOpen] = useState(false)
  const [sizeOpen, setSizeOpen] = useState(false)
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const [pickingStart, setPickingStart] = useState(false)
  const [note, setNote] = useState('')
  // When the screen opened: enough to say whether the follow-up is late.
  const [openedAt] = useState(() => Date.now())

  const { data: lead, isLoading, error } = useQuery({
    queryKey: ['lead', id],
    queryFn: () => leadApi.get(id),
    enabled: !!id,
    // The row from the Leads list shows at once while the full lead loads.
    placeholderData: () => findInPages<Lead>(queryClient, ['leads'], id),
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['lead', id] })
    queryClient.invalidateQueries({ queryKey: ['leads'] })
    queryClient.invalidateQueries({ queryKey: ['lead-stats'] })
    queryClient.invalidateQueries({ queryKey: ['notif-new-leads'] })
    queryClient.invalidateQueries({ queryKey: ['follow-ups'] })
  }

  const changeStage = useMutation({
    mutationFn: (status: LeadStatus) => leadApi.updateStatus(id, status),
    onSuccess: refresh,
    onError: (e) => notify('Could not change the stage', apiError(e)),
  })
  const markLost = useMutation({
    mutationFn: (reason: string) => leadApi.markLost(id, reason),
    onSuccess: () => { setLostOpen(false); refresh() },
    onError: (e) => notify('Could not change the stage', apiError(e)),
  })
  const setStart = useMutation({
    mutationFn: (iso: string | null) => leadApi.setStorageStart(id, iso),
    onSuccess: refresh,
    onError: (e) => notify('Could not save the date', apiError(e)),
  })
  const setSize = useMutation({
    mutationFn: (v: { storageSizeValue: number; durationValue: number; durationUnit: 'week' | 'month' }) => leadApi.updateUnitSize(id, v),
    onSuccess: () => { setSizeOpen(false); refresh() },
    onError: (e) => notify('Could not save the size', apiError(e)),
  })
  const setFollowUp = useMutation({
    mutationFn: (iso: string | null) => leadApi.scheduleFollowUp(id, iso),
    onSuccess: () => { setFollowUpOpen(false); refresh() },
    onError: (e) => notify('Could not set the follow-up', apiError(e)),
  })
  const addNote = useMutation({
    mutationFn: (text: string) => leadApi.addComment(id, text),
    onSuccess: () => { setNote(''); refresh() },
    onError: (e) => notify('Could not save the note', apiError(e)),
  })

  if (!lead) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper, padding: 24 }}>
        {isLoading
          ? <ActivityIndicator color={COLORS.purple600} />
          : <Text style={{ fontFamily: FONTS.body, fontSize: 14, color: COLORS.danger, textAlign: 'center' }}>{apiError(error)}</Text>}
      </View>
    )
  }

  const meta = statusMeta(lead.status)
  const name = leadDisplayName(lead)
  const notes = [...(lead.comments ?? [])].reverse()
  const needFrom = lead.storageStartAt || lead.intendedStartDate || null
  const size = lead.storageSizeValue > 0
    ? `${lead.storageSizeValue} sq ft${lead.durationValue > 0 ? ` · ${lead.durationValue} ${lead.durationUnit}${lead.durationValue === 1 ? '' : 's'}` : ''}`
    : null
  const followUpLate = !!lead.followUpAt && new Date(lead.followUpAt).getTime() < openedAt
  const openChat = () => router.push({ pathname: '/whatsapp/[phone]', params: { phone: lead.phoneNormalized || lead.phone, name, leadId: lead._id } })

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ flex: 1, backgroundColor: COLORS.paper }}>
        <LinearGradient
          colors={GRADIENT_PRIMARY}
          locations={GRADIENT_PRIMARY_LOCATIONS}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ paddingTop: 46, paddingHorizontal: 16, paddingBottom: 20, borderBottomLeftRadius: RADII.hero - 2, borderBottomRightRadius: RADII.hero - 2 }}
        >
          <PressableScale
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/leads'))}
            style={{ width: 38, height: 38, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="chevron-back" size={19} color="#fff" />
          </PressableScale>

          <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 13 }}>
            <View style={{ width: 56, height: 56, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.2)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: FONTS.display, fontSize: 21, color: '#fff' }}>{name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontFamily: FONTS.display, fontSize: 22, letterSpacing: -0.3, color: '#fff' }} numberOfLines={1}>{name}</Text>
              <Text style={{ marginTop: 3, fontFamily: FONTS.body, fontSize: 13, color: 'rgba(255,255,255,0.85)', fontVariant: ['tabular-nums'] }}>{lead.phone}</Text>
              {!!lead.email && <Text numberOfLines={1} style={{ marginTop: 1, fontFamily: FONTS.body, fontSize: 12.5, color: 'rgba(255,255,255,0.85)' }}>{lead.email}</Text>}
            </View>
          </View>

          <PressableScale
            onPress={() => setStageOpen(true)}
            style={{ marginTop: 14, alignSelf: 'flex-start', height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 7 }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: meta.dot }} />
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: meta.text }}>Stage: {meta.label}</Text>
            <Ionicons name="chevron-down" size={13} color={meta.text} />
          </PressableScale>
        </LinearGradient>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <ActionButton icon="call-outline" label="Call" onPress={() => Linking.openURL(`tel:${lead.phone}`)} />
            <ActionButton
              icon="mail-outline"
              label="Email"
              disabled={!lead.email}
              onPress={() => (lead.email ? Linking.openURL(`mailto:${lead.email}`) : notify('No email', 'This lead has no email address yet.'))}
            />
            <ActionButton icon="logo-whatsapp" label="Message" tint={COLORS.whatsapp} onPress={openChat} />
          </View>

          <Card>
            <InfoRow
              icon="calendar-outline"
              label="Needs storage from"
              value={needFrom ? fmtDay(needFrom) : 'Not set'}
              muted={!needFrom}
              busy={setStart.isPending}
              onPress={() => setPickingStart(true)}
            />
            <InfoRow
              icon="cube-outline"
              label="Size"
              value={size ?? 'Not set'}
              muted={!size}
              busy={setSize.isPending}
              onPress={() => setSizeOpen(true)}
            />
            <InfoRow
              icon="alarm-outline"
              label="Next follow-up"
              value={lead.followUpAt ? fmtWhen(lead.followUpAt) : 'Not scheduled'}
              muted={!lead.followUpAt}
              danger={followUpLate}
              busy={setFollowUp.isPending}
              onPress={() => setFollowUpOpen(true)}
              last
            />
          </Card>

          <PressableScale
            onPress={() => router.push({ pathname: '/book', params: { leadId: lead._id } })}
            style={{ height: 52, borderRadius: 16, backgroundColor: COLORS.purple600, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, ...SHADOWS.purpleGlow }}
          >
            <Ionicons name="key-outline" size={18} color="#fff" />
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: '#fff' }}>Reserve / book a unit</Text>
          </PressableScale>

          <Text style={{ marginTop: 4, fontFamily: FONTS.display, fontSize: 18, letterSpacing: -0.3, color: COLORS.ink }}>Notes</Text>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Leave a note…"
              placeholderTextColor={COLORS.ink4}
              multiline
              style={{
                flex: 1, minHeight: 44, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: COLORS.line,
                paddingHorizontal: 12, paddingVertical: 10, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink,
              }}
            />
            <PressableScale
              onPress={() => note.trim() && addNote.mutate(note.trim())}
              disabled={addNote.isPending || !note.trim()}
              style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: note.trim() ? COLORS.purple600 : COLORS.ink4 }}
            >
              {addNote.isPending ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send" size={16} color="#fff" />}
            </PressableScale>
          </View>
          {notes.length === 0 ? (
            <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink4 }}>No notes yet.</Text>
          ) : (
            notes.map((n) => (
              <View key={n._id} style={{ backgroundColor: COLORS.noteSurface, borderWidth: 1, borderColor: COLORS.noteBorder, borderRadius: 16, padding: 13 }}>
                <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, letterSpacing: 0.4, textTransform: 'uppercase', color: COLORS.noteLabel }}>
                  {n.userName || 'Someone'} · {fmtWhen(n.createdAt)}
                </Text>
                <Text style={{ marginTop: 6, fontFamily: FONTS.body, fontSize: 13.5, lineHeight: 19, color: COLORS.noteInk }}>{n.text}</Text>
              </View>
            ))
          )}
        </ScrollView>
      </View>

      {pickingStart && (
        <DateTimePicker
          value={needFrom ? new Date(needFrom) : new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(event, d) => {
            setPickingStart(false)
            if (event.type === 'set' && d) setStart.mutate(middayIso(d))
          }}
        />
      )}
      <PickerSheet
        visible={stageOpen}
        title="Set stage"
        options={LEAD_STATUS_FLOW}
        selected={lead.status}
        onSelect={(s) => (s === 'lost' ? setLostOpen(true) : changeStage.mutate(s))}
        onClose={() => setStageOpen(false)}
      />
      <LostReasonSheet visible={lostOpen} leadId={lead._id} onSelect={(reason) => markLost.mutate(reason)} onClose={() => setLostOpen(false)} />
      <UnitSizeSheet
        visible={sizeOpen}
        storageSizeValue={lead.storageSizeValue}
        durationValue={lead.durationValue}
        durationUnit={lead.durationUnit}
        onSave={(v) => setSize.mutate(v)}
        onClose={() => setSizeOpen(false)}
      />
      {followUpOpen && (
        <FollowUpSheet
          visible={followUpOpen}
          current={lead.followUpAt}
          title={`Follow up: ${name}`}
          onSchedule={(iso) => setFollowUp.mutate(iso)}
          onClose={() => setFollowUpOpen(false)}
        />
      )}
    </>
  )
}

function ActionButton({ icon, label, onPress, tint, disabled }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; tint?: string; disabled?: boolean
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={{ flex: 1, alignItems: 'center', gap: 5, backgroundColor: '#fff', borderRadius: 14, paddingVertical: 12, borderWidth: 1.5, borderColor: COLORS.chevron, opacity: disabled ? 0.5 : 1 }}
    >
      <Ionicons name={icon} size={20} color={tint ?? COLORS.purple600} />
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink2 }}>{label}</Text>
    </PressableScale>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.line, borderRadius: RADII.card, paddingHorizontal: 14 }}>
      {children}
    </View>
  )
}

function InfoRow({ icon, label, value, onPress, muted, danger, busy, last }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onPress: () => void
  muted?: boolean; danger?: boolean; busy?: boolean; last?: boolean
}) {
  return (
    <PressableScale
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, borderBottomWidth: last ? 0 : 1, borderBottomColor: COLORS.lineSoft }}
    >
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: COLORS.purple50, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={16} color={COLORS.purple600} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: COLORS.ink3 }}>{label}</Text>
        <Text numberOfLines={1} style={{ marginTop: 2, fontFamily: FONTS.bodyBold, fontSize: 14, color: danger ? COLORS.danger : muted ? COLORS.ink4 : COLORS.ink }}>{value}</Text>
      </View>
      {busy ? <ActivityIndicator size="small" color={COLORS.purple600} /> : <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>Change</Text>}
    </PressableScale>
  )
}
