import { Modal, View, Text, Pressable, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS } from '../../lib/theme'
import { AED, fmtDate, money, STEPS, type UnitRow } from '../../lib/booking'
import { LinkText } from './ui'

export const DEAL_STAGES = ['Quotation sent', 'Accepted', 'Contract signed', 'Payment link sent', 'Paid'] as const

/**
 * The web's right-hand panel on Book Unit, as a sheet: what the customer is
 * getting, and where the deal is with the one thing to do next.
 */
export default function QuoteSummarySheet({
  visible, onClose, customerName, phone, units, from, to, weeks, total, serverTotal, firstDue, laterPayments,
  dealStage, nextText, nextStep, step, onGo,
}: {
  visible: boolean
  onClose: () => void
  customerName: string
  phone: string
  units: UnitRow[]
  from: string
  to: string
  weeks: number
  total: number
  serverTotal?: number
  firstDue: number
  laterPayments: string
  /** 0–5: how far along DEAL_STAGES the booking is; 5 = paid. */
  dealStage: number
  nextText: string
  nextStep: number
  step: number
  onGo: (step: number) => void
}) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(31,31,31,0.4)', justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{ backgroundColor: COLORS.paper, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%', paddingBottom: insets.bottom + 12 }}
        >
          <View style={{ alignItems: 'center', paddingVertical: 10 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: COLORS.line }} />
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 18 }}>
            <View>
              <Text style={heading}>Quote summary</Text>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 16, color: COLORS.ink }}>{customerName || 'No customer yet'}</Text>
              {!!phone && <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>{phone}</Text>}
              <View style={{ marginTop: 10, gap: 6 }}>
                {units.length ? units.map((u) => (
                  <View key={u.unitId} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13.5, color: COLORS.ink }}>
                      {u.unitNumber} <Text style={{ color: COLORS.ink3 }}>· {u.sizeSqf} sqft</Text>
                    </Text>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: COLORS.ink3 }}>{money(u.rate)}/4 wk</Text>
                  </View>
                )) : <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>No units picked yet</Text>}
                {!!from && !!to && (
                  <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>
                    {fmtDate(from)} → {fmtDate(to)}{weeks ? ` · ${weeks} weeks` : ''}
                  </Text>
                )}
              </View>
              {units.length > 0 && (
                <View style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.lineSoft, gap: 4 }}>
                  <View style={row}>
                    <Text style={{ fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.ink3 }}>Quotation total</Text>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.ink }}>{AED(total)}</Text>
                  </View>
                  {serverTotal !== undefined && Math.abs(serverTotal - total) >= 0.01 && (
                    <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.warnInk }}>The server prices this at {AED(serverTotal)}; that figure is the one saved.</Text>
                  )}
                  {firstDue > 0 && (
                    <View style={[row, { alignItems: 'baseline' }]}>
                      <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink }}>Due on move-in</Text>
                      <Text style={{ fontFamily: FONTS.display, fontSize: 20, color: COLORS.ink }}>{AED(firstDue)}</Text>
                    </View>
                  )}
                  {!!laterPayments && <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{laterPayments}</Text>}
                </View>
              )}
            </View>

            <View>
              <Text style={heading}>Deal progress</Text>
              <View style={{ gap: 10 }}>
                {DEAL_STAGES.map((label, i) => {
                  const done = i < dealStage
                  const now = i === dealStage
                  return (
                    <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{
                        width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: done ? COLORS.success : now ? COLORS.purple600 : '#fff',
                        borderWidth: done || now ? 0 : 2, borderColor: COLORS.control,
                      }}>
                        {done ? <Ionicons name="checkmark" size={13} color="#fff" /> : now ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' }} /> : null}
                      </View>
                      <Text style={{ fontFamily: now ? FONTS.bodyBold : FONTS.bodyMedium, fontSize: 13.5, color: done ? COLORS.success : now ? COLORS.ink : COLORS.ink3 }}>{label}</Text>
                    </View>
                  )
                })}
              </View>
              <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
                {dealStage >= 5 ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="checkmark-circle" size={17} color={COLORS.success} />
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.success }}>Paid — the booking is complete.</Text>
                  </View>
                ) : (
                  <>
                    <Text style={heading}>Next</Text>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink, marginBottom: 6 }}>{nextText}</Text>
                    {step === nextStep
                      ? <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.ink3 }}>You are on that step.</Text>
                      : <LinkText label={`Open ${STEPS[nextStep]} →`} onPress={() => { onClose(); onGo(nextStep) }} />}
                  </>
                )}
              </View>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const heading = { fontFamily: FONTS.bodyBold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' as const, color: COLORS.ink4, marginBottom: 8 }
const row = { flexDirection: 'row' as const, justifyContent: 'space-between' as const, gap: 8 }
