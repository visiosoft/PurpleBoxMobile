import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, ScrollView, ActivityIndicator, Pressable, Platform, KeyboardAvoidingView, Alert, AppState, Linking } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { leadApi, type Lead } from '../src/lib/leads'
import { whatsappApi } from '../src/lib/whatsapp'
import { api, apiError } from '../src/lib/api'
import { confirmAction } from '../src/lib/alert'
import { openApiFile } from '../src/lib/files'
import { localDb } from '../src/lib/localDb'
import { useAuth } from '../src/lib/auth'
import {
  bookingApi, STEPS, DEFAULT_ADDONS, ID_DOC_TYPES, MISSING_DETAILS,
  AED, addDaysISO, addWeeksISO, dubaiDay, dubaiToday, fmtDate, idOf, quoteTotals, r2, rateNote, rowsFromQuote, statusLabel,
  termWeeks, unitAmount, waPhone,
  type AccessPerson, type AddOnRow, type BookingCustomer, type PayLink, type PlanRow, type Quote, type QuoteStatus, type UnitRow,
} from '../src/lib/booking'
import { COLORS, FONTS } from '../src/lib/theme'
import CustomerStep from '../src/components/booking/CustomerStep'
import UnitsStep from '../src/components/booking/UnitsStep'
import { AutoPaymentsCard, LinkTypePicker } from '../src/components/booking/CardSubscription'
import QuoteSummarySheet from '../src/components/booking/QuoteSummarySheet'
import { AgreementPlan, InstalmentRows, UpfrontPicker } from '../src/components/booking/PlanEditor'
import { HandOverCard, IdDocsCard, PersonsEditor, TextSheet, type Note } from '../src/components/booking/ContractParts'
import {
  Banner, Card, Chip, Input, Line, LinkText, NumInput, PrimaryButton, SecondaryButton, ToggleLine,
  STATUS_TONE, copyText, mutedText, shareText,
} from '../src/components/booking/ui'

/**
 * Book Unit — the web's five-step wizard (client/src/pages/NewQuote.tsx):
 * Customer → Units → Quotation → Contract → Payment, on the same endpoints,
 * so a booking started here can be finished on the web and the other way round.
 *
 * Opened with ?quoteId= (resume a booking from the hub), ?leadId= (book for a
 * lead; resumes their newest quote) and optionally ?unit= (the unit the rep
 * started from), or with nothing for a new booking.
 *
 * Unsaved changes are kept on the phone (a draft per booking) so they survive
 * the app going to the background, and leaving asks first.
 */

type Form = {
  customer: BookingCustomer | null
  from: string
  to: string
  customEnd: boolean
  units: UnitRow[]
  addOns: AddOnRow[]
  notes: string
  terms: string
  deposit: number
  holdAdvance: boolean
  vatEnabled: boolean
  cardFeeEnabled: boolean
  cardFeePct: number
  adjustment: number
  paymentPlan: PlanRow[]
  agreementRows: PlanRow[]
  upfrontWeeks: number
}
type Draft = { savedAt: number; form: Form }
type Init = { lead: Lead | null; quote: Quote | null; customer: BookingCustomer | null; draft: Draft | null; draftKey: string }

const draftKeyOf = (quoteId?: string | null, leadId?: string | null) =>
  `book-draft:${quoteId ? quoteId : leadId ? `lead:${leadId}` : 'new'}`

export default function BookScreen() {
  const { quoteId, leadId, unit } = useLocalSearchParams<{ quoteId?: string; leadId?: string; unit?: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()

  // Everything the wizard starts from, loaded once: the booking (or the lead's
  // newest one, as the web resumes), the lead, the customer, and any draft.
  const init = useQuery<Init>({
    queryKey: ['book-init', quoteId ?? '', leadId ?? ''],
    gcTime: 0,
    queryFn: async () => {
      const quote = quoteId
        ? await bookingApi.getQuote(quoteId)
        : leadId ? (await bookingApi.quotesForLead(leadId))[0] ?? null : null
      const leadRef = leadId || idOf(quote?.lead)
      const lead = leadRef ? await leadApi.get(leadRef).catch(() => null) : null
      let customer: BookingCustomer | null = null
      if (quote?.customer && typeof quote.customer === 'object') customer = quote.customer
      else if (typeof quote?.customer === 'string') customer = await api.get<BookingCustomer>(`/customers/${quote.customer}`).then((r) => r.data).catch(() => null)
      else if (lead?.phone) customer = await bookingApi.findCustomer(lead.phone).catch(() => null)
      const draftKey = draftKeyOf(quote?._id, leadId)
      const raw = await localDb.getItem(draftKey).catch(() => null)
      let draft: Draft | null = null
      try { draft = raw ? (JSON.parse(raw) as Draft) : null } catch { draft = null }
      return { lead, quote, customer, draft, draftKey }
    },
  })

  if (!init.data) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.surfaceAlt, paddingTop: insets.top + 6 }}>
        <Header title="Book Unit" subtitle="" onBack={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
          {init.isError ? (
            <>
              <Text style={{ fontFamily: FONTS.body, fontSize: 13.5, color: COLORS.danger, textAlign: 'center' }}>{apiError(init.error)}</Text>
              <SecondaryButton label="Try again" icon="refresh" onPress={() => init.refetch()} />
            </>
          ) : <ActivityIndicator color={COLORS.purple600} />}
        </View>
      </View>
    )
  }
  return <Wizard init={init.data} unitParam={unit} />
}

function formFromServer(lead: Lead | null, quote: Quote | null, customer: BookingCustomer | null): Form {
  const units = quote ? rowsFromQuote(quote) : []
  let from = units[0]?.startDate || ''
  let to = units[0]?.endDate || ''
  let customEnd = false
  if (!from) {
    // A new booking starts from what the lead told us: the date they need it
    // from, and how long once a rep has confirmed it.
    const today = dubaiToday()
    const wanted = dubaiDay(lead?.storageStartAt || lead?.intendedStartDate || '')
    from = wanted && wanted >= today ? wanted : addDaysISO(today, 1)
    const n = Number(lead?.durationValue) || 0
    if (lead?.lengthOfStayConfirmedAt && n > 0) {
      if (lead.durationUnit === 'week') to = addWeeksISO(from, n)
      else {
        const [y, m, d] = from.split('-').map(Number)
        to = addDaysISO(new Date(Date.UTC(y, m - 1 + n, d)).toISOString().slice(0, 10), -1)
        customEnd = true
      }
    }
  } else {
    // A saved end that is not a whole number of weeks was a custom end date.
    customEnd = ((Date.parse(to) - Date.parse(from)) / 86400000 + 1) % 7 !== 0
  }
  const rows = (r?: { amount: number; dueDate: string; notes?: string }[]) => (r || []).map((x) => ({ amount: x.amount, dueDate: dubaiDay(x.dueDate), notes: x.notes || '' }))
  return {
    customer,
    from, to, customEnd, units,
    addOns: (quote?.addOns ?? []).map((a) => ({ name: a.name, description: a.description || '', quantity: a.quantity, rate: a.rate })),
    notes: quote?.notes ?? '',
    terms: quote?.termsAndConditions ?? '',
    deposit: quote?.deposit ?? 0,
    // Server default is true; only an explicit false (removed) turns it off.
    holdAdvance: quote?.holdAdvance !== false,
    vatEnabled: quote?.vatEnabled !== false,
    // Off unless the quote itself says otherwise.
    cardFeeEnabled: Boolean(quote?.cardFeeEnabled),
    cardFeePct: quote?.cardFeePct ?? 3,
    adjustment: quote?.adjustment ?? 0,
    paymentPlan: rows(quote?.paymentPlan),
    agreementRows: rows(quote?.paymentSchedule),
    upfrontWeeks: Number(quote?.upfrontWeeks) || 4,
  }
}

/** The quote as the server takes it — the web's buildQuoteBody(), field for field. No total: the server works it out. */
function quoteBody(f: Form, leadId: string) {
  const plan = (rows: PlanRow[]) => rows.filter((r) => Number(r.amount) > 0 && r.dueDate).map((r) => ({ amount: Number(r.amount), dueDate: r.dueDate, notes: r.notes }))
  return {
    customer: f.customer?._id,
    lead: leadId || undefined,
    billingPeriod: 'monthly',
    expiryDate: addDaysISO(dubaiToday(), 30),
    notes: f.notes,
    paymentPlan: plan(f.paymentPlan),
    upfrontWeeks: f.upfrontWeeks,
    paymentSchedule: plan(f.agreementRows),
    // Only when loaded or edited: undefined leaves the standard terms alone.
    ...(f.terms ? { termsAndConditions: f.terms } : {}),
    deposit: Number(f.deposit) || 0,
    holdAdvance: f.holdAdvance,
    vatEnabled: f.vatEnabled,
    cardFeeEnabled: f.cardFeeEnabled,
    cardFeePct: f.cardFeePct,
    adjustment: f.adjustment,
    units: f.units.map((u) => ({
      unit: u.unitId, unitNumber: u.unitNumber, sizeSqf: u.sizeSqf, floor: u.floor,
      startDate: u.startDate, endDate: u.endDate, rate: u.rate, discountPct: u.discountPct,
      restDiscountPct: u.restDiscountPct || 0, midDiscountPct: u.midDiscountPct ?? null, discountPlan: u.discountPlan || [],
    })),
    addOns: f.addOns.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), description: a.description, quantity: a.quantity, rate: a.rate })),
    items: [],
  }
}

/** What POST /quotes/plan-preview needs — the web's planBody. */
function planBody(f: Form) {
  return {
    customer: f.customer?._id, deposit: Number(f.deposit) || 0, holdAdvance: f.holdAdvance, vatEnabled: f.vatEnabled, adjustment: f.adjustment, upfrontWeeks: f.upfrontWeeks,
    units: f.units.map((u) => ({
      unit: u.unitId, unitNumber: u.unitNumber, startDate: u.startDate, endDate: u.endDate, rate: u.rate, discountPct: u.discountPct,
      restDiscountPct: u.restDiscountPct || 0, midDiscountPct: u.midDiscountPct ?? null, discountPlan: u.discountPlan || [],
    })),
    addOns: f.addOns.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), description: a.description, quantity: a.quantity, rate: a.rate })),
  }
}

/** The plan and the server's own total for what is on screen, asked for 400 ms after the last change (as the web). */
function usePlanPreview(body: Record<string, unknown>, enabled: boolean) {
  const key = JSON.stringify(body)
  const [settled, setSettled] = useState(key)
  useEffect(() => {
    const t = setTimeout(() => setSettled(key), 400)
    return () => clearTimeout(t)
  }, [key])
  return useQuery({
    queryKey: ['plan-preview', settled],
    queryFn: () => bookingApi.planPreview(JSON.parse(settled)),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}

function Wizard({ init, unitParam }: { init: Init; unitParam?: string }) {
  const router = useRouter()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const qc = useQueryClient()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const readOnly = user?.role === 'accounts'
  const { lead, quote: resume } = init

  // ── Server state of the booking ───────────────────────────────────────────
  const [quoteId, setQuoteId] = useState(resume?._id ?? '')
  const [quoteNo, setQuoteNo] = useState(resume?.quoteNo ?? '')
  const [quoteStatus, setQuoteStatus] = useState<QuoteStatus>(resume?.status ?? 'draft')
  const [contractId, setContractId] = useState(idOf(resume?.contract))
  const leadId = lead?._id || idOf(resume?.lead)

  // ── The form, its saved baseline and its draft ───────────────────────────
  const serverForm = useMemo(() => formFromServer(lead, resume, init.customer), [lead, resume, init.customer])
  const [form, setForm] = useState<Form>(() => (init.draft && !readOnly ? init.draft.form : serverForm))
  const [baseline, setBaseline] = useState(() => JSON.stringify(serverForm))
  const [restoredAt, setRestoredAt] = useState(init.draft && !readOnly ? init.draft.savedAt : 0)
  const patch = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }))
  const dirty = !readOnly && JSON.stringify(form) !== baseline
  const draftKey = draftKeyOf(quoteId, leadId || null)
  const firstDraftKey = useRef(init.draftKey)

  // Kept on the phone while unsaved, so a call or a switch of app loses nothing.
  const latest = useRef({ form, dirty, draftKey })
  useEffect(() => { latest.current = { form, dirty, draftKey } })
  useEffect(() => {
    const t = setTimeout(() => {
      if (dirty) localDb.setItem(draftKey, JSON.stringify({ savedAt: Date.now(), form } satisfies Draft)).catch(() => {})
      else localDb.removeItem(draftKey).catch(() => {})
    }, 500)
    return () => clearTimeout(t)
  }, [form, dirty, draftKey])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      const { form: f, dirty: d, draftKey: k } = latest.current
      if (s !== 'active' && d) localDb.setItem(k, JSON.stringify({ savedAt: Date.now(), form: f } satisfies Draft)).catch(() => {})
    })
    return () => sub.remove()
  }, [])

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return
    return navigation.addListener('beforeRemove', (e) => {
      e.preventDefault()
      Alert.alert('Unsaved changes', 'This booking has changes that are not saved yet.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Keep as draft', onPress: () => navigation.dispatch(e.data.action) },
        {
          text: 'Discard', style: 'destructive',
          onPress: () => { localDb.removeItem(draftKey).catch(() => {}); navigation.dispatch(e.data.action) },
        },
      ])
    })
  }, [navigation, dirty, draftKey])

  // ── Step ──────────────────────────────────────────────────────────────────
  const [step, setStepRaw] = useState(() => {
    if (!resume) return 0
    if (typeof resume.flowStep === 'number' && resume.flowStep >= 0) return Math.min(4, resume.flowStep)
    const c = resume.contract && typeof resume.contract === 'object' ? resume.contract : null
    return c ? (c.status === 'active' ? 4 : 3) : 2
  })
  const scroll = useRef<ScrollView>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)

  const { customer, from, to, units, addOns } = form
  const name = customer?.fullName || lead?.fullName || ''
  const phone = customer?.phone || lead?.phone || ''
  const stayWeeks = from && to ? termWeeks(from, to) : 0
  const totals = quoteTotals(form)

  // ── Contract, invoice, documents ──────────────────────────────────────────
  const flow = useQuery({
    queryKey: ['flow-contract', contractId],
    queryFn: () => bookingApi.contract(contractId),
    enabled: !!contractId,
  })
  const contract = flow.data?.contract
  const invoice = flow.data?.invoices?.[0]
  const paidTotal = (flow.data?.invoices ?? []).reduce((s, i) => s + Number(i.paymentMade ?? 0), 0)
  const invoiceTotal = Number(invoice?.total || 0)
  const paid = Boolean(invoice && (invoice.status === 'paid' || (invoiceTotal > 0 && paidTotal >= invoiceTotal - 0.01)))
  const signed = Boolean(contract && !['draft', 'pending_signature', 'cancelled'].includes(contract.status))
  const [payLink, setPayLink] = useState<PayLink | null>(null)
  // Our own address, not Stripe's: it keeps working in a sent message when a new link replaces an expired one.
  const payUrl = payLink?.payUrl || (invoice?.stripePaymentLinkUrl ? bookingApi.invoicePayUrl(invoice._id) : '')

  const [awaitingId, setAwaitingId] = useState(false)
  const docs = useQuery({
    queryKey: ['customer-docs', customer?._id],
    queryFn: () => bookingApi.documents(customer!._id),
    enabled: !!customer && step >= 3 && !contractId,
    // After asking for the ID on WhatsApp, look for it until it arrives.
    refetchInterval: awaitingId ? 15000 : false,
  })
  const hasId = (docs.data ?? []).some((d) => ID_DOC_TYPES.includes(d.type))

  const [persons, setPersons] = useState<AccessPerson[]>([])
  const [accessType, setAccessType] = useState('')
  // Once the contract loads, its own options are the ones to edit.
  const [optionsFor, setOptionsFor] = useState('')
  if (contract && contract._id !== optionsFor) {
    setOptionsFor(contract._id)
    setPersons(contract.authorizedPersons ?? [])
    setAccessType(contract.accessType ?? '')
  }

  // ── Plan and the server's total ───────────────────────────────────────────
  const previewReady = units.length > 0 && units.every((u) => u.startDate && u.endDate)
  const preview = usePlanPreview(planBody(form), previewReady)
  const serverTotal = previewReady ? preview.data?.quoteTotal : undefined
  const planRowsShown: PlanRow[] = form.agreementRows.length ? form.agreementRows : (preview.data?.rows ?? []).map((r) => ({ ...r }))
  const firstDue = form.paymentPlan.length ? Number(form.paymentPlan[0]?.amount) || 0 : Number(planRowsShown[0]?.amount) || 0
  const payments = form.paymentPlan.length || planRowsShown.length
  const laterPayments = payments > 1 ? `Then ${payments - 1} more payment${payments === 2 ? '' : 's'}${form.paymentPlan.length ? ' (instalments)' : ' every four weeks'}` : ''
  const maxUpfront = Math.max(4, stayWeeks - (form.holdAdvance ? Math.min(4, stayWeeks) : 0))

  // ── Where the deal is ─────────────────────────────────────────────────────
  const dealStage = !quoteId || quoteStatus === 'draft' ? 0 : quoteStatus !== 'accepted' ? 1 : !signed ? 2 : paid ? 5 : !payUrl ? 3 : 4
  const nextStep = dealStage <= 1 ? 2 : dealStage === 2 ? 3 : 4
  const nextText = [
    !customer || !units.length ? 'Pick the customer and units, then send the quotation' : 'Send the quotation',
    'Mark the quotation accepted when they say yes',
    !contractId ? (hasId ? 'Create the contract' : 'Get their ID, then create the contract') : 'Get the contract signed',
    'Make the Zoho invoice & payment link',
    'Waiting for the payment',
  ][Math.min(dealStage, 4)]
  const stepSummary = [
    name || 'Not picked yet',
    units.length ? `${units.map((u) => u.unitNumber).join(', ')}${stayWeeks ? ` · ${stayWeeks} wk` : ''}` : 'No units yet',
    quoteId ? `${quoteNo || 'Saved'} · ${quoteStatus}` : 'Not saved yet',
    contract ? `${contract.contractNo} · ${statusLabel(contract.status).toLowerCase()}` : contractId ? 'Made' : 'Not made yet',
    paid ? 'Paid' : payUrl ? 'Link sent · waiting' : contractId ? 'Link not made' : '—',
  ]
  const stepsDone = [!!customer, units.length > 0, !!quoteId, !!contractId, !!payUrl || paid, paid]
  // Once the contract is made, the quotation it came from stays as it is.
  const quoteLocked = readOnly || !!contractId

  function unitsProblem(): string | null {
    if (!from || !to) return 'Set the start date and how long.'
    if (to <= from) return 'The end date must be after the start date.'
    if (!units.length) return 'Pick at least one unit.'
    if (units.some((u) => !u.startDate || !u.endDate)) return 'Each selected unit needs start and end dates.'
    return null
  }

  /** Saved on the quote as the web does, so either side resumes where the other left off. */
  function setStep(next: number, ids?: { quote?: string; contract?: string }) {
    const s = Math.max(0, Math.min(4, next))
    setStepRaw(s)
    setNote(null)
    scroll.current?.scrollTo({ y: 0, animated: false })
    const q = ids?.quote ?? quoteId
    if (q && !readOnly) {
      const done = [...stepsDone]
      if (ids?.quote) done[2] = true
      if (ids?.contract) done[3] = true
      bookingApi.setStep(q, s, done).catch(() => {})
    }
  }
  function goTo(i: number) {
    if (i === step) return
    if (i >= 1 && !customer) { setNote({ ok: false, text: 'Choose the customer first.' }); return }
    if (i >= 2 && unitsProblem()) { setStepRaw(1); setNote({ ok: false, text: unitsProblem()! }); return }
    setStep(i)
  }

  function setPeriod(nextFrom: string, nextTo: string, customEnd: boolean) {
    setForm((f) => ({
      ...f, from: nextFrom, to: nextTo, customEnd,
      units: f.units.map((u) => ({ ...u, startDate: nextFrom, endDate: nextTo || u.endDate })),
      // The plan follows the dates.
      agreementRows: [],
    }))
  }

  // ── Saving ────────────────────────────────────────────────────────────────
  function afterSave(q: Quote, saved: Form) {
    setQuoteId(q._id)
    setQuoteNo(q.quoteNo || '')
    setQuoteStatus(q.status)
    setBaseline(JSON.stringify(saved))
    setRestoredAt(0)
    localDb.removeItem(firstDraftKey.current).catch(() => {})
    localDb.removeItem(draftKeyOf(q._id, null)).catch(() => {})
    qc.invalidateQueries({ queryKey: ['quotes'] })
    if (leadId) qc.invalidateQueries({ queryKey: ['lead', leadId] })
  }
  const save = useMutation({
    mutationFn: async (f: Form = form) => ({ q: await bookingApi.saveQuote(quoteId || null, quoteBody(f, leadId)), f }),
    onSuccess: ({ q, f }) => afterSave(q, f),
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  /** A price toggle on a saved quote is saved the moment it changes, as on the web. */
  function toggle(p: Partial<Form>) {
    const next = { ...form, ...p }
    setForm(next)
    if (quoteId && !quoteLocked) save.mutate(next)
  }

  /** Through our own number, so it lands in the CRM chat. When WhatsApp refuses
   *  (no message from them in 24 hours) the rep gets WhatsApp on their own phone, message ready. */
  async function sendOnWhatsApp(text: string, what: string): Promise<boolean> {
    const toNum = waPhone(phone)
    const waUrl = `https://wa.me/${toNum}?text=${encodeURIComponent(text)}`
    if (!toNum) { setNote({ ok: false, text: `No phone number for ${name}.` }); return false }
    try {
      await whatsappApi.send(toNum, text)
      setNote({ ok: true, text: `${what} sent on WhatsApp — it is in the chat.` })
      return true
    } catch (e) {
      const closed = Boolean((e as { response?: { data?: { windowClosed?: boolean } } })?.response?.data?.windowClosed)
      setNote({
        ok: false,
        text: closed ? `They have not written in the last 24 hours, so WhatsApp will only take the ${what.toLowerCase()} from your phone.` : `Could not send the ${what.toLowerCase()}: ${apiError(e)}`,
        waUrl,
      })
      return false
    }
  }

  const sendQuote = useMutation({
    mutationFn: async () => {
      const q = await bookingApi.saveQuote(quoteId || null, quoteBody(form, leadId))
      afterSave(q, form)
      const { url } = await bookingApi.share(q._id, 'whatsapp')
      setQuoteStatus((s) => (s === 'draft' ? 'sent' : s))
      return { q, url }
    },
    onSuccess: async ({ q, url }) => {
      qc.invalidateQueries({ queryKey: ['quotes'] })
      const ok = await sendOnWhatsApp(`Hello ${name},\n\nPlease find your storage quotation ${q.quoteNo} — ${AED(q.total)}.\nView the quote here: ${url}\n\nThank you — PurpleBox`, 'Quotation')
      if (ok) setStep(3, { quote: q._id })
    },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  const sendEmail = useMutation({
    mutationFn: async () => {
      let id = quoteId
      if (dirty || !id) { const q = await bookingApi.saveQuote(quoteId || null, quoteBody(form, leadId)); afterSave(q, form); id = q._id }
      return bookingApi.sendEmail(id, { to: customer!.email! })
    },
    onSuccess: (r) => {
      setQuoteStatus((s) => (s === 'draft' ? 'sent' : s))
      qc.invalidateQueries({ queryKey: ['quotes'] })
      setNote({ ok: true, text: `Quotation emailed to ${r.to}.` })
    },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  const [pdfBusy, setPdfBusy] = useState(false)
  async function openPdf(markSent: boolean) {
    setPdfBusy(true)
    try {
      await openApiFile(`/quotes/${quoteId}/pdf`, { label: quoteNo || 'quotation', params: markSent ? { downloaded: '1' } : undefined })
      if (markSent) { setQuoteStatus((s) => (s === 'draft' ? 'sent' : s)); qc.invalidateQueries({ queryKey: ['quotes'] }) }
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : apiError(e) })
    } finally {
      setPdfBusy(false)
    }
  }

  const setStatus = useMutation({
    mutationFn: (s: QuoteStatus) => bookingApi.setStatus(quoteId, s),
    onSuccess: (q) => { setQuoteStatus(q.status); qc.invalidateQueries({ queryKey: ['quotes'] }); setNote({ ok: true, text: `${quoteNo} marked ${q.status}.` }) },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })

  // ── Contract ──────────────────────────────────────────────────────────────
  const optionsBody = () => ({ authorizedPersons: persons.filter((p) => p.name.trim()), accessType: accessType || undefined, paymentMethod: contract?.paymentMethod || undefined })
  const createContract = useMutation({
    mutationFn: async () => {
      /* Made for the client on the saved quote: if the client was changed in
         step 1 after saving, save that first (as the web does). */
      const saved = await bookingApi.getQuote(quoteId)
      if (customer && idOf(saved.customer) !== customer._id) afterSave(await bookingApi.saveQuote(quoteId, quoteBody(form, leadId)), form)
      if (saved.status !== 'accepted') await bookingApi.setStatus(quoteId, 'accepted')
      return bookingApi.convertToContract(quoteId, { authorizedPersons: persons.filter((p) => p.name.trim()), accessType: accessType || undefined })
    },
    onSuccess: (r) => {
      setContractId(r.contractId)
      setQuoteStatus('accepted')
      setAwaitingId(false)
      setStep(3, { contract: r.contractId })
      qc.invalidateQueries({ queryKey: ['quotes'] })
      setNote({ ok: true, text: `Contract ${r.contractNo} created, with its first invoice ${r.invoiceNo}.` })
    },
    onError: (e) => {
      const msg = apiError(e)
      setNote({ ok: false, text: MISSING_DETAILS.test(msg) ? `${msg} Add the missing details above, then create the contract.` : msg })
    },
  })
  const saveOptions = useMutation({
    mutationFn: () => bookingApi.saveContractOptions(contractId, optionsBody()),
    onSuccess: () => { flow.refetch(); setNote({ ok: true, text: 'Contract options saved.' }) },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  const [signingUrl, setSigningUrl] = useState('')
  const makeSigningLink = useMutation({
    mutationFn: () => bookingApi.signingLink(contractId),
    onSuccess: (url) => { setSigningUrl(url); flow.refetch() },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  const [signOpen, setSignOpen] = useState(false)
  const signInPerson = useMutation({
    mutationFn: (signer: string) => bookingApi.signInPerson(contractId, signer),
    onSuccess: () => { setSignOpen(false); flow.refetch(); qc.invalidateQueries({ queryKey: ['quotes'] }); setNote({ ok: true, text: 'Contract signed.' }) },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  const [cancelOpen, setCancelOpen] = useState(false)
  const cancelContract = useMutation({
    mutationFn: (reason: string) => bookingApi.cancelContract(contractId, reason),
    onSuccess: () => { setCancelOpen(false); flow.refetch(); qc.invalidateQueries({ queryKey: ['quotes'] }); setNote({ ok: true, text: 'Contract cancelled; its units are released.' }) },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  const [email, setEmail] = useState('')
  const saveEmail = useMutation({
    mutationFn: () => bookingApi.updateCustomer(customer!._id, { email: email.trim() }),
    onSuccess: (c) => { patch({ customer: { ...customer!, ...c } }); setEmail(''); setNote({ ok: true, text: 'Email saved on the customer.' }) },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })

  // ── Payment ───────────────────────────────────────────────────────────────
  const setUpfront = useMutation({
    mutationFn: (weeks: number) => bookingApi.upfront(quoteId, weeks),
    onSuccess: (d) => {
      patch({ upfrontWeeks: d.upfrontWeeks, agreementRows: [] })
      setBaseline((b) => JSON.stringify({ ...JSON.parse(b), upfrontWeeks: d.upfrontWeeks, agreementRows: [] }))
      setPayLink(null)
      flow.refetch()
      qc.invalidateQueries({ queryKey: ['quotes'] })
      setNote(d.zohoError ? { ok: false, text: `Changed here, but not in Zoho Books: ${d.zohoError}` } : null)
    },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  function changeUpfront(w: number) {
    const weeks = Math.min(Math.max(4, Math.round(w) || 4), maxUpfront)
    if (contractId && quoteId) setUpfront.mutate(weeks)
    else patch({ upfrontWeeks: weeks, agreementRows: [] })
  }
  /* The rest of the contract charged to the same card, every four weeks. The
     server says whether this contract can have it and what it would charge. */
  const cardSub = useQuery({
    queryKey: ['card-subscription', contractId],
    queryFn: () => bookingApi.cardSubscription(contractId),
    enabled: !!contractId && step === 4,
  })
  const [oneTime, setOneTime] = useState(false)
  const recurring = !oneTime && !!cardSub.data?.available
  const [stopOpen, setStopOpen] = useState(false)
  const stopSub = useMutation({
    mutationFn: (reason: string) => bookingApi.stopCardSubscription(contractId, reason),
    onSuccess: () => { setStopOpen(false); setPayLink(null); cardSub.refetch(); flow.refetch(); setNote({ ok: true, text: 'Automatic payments stopped. The card will not be charged again.' }) },
    onError: (e) => { setStopOpen(false); setNote({ ok: false, text: apiError(e) }) },
  })
  const makePayLink = useMutation({
    mutationFn: () => bookingApi.invoicePayLink(invoice!._id, recurring),
    onSuccess: (l) => { setPayLink(l); flow.refetch(); cardSub.refetch(); qc.invalidateQueries({ queryKey: ['quotes'] }) },
    onError: (e) => setNote({ ok: false, text: apiError(e) }),
  })
  // A link made earlier (or on the web) says its card fee too, worked out as the server does.
  const payDue = payLink?.balanceDue ?? Math.max(0, invoiceTotal - paidTotal)
  const payFeePct = payLink?.feePct ?? (invoice?.cardFeeEnabled ? invoice.cardFeePct ?? 0 : 0)
  const payCharged = payLink?.totalCharged ?? payDue + Math.round(payDue * payFeePct) / 100
  // What the link made says it will charge later: from the link itself, or the one already waiting.
  const linkText = payLink ? (payLink.recurring ? payLink.recurringText : '') : cardSub.data?.current?.status === 'link' ? cardSub.data.text : ''
  const payMessage = (url: string) => `Hello ${name},\n\nThank you for signing ${contract?.contractNo || 'your contract'}. Your first payment is ${AED(payDue)}${payFeePct > 0 ? ` (+ ${payFeePct}% card fee, ${AED(payCharged)} total)` : ''}.${linkText ? `\n\nAfter that, the same card is charged automatically: ${linkText}.` : ''}\n\nPay online: ${url}\n\nThank you — PurpleBox`

  async function copy(text: string, what: string) {
    const how = await copyText(text)
    if (how === 'copied') setNote({ ok: true, text: `${what} copied.` })
  }

  // A rep sees only their own bookings, here as in the list.
  const owner = idOf(resume?.assignedTo)
  if (resume && !isAdmin && !readOnly && owner && user?.id && owner !== user.id) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.surfaceAlt, paddingTop: insets.top + 6 }}>
        <Header title="Book Unit" subtitle={resume.quoteNo} onBack={() => router.back()} />
        <View style={{ padding: 24 }}><Banner kind="warn" text="This booking belongs to another rep." /></View>
      </View>
    )
  }

  const busy = save.isPending || sendQuote.isPending || sendEmail.isPending

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: COLORS.surfaceAlt }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingTop: insets.top + 6, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
        <Header
          title={quoteNo ? `Book Unit · ${quoteNo}` : 'Book Unit'}
          subtitle={name ? `For ${name} — complete every step in one place` : 'New booking — complete every step in one place'}
          onBack={() => router.back()}
        />
        <Stepper step={step} done={stepsDone} summary={stepSummary} onPress={goTo} />
      </View>

      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 14 }}>
        {restoredAt > 0 && (
          <Banner kind="warn" text={`Unsaved changes from ${new Date(restoredAt).toLocaleString()} restored.`}
            action={{ label: 'Discard', color: COLORS.ink3, onPress: () => confirmAction('Discard the unsaved changes?', 'The booking goes back to what is saved.', 'Discard', () => {
              setForm(serverForm); setRestoredAt(0); localDb.removeItem(draftKey).catch(() => {})
            }, { destructive: true }) }} />
        )}
        {readOnly && <Banner kind="warn" text="Accounts can view bookings here; changes are made by sales." />}

        {step === 0 && (
          <CustomerStep customer={customer} onPick={(c) => patch({ customer: c })} lead={lead} locked={!!contractId} readOnly={readOnly} />
        )}

        {step === 1 && (
          <UnitsStep
            from={from} to={to} customEnd={form.customEnd} setPeriod={setPeriod}
            units={units} setUnits={(fn) => setForm((f) => ({ ...f, units: fn(f.units), agreementRows: [] }))}
            customerId={customer?._id} defaultSize={Number(lead?.storageSizeValue) || 0} unitParam={unitParam} readOnly={quoteLocked}
          />
        )}

        {step === 2 && (
          <>
            <Card title="Units" subtitle={`${fmtDate(from)} → ${fmtDate(to)} · ${stayWeeks} weeks`}
              right={quoteId ? <Chip small label={statusLabel(quoteStatus)} tone={STATUS_TONE[quoteStatus]} /> : undefined}>
              {units.map((u) => (
                <View key={u.unitId} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.ink }}>{u.unitNumber} · {u.sizeSqf} sq ft</Text>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.ink }}>{AED(unitAmount(u))}</Text>
                  </View>
                  <Text style={{ ...mutedText, fontSize: 11.5, marginTop: 2 }}>{rateNote(u)}</Text>
                </View>
              ))}
              {!quoteLocked && <View style={{ marginTop: 10 }}><LinkText label="Edit units" onPress={() => setStep(1)} /></View>}
            </Card>

            <Card title="Add-ons" subtitle="Optional">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {DEFAULT_ADDONS.map((p) => {
                  const on = addOns.some((a) => a.name === p.name)
                  return (
                    <Chip key={p.name} label={`${on ? '✓ ' : '+ '}${p.name} (${p.rate})`} active={on}
                      onPress={quoteLocked ? undefined : () => patch({ addOns: on ? addOns.filter((a) => a.name !== p.name) : [...addOns, { ...p, quantity: 1 }] })} />
                  )
                })}
                {!quoteLocked && <Chip label="+ Custom add-on" onPress={() => patch({ addOns: [...addOns, { name: '', description: '', quantity: 1, rate: 0 }] })} />}
              </View>
              {addOns.map((a, i) => {
                const set = (p: Partial<AddOnRow>) => patch({ addOns: addOns.map((r, j) => (j === i ? { ...r, ...p } : r)) })
                return (
                  <View key={i} style={{ marginTop: 10, flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    <Input value={a.name} editable={!quoteLocked} onChangeText={(t) => set({ name: t })} placeholder="Name" style={{ flex: 2 }} />
                    <NumInput value={a.quantity} label="Quantity" onChange={(n) => set({ quantity: n ?? 0 })} style={{ width: 52 }} />
                    <NumInput value={a.rate} label="Rate" onChange={(n) => set({ rate: n ?? 0 })} style={{ width: 76 }} />
                    {!quoteLocked && (
                      <Pressable onPress={() => patch({ addOns: addOns.filter((_, j) => j !== i) })} hitSlop={8} accessibilityLabel={`Remove ${a.name || 'add-on'}`}>
                        <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                      </Pressable>
                    )}
                  </View>
                )
              })}
            </Card>

            <Card title="Payment plan" subtitle={form.paymentPlan.length ? 'Instalments — amounts and due dates' : 'Made from the quotation — change a date or amount if you agreed something else. The contract uses this plan.'}>
              {form.paymentPlan.length ? (
                <View style={{ gap: 10 }}>
                  <InstalmentRows rows={form.paymentPlan} onChange={(r) => patch({ paymentPlan: r })} firstDate={units[0]?.startDate || dubaiToday()} disabled={quoteLocked} />
                  {!quoteLocked && <LinkText label="Back to the plan from the quotation" color={COLORS.ink3} onPress={() => patch({ paymentPlan: [] })} />}
                </View>
              ) : (
                <View style={{ gap: 14 }}>
                  <UpfrontPicker value={form.upfrontWeeks} max={maxUpfront} onChange={changeUpfront} disabled={readOnly || paid || setUpfront.isPending} busy={setUpfront.isPending} />
                  <AgreementPlan preview={preview.data} loading={preview.isFetching} rows={form.agreementRows} onChange={(r) => patch({ agreementRows: r })} disabled={quoteLocked} />
                  {!!preview.data?.note && <Text style={{ ...mutedText, fontSize: 12 }}>{preview.data.note}</Text>}
                  {!quoteLocked && (
                    <LinkText label="+ Pay in instalments — amounts and due dates" onPress={() => patch({ paymentPlan: [{ amount: '', dueDate: units[0]?.startDate || dubaiToday(), notes: '' }] })} />
                  )}
                </View>
              )}
            </Card>

            <Card title="Notes & terms">
              <Input value={form.notes} editable={!quoteLocked} onChangeText={(t) => patch({ notes: t })} placeholder="Notes…" multiline />
              <TermsBox terms={form.terms} onChange={(t) => patch({ terms: t })} disabled={quoteLocked} />
            </Card>

            <Card title="Price breakdown" tone="accent">
              <Line label={`Units (${units.length})`} value={AED(totals.unitsTotal)} />
              {addOns.length > 0 && <Line label={`Add-ons (${addOns.length})`} value={AED(totals.addOnsTotal)} />}
              <ToggleLine on={form.holdAdvance} label="Refundable Deposit" value={AED(totals.advance)} offText="Refundable deposit removed" disabled={quoteLocked}
                onToggle={(v) => toggle({ holdAdvance: v, agreementRows: [] })} />
              {form.deposit > 0 && (
                <ToggleLine on label="Security deposit" value={AED(form.deposit)} offText="" disabled={quoteLocked} onToggle={() => toggle({ deposit: 0, agreementRows: [] })} />
              )}
              {form.adjustment !== 0 && <Line label="Adjustment" value={AED(form.adjustment)} />}
              <ToggleLine on={form.vatEnabled} label="VAT 5%" value={AED(totals.vat)} offText="VAT removed" disabled={quoteLocked}
                onToggle={(v) => toggle({ vatEnabled: v, agreementRows: [] })} />
              <ToggleLine on={form.cardFeeEnabled} label={`Card fee if paid by card (${form.cardFeePct}%)`} value={`+${AED(totals.cardFee)}`}
                offText="Card fee 3% (off)" addText="+ Turn on" disabled={quoteLocked} onToggle={(v) => toggle({ cardFeeEnabled: v })} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.purple100 }}>
                <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 16, color: COLORS.ink }}>Total</Text>
                <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 16, color: COLORS.ink }}>{AED(serverTotal ?? totals.total)}</Text>
              </View>
              <TotalCheck local={totals.total} server={serverTotal} loading={preview.isFetching} />
              {form.cardFeeEnabled && <Text style={{ ...mutedText, fontSize: 11.5, marginTop: 4 }}>The card fee is not part of the total; it applies only if they pay by card.</Text>}
            </Card>

            {!readOnly && (
              <View style={{ gap: 8 }}>
                {!quoteLocked && (
                  <PrimaryButton full color={COLORS.whatsapp} icon="logo-whatsapp" label="Send on WhatsApp & continue" busy={sendQuote.isPending} disabled={busy || !!unitsProblem() || !customer}
                    onPress={() => confirmAction('Send the quotation on WhatsApp?', `Saves the quotation, marks it sent and sends its link to ${name} (${phone || 'no phone'}).`, 'Send', () => sendQuote.mutate())} />
                )}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {!quoteLocked && (
                    <SecondaryButton grow label={save.isPending ? 'Saving…' : 'Save only'} icon="save-outline" disabled={busy || !!unitsProblem() || !customer}
                      onPress={() => save.mutate(form, { onSuccess: ({ q }) => setNote({ ok: true, text: `${q.quoteNo} saved — ${AED(q.total)}.` }) })} />
                  )}
                  <SecondaryButton grow label="Continue" icon="chevron-forward" disabled={busy || (!quoteId && quoteLocked)}
                    onPress={() => (dirty || !quoteId ? save.mutate(form, { onSuccess: ({ q }) => setStep(3, { quote: q._id }) }) : setStep(3))} />
                </View>
              </View>
            )}

            {!!quoteId && (
              <Card title="Share quotation" subtitle="Nothing goes to the customer until you confirm">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {!readOnly && (
                    <SecondaryButton grow icon="logo-whatsapp" color={COLORS.success} label="WhatsApp" disabled={busy}
                      onPress={() => confirmAction('Send the quotation on WhatsApp?', `${name} gets the link to ${quoteNo} on WhatsApp.`, 'Send', () => sendQuote.mutate())} />
                  )}
                  {!readOnly && (
                    <SecondaryButton grow icon="mail-outline" label="Email" busy={sendEmail.isPending} disabled={busy}
                      onPress={() => (customer?.email
                        ? confirmAction('Email the quotation?', `${quoteNo} goes to ${customer.email} as a PDF.`, 'Send email', () => sendEmail.mutate())
                        : setNote({ ok: false, text: `${name} has no email address. Add it on the Contract step or the customer record.` }))} />
                  )}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                  <SecondaryButton grow icon="eye-outline" label="Preview" busy={pdfBusy} onPress={() => openPdf(false)} />
                  {!readOnly && (
                    <SecondaryButton grow icon="download-outline" label="PDF" disabled={pdfBusy}
                      onPress={() => confirmAction('Download the PDF to send yourself?', 'A downloaded quotation is marked as sent.', 'Download', () => openPdf(true))} />
                  )}
                </View>
              </Card>
            )}
          </>
        )}

        {step === 3 && (
          !quoteId ? (
            <Banner kind="warn" text="Save the quotation first — the contract is made from it." action={{ label: 'Quotation', onPress: () => goTo(2) }} />
          ) : !contractId ? (
            <>
              <Card title="Contract" subtitle="Made from the quotation — its terms carry over">
                <Line label="Customer" value={name} />
                <Line label="Period" value={`${fmtDate(from)} → ${fmtDate(to)}`} />
                <Line label="Units" value={units.map((u) => u.unitNumber).join(', ')} />
                <Line label={`Total (${stayWeeks} weeks)`} value={AED(serverTotal ?? totals.total)} bold />
              </Card>

              {quoteStatus !== 'accepted' && (
                <Card title="Waiting for the customer" subtitle={`${quoteNo} is ${quoteStatus}. The contract is made once they accept it.`} tone="muted">
                  {!readOnly && (
                    <PrimaryButton label="Mark as accepted" icon="checkmark-done" busy={setStatus.isPending}
                      onPress={() => confirmAction('Mark the quotation accepted?', `Only when ${name} has said yes to ${quoteNo}.`, 'Mark accepted', () => setStatus.mutate('accepted'))} />
                  )}
                </Card>
              )}

              {!!customer && (
                <IdDocsCard customerId={customer._id} name={name} phone={phone} docs={docs.data ?? []} loading={docs.isLoading}
                  onChanged={() => docs.refetch()} awaiting={awaitingId} setAwaiting={setAwaitingId} onNote={setNote} readOnly={readOnly} />
              )}

              {!!customer && !customer.email && !readOnly && (
                <Card title="Email address" subtitle="Every tenant needs one before the contract">
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Input value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address" autoCapitalize="none" style={{ flex: 1 }} />
                    <PrimaryButton label="Save" busy={saveEmail.isPending} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={() => saveEmail.mutate()} />
                  </View>
                </Card>
              )}

              <Card title={`Authorized persons (${persons.length})`}>
                <PersonsEditor persons={persons} setPersons={setPersons} accessType={accessType} setAccessType={setAccessType} disabled={readOnly} />
              </Card>

              {!readOnly && (
                <PrimaryButton full icon="briefcase-outline" busy={createContract.isPending}
                  label={quoteStatus !== 'accepted' ? 'Accept the quotation first' : hasId ? 'Create contract' : 'Add the ID first'}
                  disabled={quoteStatus !== 'accepted' || !hasId}
                  onPress={() => confirmAction('Create the contract?', `A draft contract and its first invoice are made from ${quoteNo} for ${name}. Nothing is sent to them.`, 'Create contract', () => createContract.mutate())} />
              )}
            </>
          ) : !contract ? (
            flow.isError ? <Banner kind="error" text={apiError(flow.error)} action={{ label: 'Retry', onPress: () => flow.refetch() }} />
              : <ActivityIndicator color={COLORS.purple600} style={{ marginTop: 24 }} />
          ) : (
            <>
              <Banner kind="ok" text={`Contract ${contract.contractNo} created`} />
              <Card title={contract.contractNo} subtitle={`${AED(serverTotal ?? totals.total)} / ${stayWeeks} weeks`}
                right={<Chip small label={statusLabel(contract.status)} tone={STATUS_TONE[contract.status] ?? STATUS_TONE.draft} />}>
                <Line label="Term" value={`${fmtDate(dubaiDay(contract.startDate))} → ${fmtDate(dubaiDay(contract.endDate))}`} />
                <Line label="Payment method" value={contract.paymentMethod ? statusLabel(contract.paymentMethod) : 'Not set'} />
                {persons.some((p) => p.name) && <Line label="Authorized persons" value={persons.map((p) => p.name).filter(Boolean).join(', ')} />}
                <View style={{ marginTop: 8 }}>
                  <LinkText label="Open contract →" onPress={() => router.push(`/tenants/${contract._id}`)} />
                </View>
                {contract.status === 'cancelled' && (
                  <Text style={{ marginTop: 8, fontFamily: FONTS.body, fontSize: 12.5, color: COLORS.danger }}>
                    This contract was cancelled. Edit the quotation and create a new contract if needed.
                  </Text>
                )}
              </Card>

              <Card title="Actions">
                {/* Stacked: side by side, "Sign (in person)" is cut short on a small phone. */}
                <View style={{ gap: 8 }}>
                  <SecondaryButton icon="document-text-outline" label="Agreement"
                    onPress={() => openApiFile(`/contracts/${contract._id}/pdf`, { label: contract.contractNo }).catch((e) => setNote({ ok: false, text: e instanceof Error ? e.message : apiError(e) }))} />
                  {!readOnly && !signed && contract.status !== 'cancelled' && (
                    <SecondaryButton icon="create-outline" label="Sign (in person)" onPress={() => setSignOpen(true)} />
                  )}
                </View>
                {!readOnly && !signed && contract.status !== 'cancelled' && (
                  <View style={{ marginTop: 8 }}>
                    <PrimaryButton full icon="link-outline" busy={makeSigningLink.isPending}
                      label={contract.status === 'pending_signature' ? 'Re-send for signing' : 'Send for signing'}
                      onPress={() => makeSigningLink.mutate()} />
                  </View>
                )}
                {!!signingUrl && (
                  <View style={{ marginTop: 12, gap: 8, padding: 12, borderRadius: 12, backgroundColor: COLORS.surfaceAlt }}>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.ink }}>Signing link · valid 7 days</Text>
                    <Text selectable style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink }}>{signingUrl}</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <SecondaryButton grow icon="copy-outline" label="Copy" onPress={() => copy(signingUrl, 'Signing link')} />
                      <SecondaryButton grow icon="logo-whatsapp" color={COLORS.success} label="WhatsApp"
                        onPress={() => confirmAction('Send the signing link?', `${name} gets the link to sign ${contract.contractNo} on WhatsApp.`, 'Send',
                          () => sendOnWhatsApp(`Hello ${name},\n\nPlease review and sign your storage contract ${contract.contractNo}:\n${signingUrl}\n\nThank you — PurpleBox`, 'Signing link'))} />
                    </View>
                  </View>
                )}
                {!readOnly && ['draft', 'pending_signature', 'active'].includes(contract.status) && (
                  <Pressable onPress={() => setCancelOpen(true)} style={{ alignSelf: 'center', padding: 10, marginTop: 4 }}>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.danger }}>Cancel contract</Text>
                  </Pressable>
                )}
              </Card>

              <Card title="Authorized persons & access">
                <PersonsEditor persons={persons} setPersons={setPersons} accessType={accessType} setAccessType={setAccessType} disabled={readOnly || contract.status === 'cancelled'} />
                {!readOnly && contract.status !== 'cancelled' && (
                  <View style={{ marginTop: 12 }}>
                    <PrimaryButton label="Save Contract Options" busy={saveOptions.isPending} onPress={() => saveOptions.mutate()} />
                  </View>
                )}
              </Card>
            </>
          )
        )}

        {step === 4 && (
          !contractId ? (
            <Banner kind="warn" text="The payment link is made from the contract's first invoice — create the contract first." action={{ label: 'Open Contract →', onPress: () => goTo(3) }} />
          ) : flow.isLoading ? (
            <ActivityIndicator color={COLORS.purple600} style={{ marginTop: 24 }} />
          ) : !invoice ? (
            <Banner kind="warn" text={`No invoice on ${contract?.contractNo ?? 'the contract'} yet, so there is nothing to collect here.`} />
          ) : paid ? (
            <Card tone="success">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name="checkmark-circle" size={24} color={COLORS.success} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 15, color: COLORS.success }}>Paid — {AED(Number(invoice.paymentMade) || paidTotal)} on {invoice.invoiceNo}</Text>
                  <Text style={mutedText}>The booking is complete.</Text>
                </View>
              </View>
            </Card>
          ) : (
            <>
              {!signed && (
                <Banner kind="warn" text={`${contract?.contractNo} is not signed yet. The usual order is signing first, then the payment link — you can still make it now if they want to pay first.`} />
              )}
              {!!resume?.stripePaidAt && (
                <Banner kind="warn" text={`${quoteNo || 'The quotation'} was already paid by card with its own payment link. Check with accounts before asking for this payment.`} />
              )}
              <Card title="First payment" subtitle="A Zoho invoice and a card link for it. Paid by card, it is marked paid here and in Zoho." tone="accent">
                {!!quoteId && (
                  <UpfrontPicker value={form.upfrontWeeks} max={maxUpfront} onChange={changeUpfront} disabled={readOnly || setUpfront.isPending} busy={setUpfront.isPending} />
                )}
                <View style={{ marginTop: 14, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.lineSoft, backgroundColor: '#fff' }}>
                  <Text style={{ ...mutedText, fontSize: 11.5, fontFamily: FONTS.bodyBold, marginBottom: 4 }}>{invoice.invoiceNo}</Text>
                  {(invoice.items ?? []).map((it, k) => <Line key={k} label={it.itemDetails} value={AED(Number(it.amount) || 0)} />)}
                  <View style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.lineSoft }}>
                    <Line bold label="To pay now" value={AED(Math.max(0, invoiceTotal - paidTotal))} />
                  </View>
                </View>
                {!!(invoice.zohoBooksSyncId || payLink?.zohoInvoiceNumber) && (
                  <Text style={{ marginTop: 8, fontFamily: FONTS.body, fontSize: 12, color: COLORS.success }}>
                    In Zoho Books{payLink?.zohoInvoiceNumber ? ` as ${payLink.zohoInvoiceNumber}` : ''} — paid by card, it is marked paid there and here.
                  </Text>
                )}
                {!!invoice.zohoBooksSyncError && <View style={{ marginTop: 8 }}><Banner kind="warn" text={invoice.zohoBooksSyncError} /></View>}

                {!payUrl && cardSub.isLoading && <ActivityIndicator color={COLORS.purple600} style={{ marginTop: 12 }} />}
                {!payUrl && cardSub.isError && <View style={{ marginTop: 10 }}><Banner kind="warn" text={`Could not check for automatic payments, so this will be a one-time link: ${apiError(cardSub.error)}`} /></View>}
                {!payUrl && !readOnly && !!cardSub.data && (
                  <LinkTypePicker sub={cardSub.data} oneTime={oneTime} onChange={setOneTime} disabled={makePayLink.isPending} />
                )}
                {payUrl ? (
                  <View style={{ marginTop: 12, gap: 8 }}>
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12.5, color: COLORS.ink }}>{linkText ? 'Subscription link' : 'One-time link'} — waiting for the payment</Text>
                    {!!linkText && <Text style={{ ...mutedText, fontSize: 12 }}>After the first payment: {linkText}.</Text>}
                    <Text selectable style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink, padding: 10, borderRadius: 10, backgroundColor: COLORS.surfaceAlt }}>{payUrl}</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <SecondaryButton grow icon="copy-outline" label="Copy" onPress={() => copy(payUrl, 'Payment link')} />
                      <SecondaryButton grow icon="share-outline" label="Share" onPress={() => shareText(payMessage(payUrl))} />
                    </View>
                    {!readOnly && (
                      <PrimaryButton full color={COLORS.whatsapp} icon="logo-whatsapp" label="Send on WhatsApp"
                        onPress={() => confirmAction('Send the payment link?', `${name} gets the card link for ${AED(payDue)} on WhatsApp.`, 'Send',
                          () => sendOnWhatsApp(payMessage(payUrl), 'Payment link'))} />
                    )}
                    <Text style={{ ...mutedText, fontSize: 11.5 }}>Works for 24 hours after it is made.</Text>
                    <LinkText label={flow.isFetching ? 'Checking…' : 'Check for the payment'} onPress={() => { flow.refetch(); cardSub.refetch() }} />
                    {!readOnly && !makePayLink.isPending && <LinkText label="Change the link type" color={COLORS.ink3} onPress={() => setPayLink(null)} />}
                    {!readOnly && (
                      <LinkText label={makePayLink.isPending ? 'Making a new link…' : 'Link expired? Make a new one'}
                        onPress={() => { if (!makePayLink.isPending) confirmAction('Make a new payment link?', `Use this when the old link has expired. Check first that ${name} has not already paid.`, 'Make a new one', () => makePayLink.mutate()) }} />
                    )}
                  </View>
                ) : !readOnly && (
                  <View style={{ marginTop: 12 }}>
                    <PrimaryButton full icon="card-outline" label={recurring ? 'Make the subscription link' : 'Make the one-time link'} busy={makePayLink.isPending} disabled={cardSub.isLoading}
                      onPress={() => confirmAction('Make the invoice and payment link?', `${invoice.invoiceNo} goes into Zoho Books (marked sent) and a card link is made for it.${recurring ? ` After paying it, the same card is charged automatically: ${cardSub.data?.text}.` : ' It charges once.'} Nothing is sent to ${name} until you send the link.`, 'Make it', () => makePayLink.mutate())} />
                  </View>
                )}
              </Card>
            </>
          )
        )}

        {step === 4 && !!cardSub.data?.current && cardSub.data.current.status !== 'link' && (
          <AutoPaymentsCard sub={cardSub.data.current} onStop={readOnly ? undefined : () => setStopOpen(true)} />
        )}

        {step === 4 && !!contract && (
          <HandOverCard contractId={contract._id} contractNo={contract.contractNo} customerName={name} onNote={setNote} readOnly={readOnly} />
        )}

        {note && (
          <Banner kind={note.ok ? 'ok' : 'warn'} text={note.text}
            action={note.waUrl ? { label: 'Open WhatsApp', color: COLORS.whatsapp, onPress: () => { Linking.openURL(note.waUrl!); setNote(null) } } : undefined} />
        )}
      </ScrollView>

      {/* What moves the booking on, always in reach. */}
      <View style={{ backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: COLORS.line, paddingBottom: insets.bottom + 10 }}>
        <Pressable onPress={() => setSummaryOpen(true)} accessibilityRole="button" accessibilityLabel="Open the quote summary"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.lineSoft }}>
          <Ionicons name="receipt-outline" size={15} color={COLORS.ink3} />
          <Text style={{ flex: 1, fontFamily: FONTS.bodyBold, fontSize: 13, color: COLORS.ink }}>Quote summary · {AED(serverTotal ?? totals.total)}</Text>
          {dirty && <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 11, color: COLORS.warnInk }}>Unsaved</Text>}
          <Ionicons name="chevron-up" size={16} color={COLORS.ink3} />
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 10 }}>
          <View style={{ width: 84 }}>
            {step > 0 && (
              <Pressable onPress={() => setStep(step - 1)} hitSlop={8} style={{ height: 46, justifyContent: 'center' }}>
                <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: COLORS.ink3 }}>‹ Back</Text>
              </Pressable>
            )}
          </View>
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: FONTS.bodyBold, fontSize: 12, color: COLORS.ink4 }}>Step {step + 1} of {STEPS.length}</Text>
          <View style={{ minWidth: 84, alignItems: 'flex-end' }}>
            {step === 0 && <PrimaryButton label="Next" icon="chevron-forward" disabled={!customer} onPress={() => goTo(1)} />}
            {step === 1 && <PrimaryButton label="Next" icon="chevron-forward" disabled={!!unitsProblem()} onPress={() => goTo(2)} />}
            {step === 2 && (
              <PrimaryButton label="Next" icon="chevron-forward" busy={save.isPending} disabled={busy || (!quoteId && readOnly)}
                onPress={() => (!readOnly && (dirty || !quoteId) ? save.mutate(form, { onSuccess: ({ q }) => setStep(3, { quote: q._id }) }) : setStep(3))} />
            )}
            {step === 3 && <PrimaryButton label="Next" icon="chevron-forward" onPress={() => setStep(4)} />}
            {step === 4 && <PrimaryButton label="Done" icon="checkmark" onPress={() => router.back()} />}
          </View>
        </View>
      </View>

      <QuoteSummarySheet
        visible={summaryOpen} onClose={() => setSummaryOpen(false)}
        customerName={name} phone={phone} units={units} from={from} to={to} weeks={stayWeeks}
        total={totals.total} serverTotal={serverTotal} firstDue={firstDue} laterPayments={laterPayments}
        dealStage={dealStage} nextText={nextText} nextStep={nextStep} step={step}
        onGo={(s) => { setSummaryOpen(false); goTo(s) }}
      />
      {!!contract && (
        <>
          <TextSheet visible={signOpen} title="Sign in person" initial={name} confirmLabel="Sign contract" busy={signInPerson.isPending}
            message={`${name || 'The customer'} types their full name to sign ${contract.contractNo} here, on this phone.`}
            placeholder="Full name" onClose={() => setSignOpen(false)} onConfirm={(t) => signInPerson.mutate(t)} />
          <TextSheet visible={stopOpen} title="Stop automatic payments?" confirmLabel="Stop payments" destructive busy={stopSub.isPending}
            message={`${name || 'The customer'}'s card will not be charged again for ${contract.contractNo}. Payments already taken stay. This cannot be switched back on here.`}
            placeholder="Reason" onClose={() => setStopOpen(false)} onConfirm={(t) => stopSub.mutate(t)} />
          <TextSheet visible={cancelOpen} title={`Cancel ${contract.contractNo}?`} confirmLabel="Cancel contract" destructive busy={cancelContract.isPending}
            message="The units are released. Say why — it is kept on the contract." placeholder="Reason"
            onClose={() => setCancelOpen(false)} onConfirm={(t) => cancelContract.mutate(t)} />
        </>
      )}
    </KeyboardAvoidingView>
  )
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/** The phone's sum against the server's, so a difference is never silent. */
function TotalCheck({ local, server, loading }: { local: number; server?: number; loading: boolean }) {
  if (server === undefined) return loading ? <Text style={{ ...mutedText, fontSize: 11.5, marginTop: 4 }}>Checking with the server…</Text> : null
  if (Math.abs(r2(server) - r2(local)) < 0.01) {
    return <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.success, marginTop: 4 }}>✓ Same total as the server</Text>
  }
  return (
    <Text style={{ fontFamily: FONTS.body, fontSize: 11.5, color: COLORS.warnInk, marginTop: 4 }}>
      The server’s total is shown — the phone worked out {AED(local)}. The saved quote uses the server’s.
    </Text>
  )
}

/** The quotation's terms: the standard ones unless changed, one clause per line. */
function TermsBox({ terms, onChange, disabled }: { terms: string; onChange: (t: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const clauses = terms.split('\n').filter((l) => l.trim()).length
  return (
    <View style={{ marginTop: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line }}>
      <Pressable onPress={() => setOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 }}>
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 13.5, color: COLORS.ink }}>Terms & Conditions</Text>
        <Text style={mutedText}>{open ? 'Hide' : terms ? `${clauses} clause${clauses === 1 ? '' : 's'}` : 'Standard terms'}</Text>
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 6 }}>
          <Input value={terms} editable={!disabled} onChangeText={onChange} multiline placeholder="One clause per line…" style={{ minHeight: 160, fontSize: 12.5 }} />
          <Text style={{ ...mutedText, fontSize: 11.5 }}>
            One clause per line — each becomes a bullet on the quotation.{!terms ? ' The standard terms are added when the quote is saved.' : ''}
          </Text>
        </View>
      )}
    </View>
  )
}

function Header({ title, subtitle, onBack }: { title: string; subtitle: string; onBack: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
      <Pressable onPress={onBack} hitSlop={12} style={{ padding: 4 }} accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={24} color={COLORS.ink} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontFamily: FONTS.display, fontSize: 20, color: COLORS.ink }}>{title}</Text>
        {!!subtitle && <Text numberOfLines={1} style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.ink3 }}>{subtitle}</Text>}
      </View>
    </View>
  )
}

/** The five steps across the top, each with where it stands; scrolls on a small phone. */
function Stepper({ step, done, summary, onPress }: { step: number; done: boolean[]; summary: string[]; onPress: (i: number) => void }) {
  const ref = useRef<ScrollView>(null)
  useEffect(() => { ref.current?.scrollTo({ x: Math.max(0, step * 128 - 64), animated: true }) }, [step])
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12, gap: 6 }}>
      {STEPS.map((label, i) => {
        const active = i === step
        const ok = done[i] && !active
        return (
          <Pressable key={label} onPress={() => onPress(i)} accessibilityRole="tab" accessibilityState={{ selected: active }}
            style={{
              width: 122, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 12,
              backgroundColor: active ? COLORS.purple50 : 'transparent', borderWidth: 1, borderColor: active ? COLORS.purple200 : 'transparent',
            }}>
            <View style={{
              width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
              backgroundColor: ok ? COLORS.success : active ? COLORS.purple600 : COLORS.control,
            }}>
              {ok ? <Ionicons name="checkmark" size={14} color="#fff" />
                : <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: active ? '#fff' : COLORS.ink3 }}>{i + 1}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: active ? COLORS.ink : ok ? COLORS.success : COLORS.ink3 }}>{label}</Text>
              <Text numberOfLines={1} style={{ fontFamily: FONTS.body, fontSize: 10.5, color: COLORS.ink4 }}>{summary[i]}</Text>
            </View>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
