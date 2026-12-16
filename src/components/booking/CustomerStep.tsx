import { useEffect, useState } from 'react'
import { View, Text, ActivityIndicator, Modal, Pressable, ScrollView, KeyboardAvoidingView, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { bookingApi, type BookingCustomer } from '../../lib/booking'
import { apiError } from '../../lib/api'
import type { Lead } from '../../lib/leads'
import { COLORS, FONTS } from '../../lib/theme'
import PressableScale from '../PressableScale'
import { Banner, Card, Chip, Field, Input, LinkText, PrimaryButton, mutedText } from './ui'

/**
 * Step 1 — who the rental is for: search the customers (name, phone or
 * email, live), take the one the lead already has, or add a new one. Added
 * here they are a prospect; the server makes them a tenant with the contract.
 */
export default function CustomerStep({ customer, onPick, lead, locked, readOnly }: {
  customer: BookingCustomer | null
  onPick: (c: BookingCustomer | null) => void
  lead: Lead | null
  /** A contract exists: the customer can no longer change here. */
  locked: boolean
  readOnly: boolean
}) {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  const results = useQuery({
    queryKey: ['customers-search', search],
    queryFn: () => bookingApi.searchCustomers(search),
    enabled: search.length >= 2 && !customer,
    staleTime: 30_000,
  })

  const fromLead = useMutation({
    mutationFn: () => bookingApi.createCustomer({ fullName: lead!.fullName, phone: lead!.phone || '', email: lead!.email || '', notes: lead!.notes || '' }),
    onSuccess: (c) => onPick(c),
  })

  return (
    <Card
      title="Customer"
      subtitle="Who is this rental for?"
      right={!customer && !readOnly ? <LinkText label="+ New Customer" onPress={() => setCreating(true)} /> : undefined}
    >
      {customer ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: COLORS.surfaceAlt }}>
          <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="person" size={19} color={COLORS.purple600} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.ink }}>{customer.fullName}</Text>
            <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>{[customer.phone, customer.email].filter(Boolean).join(' · ') || 'No contact details'}</Text>
          </View>
          {!locked && !readOnly && <LinkText label="Change" onPress={() => { onPick(null); setQ('') }} />}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 15, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 12 }}>
            <Ionicons name="search" size={16} color={COLORS.ink4} />
            <Input
              value={q}
              onChangeText={setQ}
              placeholder="Search by name, phone, or email…"
              autoCorrect={false}
              style={{ flex: 1, borderWidth: 0, minHeight: 40, paddingHorizontal: 0 }}
            />
            {results.isFetching && <ActivityIndicator size="small" color={COLORS.purple600} />}
          </View>

          {search.length >= 2 && (
            results.isError ? <Banner kind="error" text={apiError(results.error)} />
              : results.data && results.data.length === 0 ? (
                <Text style={mutedText}>Nobody matches “{search}”. Add them with + New Customer.</Text>
              ) : (
                <View style={{ borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, overflow: 'hidden' }}>
                  {(results.data ?? []).map((c, i) => (
                    <PressableScale key={c._id} onPress={() => { onPick(c); setQ('') }}
                      style={{ paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.lineSoft, backgroundColor: '#fff' }}>
                      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>{c.fullName}</Text>
                      <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{c.phone || c.email || 'No contact'}</Text>
                    </PressableScale>
                  ))}
                </View>
              )
          )}

          {!!lead && !search && !readOnly && (
            <View style={{ padding: 12, borderRadius: 14, backgroundColor: COLORS.surfaceAlt, gap: 8 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>{lead.fullName}</Text>
              <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{lead.phone}{lead.email ? ` · ${lead.email}` : ''} — from lead</Text>
              <PrimaryButton icon="person-add-outline" label="Create customer from lead" busy={fromLead.isPending} onPress={() => fromLead.mutate()} />
              {fromLead.isError && <Banner kind="error" text={apiError(fromLead.error)} />}
            </View>
          )}
        </View>
      )}

      <NewCustomerSheet
        visible={creating}
        onClose={() => setCreating(false)}
        initialName={/\d/.test(q) ? '' : q}
        initialPhone={/\d{5,}/.test(q.replace(/\D/g, '')) ? q : ''}
        onCreated={(c) => { setCreating(false); setQ(''); onPick(c) }}
      />
    </Card>
  )
}

function NewCustomerSheet({ visible, onClose, onCreated, initialName, initialPhone }: {
  visible: boolean; onClose: () => void; onCreated: (c: BookingCustomer) => void; initialName: string; initialPhone: string
}) {
  const insets = useSafeAreaInsets()
  const [fullName, setFullName] = useState('')
  const [tenantType, setTenantType] = useState<'individual' | 'company'>('individual')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')

  // Starts fresh, from the lead, each time it opens.
  const reset = () => { setFullName(initialName); setPhone(initialPhone); setEmail(''); setAddress(''); setNotes(''); setTenantType('individual') }

  const create = useMutation({
    mutationFn: () => bookingApi.createCustomer({ fullName: fullName.trim(), tenantType, phone: phone.trim(), email: email.trim(), address: address.trim(), notes: notes.trim() }),
    onSuccess: onCreated,
  })
  const ready = fullName.trim().length > 1 && phone.replace(/\D/g, '').length >= 7

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} onShow={reset}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(31,31,31,0.4)', justifyContent: 'flex-end' }} onPress={onClose}>
          <Pressable onPress={(e) => e.stopPropagation()} style={{ backgroundColor: COLORS.paper, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '92%' }}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 20, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontFamily: FONTS.display, fontSize: 19, color: COLORS.ink }}>New Customer</Text>
                <Pressable onPress={onClose} hitSlop={10}><Ionicons name="close" size={22} color={COLORS.ink3} /></Pressable>
              </View>
              <Field label="Full Name *"><Input value={fullName} onChangeText={setFullName} placeholder="As on their ID" autoCapitalize="words" /></Field>
              <Field label="Type">
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Chip label="Individual" active={tenantType === 'individual'} onPress={() => setTenantType('individual')} />
                  <Chip label="Company" active={tenantType === 'company'} onPress={() => setTenantType('company')} />
                </View>
              </Field>
              <Field label="Phone *"><Input value={phone} onChangeText={setPhone} placeholder="050 123 4567" keyboardType="phone-pad" /></Field>
              <Field label="Email (needed before the contract)">
                <Input value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
              </Field>
              <Field label="Address"><Input value={address} onChangeText={setAddress} placeholder="Optional" /></Field>
              <Field label="Notes"><Input value={notes} onChangeText={setNotes} placeholder="Optional" multiline /></Field>
              {create.isError && <Banner kind="error" text={apiError(create.error)} />}
              <PrimaryButton label="Create & Select" icon="checkmark" busy={create.isPending} disabled={!ready} onPress={() => create.mutate()} />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  )
}
