import { useState } from 'react'
import {
  View, Text, TextInput, ScrollView, ActivityIndicator, Linking, Modal, Pressable, Platform, KeyboardAvoidingView, RefreshControl,
} from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import DateTimePicker from '@react-native-community/datetimepicker'
import { Ionicons } from '@expo/vector-icons'
import {
  tenantApi, followUpTaskApi, tenantPhone, unitLabel, lastCheckIn, EXTEND_REASONS, type ExtendReason, type Contract,
} from '../../../src/lib/tenants'
import { apiError } from '../../../src/lib/api'
import { findInPages } from '../../../src/lib/queryClient'
import { notify, confirmAction } from '../../../src/lib/alert'
import { useAuth } from '../../../src/lib/auth'
import { COLORS, FONTS, GRADIENT_PRIMARY, GRADIENT_PRIMARY_LOCATIONS, RADII, SHADOWS } from '../../../src/lib/theme'
import PressableScale from '../../../src/components/PressableScale'
import FollowUpSheet from '../../../src/components/FollowUpSheet'

/**
 * One tenant: contact details, check-in and check-out, extending the stay,
 * follow-ups, notes, and the contract's activity log — every change there
 * carries who made it and when.
 */

const fmtDay = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const fmtWhen = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

type Sheet = null | 'checkin' | 'checkout' | 'extend'

export default function TenantScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const me = user?.name || user?.email || 'Staff'
  const [sheet, setSheet] = useState<Sheet>(null)
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const [note, setNote] = useState('')
  const [openedAt] = useState(() => Date.now())

  const { data: c, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['tenant', id],
    queryFn: () => tenantApi.get(id),
    enabled: !!id,
    // The row from the Tenants list shows at once while the full contract loads.
    placeholderData: () => findInPages<Contract>(queryClient, ['tenants'], id),
  })
  const { data: tasks = [] } = useQuery({
    queryKey: ['tenant-followups', id],
    queryFn: () => followUpTaskApi.forContract(id),
    enabled: !!id,
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tenant', id] })
    queryClient.invalidateQueries({ queryKey: ['tenant-followups', id] })
    queryClient.invalidateQueries({ queryKey: ['tenants'] })
    queryClient.invalidateQueries({ queryKey: ['followup-tasks'] })
  }

  const addNote = useMutation({
    mutationFn: (text: string) => tenantApi.addNote(id, text, me),
    onSuccess: () => { setNote(''); refresh() },
    onError: (e) => notify('Could not save the note', apiError(e)),
  })
  const checkIn = useMutation({
    mutationFn: (v: { day: Date; note: string }) => tenantApi.checkIn(id, me, v.day, v.note),
    onSuccess: () => { setSheet(null); refresh(); notify('Checked in', 'Saved to the activity log.') },
    onError: (e) => notify('Could not check in', apiError(e)),
  })
  const checkOut = useMutation({
    mutationFn: (v: { day: Date; note: string }) => tenantApi.checkOut(id, v.note, ymd(v.day)),
    onSuccess: () => { setSheet(null); refresh(); notify('Checked out', 'The contract is ended and the unit is free.') },
    onError: (e) => notify('Could not check out', apiError(e)),
  })
  const extend = useMutation({
    mutationFn: (v: { day: Date; note: string; reason: ExtendReason }) => tenantApi.extend(id, { endDate: ymd(v.day), reason: v.reason, note: v.note }),
    onSuccess: (res) => {
      setSheet(null)
      refresh()
      if (res && 'pendingApproval' in res) notify('Sent for approval', res.message)
      else notify('Stay extended', 'Saved to the activity log. The tenant needs to sign the new dates.')
    },
    onError: (e) => notify('Could not extend', apiError(e)),
  })
  const addFollowUp = useMutation({
    mutationFn: (iso: string) => followUpTaskApi.create({ contractId: id, name: c?.customer?.fullName || 'tenant', dueDate: iso }),
    onSuccess: () => { setFollowUpOpen(false); refresh() },
    onError: (e) => notify('Could not set the follow-up', apiError(e)),
  })
  const doneFollowUp = useMutation({
    mutationFn: (taskId: string) => followUpTaskApi.done(taskId),
    onSuccess: refresh,
    onError: (e) => notify('Could not update', apiError(e)),
  })

  if (!c) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper, padding: 24, gap: 10 }}>
        {isLoading ? <ActivityIndicator color={COLORS.purple600} /> : (
          <>
            <Text style={{ fontFamily: FONTS.body, fontSize: 14, color: COLORS.danger, textAlign: 'center' }}>{apiError(error)}</Text>
            <Pressable onPress={() => router.back()}><Text style={{ fontFamily: FONTS.bodyBold, color: COLORS.purple600 }}>Go back</Text></Pressable>
          </>
        )}
      </View>
    )
  }

  const name = c.customer?.fullName || 'Unknown tenant'
  const phone = tenantPhone(c)
  const phones = [...new Set([...(c.customer?.phones ?? []), c.customer?.phone ?? ''].filter(Boolean))]
  const checkedIn = lastCheckIn(c)
  const closed = c.status === 'ended' || c.status === 'cancelled'
  const activity = [...(c.timeline ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

  const call = () => (phone ? Linking.openURL(`tel:+${phone}`) : notify('No phone number', 'This tenant has no phone number on file.'))
  const chat = () => (phone
    ? router.push({ pathname: '/whatsapp/[phone]', params: { phone, name, leadId: '' } })
    : notify('No phone number', 'This tenant has no phone number on file.'))

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.paper }}>
      <LinearGradient
        colors={GRADIENT_PRIMARY}
        locations={GRADIENT_PRIMARY_LOCATIONS}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ paddingTop: 46, paddingHorizontal: 16, paddingBottom: 18, borderBottomLeftRadius: RADII.hero - 2, borderBottomRightRadius: RADII.hero - 2 }}
      >
        <PressableScale
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/tenants'))}
          style={{ width: 38, height: 38, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="chevron-back" size={19} color="#fff" />
        </PressableScale>
        <Text numberOfLines={1} style={{ marginTop: 14, fontFamily: FONTS.display, fontSize: 22, letterSpacing: -0.3, color: '#fff' }}>{name}</Text>
        <Text style={{ marginTop: 3, fontFamily: FONTS.body, fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>
          Unit {unitLabel(c)} · {c.contractNo}{closed ? ` · ${c.status}` : ''}
        </Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <HeaderButton icon="call" label="Call" onPress={call} />
          <HeaderButton icon="logo-whatsapp" label="WhatsApp" onPress={chat} />
        </View>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[COLORS.purple600]} />}
      >
        <Section title="Contact details">
          {phones.length === 0 && <Row label="Phone" value="—" />}
          {phones.map((p, i) => <Row key={p} label={i ? 'Other phone' : 'Phone'} value={p} onPress={() => Linking.openURL(`tel:${p}`)} />)}
          <Row label="Email" value={c.customer?.email || '—'} onPress={c.customer?.email ? () => Linking.openURL(`mailto:${c.customer?.email}`) : undefined} />
          {!!c.customer?.address && <Row label="Address" value={c.customer.address} />}
          {!!c.customer?.company && <Row label="Company" value={c.customer.company} />}
          {!!c.customer?.nationality && <Row label="Nationality" value={c.customer.nationality} />}
          {!!c.customer?.clientId && <Row label="Client ID" value={c.customer.clientId} last />}
        </Section>

        <Section title="Check in & check out">
          <Row label="Check in" value={fmtDay(c.startDate)} />
          <Row label="Check out" value={fmtDay(c.endDate)} last={!checkedIn} />
          {checkedIn && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 10 }}>
              <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
              <Text style={{ flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 12.5, color: COLORS.success }}>
                {checkedIn.text.split('.')[0]} · by {checkedIn.author || 'someone'}, {fmtWhen(checkedIn.at)}
              </Text>
            </View>
          )}
          {!closed && (
            <View style={{ flexDirection: 'row', gap: 8, paddingTop: 6, paddingBottom: 14 }}>
              <SmallButton icon="log-in-outline" label={checkedIn ? 'Checked in' : 'Check in'} disabled={!!checkedIn} onPress={() => setSheet('checkin')} />
              <SmallButton icon="log-out-outline" label="Check out" onPress={() => setSheet('checkout')} />
            </View>
          )}
        </Section>

        {!closed && (
          <PressableScale
            onPress={() => setSheet('extend')}
            style={{ height: 50, borderRadius: 16, backgroundColor: COLORS.purple600, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, ...SHADOWS.purpleGlow }}
          >
            <Ionicons name="calendar-number-outline" size={18} color="#fff" />
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: '#fff' }}>Extend the stay</Text>
          </PressableScale>
        )}

        <Section title="Follow-ups">
          {tasks.length === 0 && <Text style={{ paddingVertical: 12, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink4 }}>Nothing scheduled.</Text>}
          {tasks.map((t) => {
            const late = !!t.dueDate && new Date(t.dueDate).getTime() < openedAt
            return (
              <View key={t._id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft }}>
                <Ionicons name="alarm-outline" size={17} color={late ? COLORS.danger : COLORS.purple600} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: late ? COLORS.danger : COLORS.ink }}>{t.dueDate ? fmtWhen(t.dueDate) : 'No date'}</Text>
                  {!!t.assignedTo?.name && <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.ink3 }}>For {t.assignedTo.name}</Text>}
                </View>
                <PressableScale
                  onPress={() => doneFollowUp.mutate(t._id)}
                  style={{ paddingHorizontal: 12, height: 32, borderRadius: 10, backgroundColor: COLORS.successTint, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.success }}>Done</Text>
                </PressableScale>
              </View>
            )
          })}
          <PressableScale onPress={() => setFollowUpOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 13 }}>
            <Ionicons name="add-circle-outline" size={17} color={COLORS.purple600} />
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.purple600 }}>Schedule a follow-up</Text>
          </PressableScale>
        </Section>

        <Text style={{ marginTop: 4, fontFamily: FONTS.display, fontSize: 18, letterSpacing: -0.3, color: COLORS.ink }}>Notes & activity</Text>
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
        {activity.length === 0 ? (
          <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink4 }}>Nothing logged yet.</Text>
        ) : (
          <View style={{ backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: COLORS.line }}>
            {activity.map((t, i) => (
              <View key={t._id ?? `${t.at}-${i}`} style={{ padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.lineSoft, backgroundColor: t.byHand ? COLORS.noteSurface : undefined, borderTopLeftRadius: i ? 0 : 18, borderTopRightRadius: i ? 0 : 18 }}>
                <Text style={{ fontFamily: FONTS.body, fontSize: 13.5, lineHeight: 19, color: COLORS.ink }}>{t.text}</Text>
                <Text style={{ marginTop: 4, fontFamily: FONTS.bodyMedium, fontSize: 11.5, color: COLORS.ink4 }}>
                  {t.author || 'System'} · {fmtWhen(t.at)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {sheet === 'checkin' && (
        <ActionSheet
          title="Check in"
          hint="Saved to the activity log with your name and the time."
          dateLabel="Moved in on"
          initialDate={new Date()}
          noteLabel="Note (optional)"
          noteRequired={false}
          confirmLabel="Check in"
          busy={checkIn.isPending}
          onConfirm={(day, text) => checkIn.mutate({ day, note: text })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'checkout' && (
        <ActionSheet
          title="Check out"
          hint="Ends the contract and frees the unit. Invoices stay as they are."
          dateLabel="Moved out on"
          initialDate={new Date()}
          noteLabel="Why are they leaving?"
          noteRequired
          confirmLabel="Check out"
          danger
          busy={checkOut.isPending}
          onConfirm={(day, text) => confirmAction('Check out', `End ${name}'s contract with a move-out on ${fmtDay(day.toISOString())}?`, 'Check out', () => checkOut.mutate({ day, note: text }), { destructive: true })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'extend' && (
        <ActionSheet
          title="Extend the stay"
          hint={`Check out is now ${fmtDay(c.endDate)}. The tenant will need to sign the new dates.`}
          dateLabel="New check-out date"
          initialDate={(() => { const d = new Date(c.endDate); d.setMonth(d.getMonth() + 1); return d })()}
          minDate={(() => { const d = new Date(c.endDate); d.setDate(d.getDate() + 1); return d })()}
          withReason
          noteLabel="Why? (required)"
          noteRequired
          confirmLabel="Extend"
          busy={extend.isPending}
          onConfirm={(day, text, reason) => extend.mutate({ day, note: text, reason: reason ?? 'extension_short' })}
          onClose={() => setSheet(null)}
        />
      )}
      {followUpOpen && (
        <FollowUpSheet
          visible={followUpOpen}
          title={`Follow up: ${name}`}
          onSchedule={(iso) => addFollowUp.mutate(iso)}
          onClose={() => setFollowUpOpen(false)}
        />
      )}
    </View>
  )
}

/** A date, an optional reason type, and words — the shape of check in,
 *  check out and extend alike. */
function ActionSheet({
  title, hint, dateLabel, initialDate, minDate, withReason, noteLabel, noteRequired, confirmLabel, danger, busy, onConfirm, onClose,
}: {
  title: string; hint: string; dateLabel: string; initialDate: Date; minDate?: Date; withReason?: boolean
  noteLabel: string; noteRequired: boolean; confirmLabel: string; danger?: boolean; busy: boolean
  onConfirm: (day: Date, note: string, reason?: ExtendReason) => void; onClose: () => void
}) {
  const [day, setDay] = useState(initialDate)
  const [picking, setPicking] = useState(false)
  const [text, setText] = useState('')
  const [reason, setReason] = useState<ExtendReason>('extension_short')
  const ok = !noteRequired || text.trim().length >= 3
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(31,31,31,0.4)', justifyContent: 'flex-end' }} onPress={onClose}>
          <Pressable style={{ backgroundColor: COLORS.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 30, gap: 12 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ fontFamily: FONTS.display, fontSize: 19, color: COLORS.ink }}>{title}</Text>
            <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>{hint}</Text>

            <Text style={{ marginTop: 4, fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink2 }}>{dateLabel}</Text>
            <PressableScale
              onPress={() => setPicking(true)}
              style={{ height: 46, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 }}
            >
              <Ionicons name="calendar-outline" size={17} color={COLORS.purple600} />
              <Text style={{ flex: 1, fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>{fmtDay(day.toISOString())}</Text>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.purple600 }}>Change</Text>
            </PressableScale>
            {picking && (
              <DateTimePicker
                value={day}
                mode="date"
                minimumDate={minDate}
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                onChange={(event, d) => { setPicking(false); if (event.type === 'set' && d) setDay(d) }}
              />
            )}

            {withReason && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                {EXTEND_REASONS.map((r) => {
                  const on = reason === r.value
                  return (
                    <PressableScale
                      key={r.value}
                      onPress={() => setReason(r.value)}
                      style={{ paddingHorizontal: 12, height: 32, borderRadius: 999, justifyContent: 'center', backgroundColor: on ? COLORS.purple600 : '#fff', borderWidth: 1, borderColor: on ? COLORS.purple600 : COLORS.line }}
                    >
                      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: on ? '#fff' : COLORS.ink2 }}>{r.label}</Text>
                    </PressableScale>
                  )
                })}
              </View>
            )}

            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink2 }}>{noteLabel}</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={noteRequired ? 'Write the reason' : 'Anything worth knowing'}
              placeholderTextColor={COLORS.ink4}
              style={{ minHeight: 70, textAlignVertical: 'top', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, padding: 12, fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink }}
            />

            <PressableScale
              onPress={() => ok && !busy && onConfirm(day, text.trim(), withReason ? reason : undefined)}
              disabled={!ok || busy}
              style={{ marginTop: 4, height: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: !ok ? COLORS.ink4 : danger ? COLORS.danger : COLORS.purple600 }}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: '#fff' }}>{confirmLabel}</Text>}
            </PressableScale>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function HeaderButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      style={{ flex: 1, height: 42, borderRadius: 13, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}
    >
      <Ionicons name={icon} size={16} color={icon === 'logo-whatsapp' ? COLORS.whatsapp : COLORS.purple600} />
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.ink }}>{label}</Text>
    </PressableScale>
  )
}

function SmallButton({ icon, label, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      style={{ flex: 1, height: 42, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.purple200, backgroundColor: disabled ? COLORS.surfaceAlt : COLORS.purple100, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: disabled ? 0.6 : 1 }}
    >
      <Ionicons name={icon} size={16} color={COLORS.purple600} />
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.purple600 }}>{label}</Text>
    </PressableScale>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 14, paddingTop: 12, ...SHADOWS.card }}>
      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.5, textTransform: 'uppercase', color: COLORS.ink4, marginBottom: 2 }}>{title}</Text>
      {children}
    </View>
  )
}

function Row({ label, value, onPress, last }: { label: string; value: string; onPress?: () => void; last?: boolean }) {
  const body = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 11, borderBottomWidth: last ? 0 : 1, borderBottomColor: COLORS.lineSoft }}>
      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3 }}>{label}</Text>
      <Text style={{ flexShrink: 1, textAlign: 'right', fontFamily: FONTS.bodyMedium, fontSize: 13, color: onPress ? COLORS.purple600 : COLORS.ink }}>{value}</Text>
    </View>
  )
  return onPress ? <Pressable onPress={onPress}>{body}</Pressable> : body
}
