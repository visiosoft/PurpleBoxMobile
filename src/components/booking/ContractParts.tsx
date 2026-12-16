import { useState } from 'react'
import { View, Text, Pressable, ActivityIndicator, Modal, KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as ImagePicker from 'expo-image-picker'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS } from '../../lib/theme'
import { apiError } from '../../lib/api'
import { confirmAction } from '../../lib/alert'
import { bookingApi, DOC_TYPE_LABELS, ID_DOC_TYPES, waPhone, type AccessPerson, type CustomerDoc } from '../../lib/booking'
import { Card, Chip, Input, PrimaryButton, SecondaryButton, labelStyle, mutedText } from './ui'

/** Pieces of the Contract and Payment steps (the web's NewQuote.tsx, step 4 and 5). */

export type Note = { ok: boolean; text: string; waUrl?: string }

// ── ID documents ────────────────────────────────────────────────────────────

export function IdDocsCard({ customerId, name, phone, docs, loading, onChanged, awaiting, setAwaiting, onNote, readOnly }: {
  customerId: string; name: string; phone: string
  docs: CustomerDoc[]; loading: boolean; onChanged: () => void
  awaiting: boolean; setAwaiting: (v: boolean) => void
  onNote: (n: Note) => void; readOnly: boolean
}) {
  const [docType, setDocType] = useState('emirates_id')
  const hasId = docs.some((d) => ID_DOC_TYPES.includes(d.type))

  const upload = useMutation({
    mutationFn: async (source: 'camera' | 'library') => {
      const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!perm.granted) throw new Error(source === 'camera' ? 'Allow the camera to photograph the ID.' : 'Allow access to your photos to pick the ID.')
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 }
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts)
      if (result.canceled || !result.assets?.[0]) return null
      const a = result.assets[0]
      const mimeType = a.mimeType || 'image/jpeg'
      const fileName = a.fileName || `${docType}-${Date.now()}.${mimeType.split('/')[1] || 'jpg'}`
      return bookingApi.uploadDocument(customerId, { uri: a.uri, name: fileName, mimeType }, docType)
    },
    onSuccess: (d) => { if (d) onChanged() },
    onError: (e) => onNote({ ok: false, text: e instanceof Error && !('response' in e) ? e.message : apiError(e) }),
  })
  const remove = useMutation({
    mutationFn: (id: string) => bookingApi.removeDocument(id),
    onSuccess: onChanged,
    onError: (e) => onNote({ ok: false, text: apiError(e) }),
  })
  const ask = useMutation({
    mutationFn: () => bookingApi.requestDetails(waPhone(phone), name),
    onSuccess: () => { setAwaiting(true); onNote({ ok: true, text: `ID & details form sent to ${name} on WhatsApp. Their ID shows here once they submit it.` }) },
    onError: (e) => onNote({ ok: false, text: `Could not send the form: ${apiError(e)}` }),
  })

  return (
    <Card title="ID documents" subtitle={hasId ? 'ID on file' : 'An Emirates ID or passport is needed before the contract'}
      right={hasId ? <Ionicons name="checkmark-circle" size={20} color={COLORS.success} /> : undefined}>
      {docs.map((d) => (
        <View key={d._id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft }}>
          <Ionicons name="document-text-outline" size={16} color={COLORS.purple600} />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink }}>{d.name}</Text>
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: ID_DOC_TYPES.includes(d.type) ? '#1D4ED8' : COLORS.ink3 }}>{DOC_TYPE_LABELS[d.type] ?? d.type}</Text>
          {!readOnly && (
            <Pressable onPress={() => confirmAction('Remove this document?', d.name, 'Remove', () => remove.mutate(d._id), { destructive: true })} hitSlop={8} accessibilityLabel={`Remove ${d.name}`}>
              <Ionicons name="close" size={16} color={COLORS.danger} />
            </Pressable>
          )}
        </View>
      ))}
      {loading && <ActivityIndicator color={COLORS.purple600} style={{ marginVertical: 8 }} />}
      {!readOnly && (
        <>
          <Text style={[labelStyle, { marginTop: 12 }]}>Upload as</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {['emirates_id', 'passport', 'visa', 'trade_license', 'other'].map((t) => (
              <Chip key={t} label={DOC_TYPE_LABELS[t]} active={docType === t} onPress={() => setDocType(t)} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <SecondaryButton grow icon="camera-outline" label="Camera" busy={upload.isPending} onPress={() => upload.mutate('camera')} />
            <SecondaryButton grow icon="images-outline" label="Photos" busy={upload.isPending} onPress={() => upload.mutate('library')} />
          </View>
          <View style={{ marginTop: 8 }}>
            <PrimaryButton full color={COLORS.whatsapp} icon="logo-whatsapp" label="Ask them for it on WhatsApp" busy={ask.isPending}
              disabled={!phone}
              onPress={() => confirmAction('Send the ID & details form?', `${name} gets a WhatsApp message with a form for their ID and details.`, 'Send', () => ask.mutate())} />
          </View>
          {awaiting && !hasId && <Text style={{ ...mutedText, marginTop: 8, fontSize: 12 }}>Waiting for their ID — checking every 15 seconds.</Text>}
        </>
      )}
    </Card>
  )
}

// ── Authorized persons and access type ──────────────────────────────────────

const ACCESS_TYPES = [{ key: '', label: 'Auto (from units)' }, { key: 'private', label: 'Private' }, { key: 'shared', label: 'Shared' }]
const ID_TYPES = ['Emirates ID', 'Passport']

export function PersonsEditor({ persons, setPersons, accessType, setAccessType, disabled }: {
  persons: AccessPerson[]; setPersons: (fn: (p: AccessPerson[]) => AccessPerson[]) => void
  accessType: string; setAccessType: (v: string) => void; disabled?: boolean
}) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={mutedText}>Family or staff who may also access the unit.</Text>
      {persons.map((p, i) => {
        const set = (patch: Partial<AccessPerson>) => setPersons((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
        return (
          <View key={i} style={{ padding: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.ink3 }}>Person {i + 1}</Text>
              {!disabled && (
                <Pressable onPress={() => setPersons((rows) => rows.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel={`Remove person ${i + 1}`}>
                  <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
                </Pressable>
              )}
            </View>
            <Input value={p.name} editable={!disabled} onChangeText={(t) => set({ name: t })} placeholder="Full name" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Input value={p.phone || ''} editable={!disabled} onChangeText={(t) => set({ phone: t })} placeholder="Phone" keyboardType="phone-pad" style={{ flex: 1 }} />
              <Input value={p.relation || ''} editable={!disabled} onChangeText={(t) => set({ relation: t })} placeholder="e.g. Spouse, Staff" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              {ID_TYPES.map((t) => <Chip key={t} small label={t} active={p.idType === t} onPress={disabled ? undefined : () => set({ idType: p.idType === t ? '' : t })} />)}
            </View>
            <Input value={p.idNumber || ''} editable={!disabled} onChangeText={(t) => set({ idNumber: t })} placeholder="ID number" />
          </View>
        )
      })}
      {!disabled && (
        <View style={{ alignSelf: 'flex-start' }}>
          <Chip label="+ Add person" onPress={() => setPersons((rows) => [...rows, { name: '', phone: '', relation: '', idType: '', idNumber: '' }])} />
        </View>
      )}
      <Text style={[labelStyle, { marginTop: 4, marginBottom: 0 }]}>Access Type</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {ACCESS_TYPES.map((a) => <Chip key={a.key} label={a.label} active={accessType === a.key} onPress={disabled ? undefined : () => setAccessType(a.key)} />)}
      </View>
    </View>
  )
}

// ── A small sheet with one text box: signing by typed name, or a cancel reason ──

export function TextSheet({ visible, title, message, placeholder, initial = '', confirmLabel, destructive, busy, onClose, onConfirm }: {
  visible: boolean; title: string; message: string; placeholder: string; initial?: string
  confirmLabel: string; destructive?: boolean; busy?: boolean
  onClose: () => void; onConfirm: (text: string) => void
}) {
  const insets = useSafeAreaInsets()
  const [text, setText] = useState(initial)
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} onShow={() => setText(initial)}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(31,31,31,0.4)' }} onPress={onClose} />
        <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: insets.bottom + 18, gap: 12 }}>
          <Text style={{ fontFamily: FONTS.display, fontSize: 18, color: COLORS.ink }}>{title}</Text>
          <Text style={mutedText}>{message}</Text>
          <Input value={text} onChangeText={setText} placeholder={placeholder} autoFocus />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <SecondaryButton grow label="Close" onPress={onClose} />
            <View style={{ flex: 1 }}>
              <PrimaryButton full label={confirmLabel} busy={busy} disabled={!text.trim()} color={destructive ? COLORS.danger : undefined}
                onPress={() => onConfirm(text.trim())} />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

// ── Hand-over to accounts ───────────────────────────────────────────────────

export function HandOverCard({ contractId, contractNo, customerName, onNote, readOnly }: {
  contractId: string; contractNo: string; customerName: string; onNote: (n: Note) => void; readOnly: boolean
}) {
  const accounts = useQuery({ queryKey: ['accounts-users'], queryFn: bookingApi.accountsUsers, staleTime: 5 * 60_000 })
  const tasks = useQuery({ queryKey: ['contract-tasks', contractId], queryFn: () => bookingApi.contractTasks(contractId) })
  const [title, setTitle] = useState('Raise the invoice in Zoho Books')
  const [owner, setOwner] = useState('')
  const [notes, setNotes] = useState('')
  // With one accounts user there is no choice to make.
  const ownerId = owner || (accounts.data?.length === 1 ? accounts.data[0]._id : '')

  const add = useMutation({
    mutationFn: () => bookingApi.addTask({ title: title.trim(), assignedTo: ownerId, contractId, contractNo, notes, customerName }),
    onSuccess: () => {
      onNote({ ok: true, text: `Assigned to ${accounts.data?.find((u) => u._id === ownerId)?.name ?? 'accounts'}, due today.` })
      setTitle(''); setNotes('')
      tasks.refetch()
    },
    onError: (e) => onNote({ ok: false, text: apiError(e) }),
  })

  return (
    <Card title="What happens next?" subtitle="Hand the rest to accounts — it lands on their board, due today">
      {!readOnly && (
        <View style={{ gap: 10 }}>
          <Input value={title} onChangeText={setTitle} placeholder="Raise the invoice in Zoho Books" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(accounts.data ?? []).map((u) => <Chip key={u._id} label={u.name} active={ownerId === u._id} onPress={() => setOwner(u._id)} />)}
            {accounts.isLoading && <ActivityIndicator color={COLORS.purple600} />}
            {accounts.data?.length === 0 && <Text style={mutedText}>No accounts user set up.</Text>}
          </View>
          <Input value={notes} onChangeText={setNotes} multiline placeholder="Notes for them — security deposit, payment method, Stripe auto-payment, billing cycle…" />
          <PrimaryButton label="Add task" icon="add" busy={add.isPending} disabled={!title.trim() || !ownerId} onPress={() => add.mutate()} />
        </View>
      )}
      {(tasks.data ?? []).length > 0 && (
        <View style={{ marginTop: 12, gap: 6 }}>
          <Text style={labelStyle}>Already assigned</Text>
          {tasks.data!.map((t) => (
            <View key={t._id} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 10.5, color: t.status === 'done' ? COLORS.success : COLORS.warnInk }}>
                {t.status === 'done' ? 'DONE' : t.status === 'in_progress' ? 'IN PROGRESS' : 'TO DO'}
              </Text>
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink }}>{t.title}</Text>
              <Text style={mutedText}>{t.assignedTo?.name ?? ''}</Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  )
}
