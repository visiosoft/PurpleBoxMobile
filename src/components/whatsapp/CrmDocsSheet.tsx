import { Modal, View, Text, Pressable, ScrollView, ActivityIndicator } from 'react-native'
import PressableScale from '../PressableScale'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { whatsappApi, type ChatDocument } from '../../lib/whatsapp'
import { apiError } from '../../lib/api'
import { COLORS, FONTS } from '../../lib/theme'

const AED = (n?: number) => (n == null ? '' : `AED ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** This person's quotes and contracts; tapping one asks to send its PDF. */
export default function CrmDocsSheet({ visible, phone, onSelect, onClose }: {
  visible: boolean; phone: string; onSelect: (kind: 'quote' | 'contract', doc: ChatDocument) => void; onClose: () => void
}) {
  const docs = useQuery({ queryKey: ['wa-documents', phone], queryFn: () => whatsappApi.documents(phone), enabled: visible && !!phone, staleTime: 30_000 })
  const quotes = docs.data?.quotes ?? []
  const contracts = docs.data?.contracts ?? []

  const row = (kind: 'quote' | 'contract', d: ChatDocument) => (
    <PressableScale
      key={`${kind}-${d._id}`}
      onPress={() => { onClose(); onSelect(kind, d) }}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 8, borderRadius: 14,
        borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white }}
    >
      <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: COLORS.purple100, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="document-text-outline" size={20} color={COLORS.purple600} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>
          {d.number} <Text style={{ fontFamily: FONTS.body, color: COLORS.ink3 }}>· {d.status.replace(/_/g, ' ')}</Text>
        </Text>
        <Text numberOfLines={1} style={{ marginTop: 2, fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>
          {[d.units.join(', '), kind === 'quote' ? AED(d.total) : `${day(d.startDate)} – ${day(d.endDate)}`].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Ionicons name="send" size={16} color={COLORS.purple600} />
    </PressableScale>
  )

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,23,48,0.35)', justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{ backgroundColor: COLORS.paper, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 24, maxHeight: '75%' }}
        >
          <View style={{ alignItems: 'center', paddingVertical: 10 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: COLORS.line }} />
          </View>
          <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.ink, paddingHorizontal: 20, paddingBottom: 10 }}>Send a quote or contract</Text>
          {docs.isLoading ? (
            <ActivityIndicator style={{ marginVertical: 24 }} color={COLORS.purple600} />
          ) : docs.isError ? (
            <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.danger, paddingHorizontal: 20, paddingBottom: 20 }}>{apiError(docs.error)}</Text>
          ) : quotes.length + contracts.length === 0 ? (
            <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink4, paddingHorizontal: 20, paddingBottom: 20 }}>
              This person has no quotes or contracts yet.
            </Text>
          ) : (
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}>
              {quotes.length > 0 && <Heading text="Quotes" />}
              {quotes.map((d) => row('quote', d))}
              {contracts.length > 0 && <Heading text="Contracts" />}
              {contracts.map((d) => row('contract', d))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function Heading({ text }: { text: string }) {
  return (
    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: COLORS.ink4, marginBottom: 6, marginTop: 4 }}>
      {text}
    </Text>
  )
}
