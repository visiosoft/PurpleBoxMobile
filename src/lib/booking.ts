import { api, API_BASE_URL } from './api'

/**
 * Book Unit on the phone: the web's Bookings hub (client/src/pages/Quotations.tsx)
 * and its five-step wizard (client/src/pages/NewQuote.tsx) — Customer → Units →
 * Quotation → Contract → Payment — against the same endpoints, so a booking
 * started on one side can be finished on the other.
 *
 * The maths below is the web's, line for line (client/src/lib/discountSteps.ts,
 * client/src/lib/quoteVat.ts, NewQuote.tsx), which in turn mirrors the
 * server's services/quotePricing.js + discountSteps.js + quoteVat.js. It only
 * exists so the figures move while the rep types; the server recomputes and
 * stores the real total on every save, and POST /quotes/plan-preview returns
 * that server figure for the form as it stands (see `planPreview`), which the
 * wizard shows next to its own. Change one, change all.
 */

export const STEPS = ['Customer', 'Units', 'Quotation', 'Contract', 'Payment'] as const
/** The hub's progress dots: the flow steps the server records on the quote. */
export const FLOW_STEP_LABELS = ['Customer', 'Units', 'Quote', 'Contract', 'Invoice'] as const
export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'rejected', 'expired'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]

// ── Types ────────────────────────────────────────────────────────────────────

/** A discount step: `weeks` 0 = to the end of the stay; `atEnd` counts back from the end. */
export type Step = { weeks: number; pct: number; atEnd?: boolean }

export type BookingCustomer = {
  _id: string
  fullName: string
  phone?: string
  phones?: string[]
  email?: string
  /** Filled in by GET /quotes (services/customerProfileStatus.js). */
  profile?: { pct: number; missing: string[] }
}

export type AvailableUnit = {
  _id: string
  unitNumber: string
  floor: string
  sizeSqf: number
  price: number
  status: string
  discountPct: number
  bookedInPeriod?: boolean
  bookings?: { ref: string; customer: string; startDate?: string; endDate?: string; kind?: string }[]
}

export type UnitRow = {
  unitId: string
  unitNumber: string
  sizeSqf: number
  floor: string
  startDate: string
  endDate: string
  /** Per 4 weeks. */
  rate: number
  /** First four weeks. */
  discountPct: number
  /** Every week after (after week 8 when a mid step is set). */
  restDiscountPct: number
  /** Weeks 5–8; null = they take the rest-of-term discount. */
  midDiscountPct: number | null
  /** Steps of any length; when set they decide the price. */
  discountPlan: Step[]
}

export type AddOnRow = { name: string; description: string; quantity: number; rate: number }
export type PlanRow = { dueDate: string; amount: number | ''; notes: string }

type QuoteUnit = {
  unit: string | { _id: string } | null
  unitNumber: string
  sizeSqf: number
  floor: string
  startDate?: string
  endDate?: string
  rate: number
  discountPct: number
  restDiscountPct?: number
  midDiscountPct?: number | null
  discountPlan?: Step[]
  amount?: number
}

export type Quote = {
  _id: string
  quoteNo: string
  status: QuoteStatus
  total: number
  quoteDate?: string
  createdAt?: string
  subject?: string
  customer?: BookingCustomer | null
  lead?: { _id: string; fullName?: string; phone?: string } | string | null
  assignedTo?: { _id: string; name?: string; email?: string } | string | null
  units: QuoteUnit[]
  addOns?: { name: string; description?: string; quantity: number; rate: number; amount?: number }[]
  deposit?: number
  holdAdvance?: boolean
  vatEnabled?: boolean
  cardFeeEnabled?: boolean
  cardFeePct?: number
  adjustment?: number
  notes?: string
  termsAndConditions?: string
  paymentPlan?: { amount: number; dueDate: string; notes?: string }[]
  paymentSchedule?: { amount: number; dueDate: string; notes?: string }[]
  upfrontWeeks?: number
  contract?: { _id: string; contractNo: string; status: string; approvalStatus?: string } | string | null
  flowStep?: number
  flowStepsDone?: boolean[]
  /** Set when the quotation itself was paid by card (its own payment link). */
  stripePaidAt?: string | null
}

export type DeletedQuote = {
  id: string; quoteNo: string; total: number; status: string; units: string[]
  customer: string; phone: string; customerDeleted: boolean; deletedAt: string; deletedBy: string; createdAt: string
}

export type CustomerDoc = { _id: string; name: string; type: string; url: string }
export type AccessPerson = { name: string; phone?: string; relation?: string; idType?: string; idNumber?: string }

export type InvoiceLine = { itemDetails: string; quantity?: number; rate?: number; discountPct?: number; amount: number }
export type FlowInvoice = {
  _id: string
  invoiceNo: string
  status: string
  total: number
  paymentMade?: number
  items?: InvoiceLine[]
  stripePaymentLinkUrl?: string | null
  cardFeeEnabled?: boolean
  cardFeePct?: number
  zohoBooksSyncId?: string | null
  zohoBooksSyncError?: string | null
}
export type FlowContract = {
  _id: string
  contractNo: string
  status: string
  approvalStatus?: string
  startDate: string
  endDate: string
  rate?: number
  paymentMethod?: string
  accessType?: string
  authorizedPersons?: AccessPerson[]
}
export type ContractTask = { _id: string; title: string; status: string; createdAt: string; assignedTo?: { name?: string; email?: string } | null }
export type PlanPreview = {
  rows: { dueDate: string; amount: number; notes: string }[]
  total: number
  covered: { from: number; to: number; dueDate: string } | null
  note: string
  /** The server's own total for the quote body (services/quotePricing.js normalizeBody). */
  quoteTotal?: number
}
/** Automatic card payments for the rest of a contract's schedule (server services/cardSubscription.js). */
export type CardSubscription = {
  /** Whether a subscription link can be made, and if not, why. */
  available: boolean; reason: string
  rows: { dueDate: string; amount: number; charged: number }[]
  /** "AED 972.55 every 4 weeks from … (5 payments, the last on …)" */
  text: string
  current: null | {
    status: 'link' | 'starting' | 'active' | 'failed' | 'stopped' | 'finished'
    error: string; stoppedWhy: string
    /** The contract's payments were changed after the customer agreed to these. */
    changed: boolean
    rows: { dueDate: string; amount: number; charged: number; paidAt: string | null; error: string }[]
  }
}
export type PayLink = { payUrl: string; balanceDue: number; feePct: number; feeAmount?: number; totalCharged: number; zohoInvoiceNumber?: string | null; recurring?: boolean; recurringText?: string }

/** ID_DOC_TYPES on the web — one of these must be on file before a contract. */
export const ID_DOC_TYPES = ['emirates_id', 'passport', 'id_proof']
export const DOC_TYPE_LABELS: Record<string, string> = {
  emirates_id: 'Emirates ID', passport: 'Passport', visa: 'Visa',
  trade_license: 'Trade License', id_proof: 'ID Proof', contract: 'Contract', other: 'Other',
}
export const WEEK_OPTIONS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 20, 24, 36, 52]
export const DEFAULT_ADDONS = [{ name: 'Lock', description: 'Padlock for storage unit', rate: 80 }]
/** The server's answer when a tenant's full name, email or phone is missing (services/tenantDetails.js). */
export const MISSING_DETAILS = /required for every tenant/

// ── API ─────────────────────────────────────────────────────────────────────

/** A contract as GET /contracts lists it, with just what "booked" needs. */
export type BookedContract = { _id: string; startDate: string; paymentGate?: { verified?: boolean } | null }

export const bookingApi = {
  /** Signed (active) contracts moving in this Dubai month, the same list the
   *  Tenants page reads. paymentGate.verified is the server's own check that
   *  the first payment is in Zoho Books (or was marked paid by hand). */
  contractsThisMonth: () => {
    const today = dubaiToday()
    const [y, m] = today.split('-').map(Number)
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const ym = today.slice(0, 7)
    return api.get<{ data: BookedContract[] }>('/contracts', { params: { status: 'active', from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}`, limit: 2000 } })
      .then((r) => r.data.data ?? [])
  },
  // The hub
  /** Every quote, newest first, with the customer's profile completeness. Unpaged on the server. */
  list: (params: { status?: string; search?: string } = {}) =>
    api.get<Quote[]>('/quotes', { params: { status: params.status || undefined, search: params.search || undefined } }).then((r) => r.data),
  deleted: () => api.get<{ quotes: DeletedQuote[] }>('/quotes/deleted').then((r) => r.data.quotes ?? []),
  restore: (id: string) => api.post<{ ok: boolean; quoteNo: string }>(`/quotes/${id}/restore`).then((r) => r.data),
  /** Soft delete: it moves to Deleted and its units are released. */
  remove: (id: string) => api.delete(`/quotes/${id}`),
  setStatus: (id: string, status: QuoteStatus) => api.patch<Quote>(`/quotes/${id}/status`, { status }).then((r) => r.data),

  // Customer
  findCustomer: (phone: string) =>
    api.get<{ data: BookingCustomer[] }>('/customers', { params: { search: phone, limit: 3 } }).then((r) => r.data.data?.[0] ?? null),
  searchCustomers: (search: string) =>
    api.get<{ data: BookingCustomer[] }>('/customers', { params: { search, limit: 20 } }).then((r) => r.data.data ?? []),
  /** Somebody being quoted is a prospect; the server promotes them when a contract exists. */
  createCustomer: (body: { fullName: string; phone: string; email?: string; tenantType?: 'individual' | 'company'; address?: string; notes?: string }) =>
    api.post<BookingCustomer>('/customers', { stage: 'prospect', tenantType: 'individual', ...body }).then((r) => r.data),
  updateCustomer: (id: string, body: Partial<Pick<BookingCustomer, 'email' | 'fullName' | 'phone'>>) =>
    api.put<BookingCustomer>(`/customers/${id}`, body).then((r) => r.data),
  /** The WhatsApp form that collects their ID and details. */
  requestDetails: (phone: string, name: string) => api.post<{ via?: string }>('/client-info/send', { phone, name }).then((r) => r.data),

  // Quote
  quotesForLead: (leadId: string) => api.get<Quote[]>('/quotes', { params: { lead: leadId } }).then((r) => r.data),
  getQuote: (id: string) => api.get<Quote>(`/quotes/${id}`).then((r) => r.data),
  saveQuote: (id: string | null, body: Record<string, unknown>) =>
    (id ? api.put<Quote>(`/quotes/${id}`, body) : api.post<Quote>('/quotes', body)).then((r) => r.data),
  setStep: (id: string, step: number, stepsDone: boolean[]) => api.patch(`/quotes/${id}/flow-step`, { step, stepsDone }),
  /** Makes the public PDF link and marks a draft as sent. */
  share: (id: string, channel: 'whatsapp' | 'email') =>
    api.post<{ token: string; url: string }>(`/quotes/${id}/share`, { channel }).then((r) => r.data),
  sendEmail: (id: string, body: { to: string; subject?: string; body?: string }) =>
    api.post<{ sent: boolean; to: string }>(`/quotes/${id}/send-email`, body, { timeout: 60_000 }).then((r) => r.data),
  /** The plan and the server's total for the form as it stands. Reads and writes nothing. */
  planPreview: (body: Record<string, unknown>) => api.post<PlanPreview>('/quotes/plan-preview', body).then((r) => r.data),
  /** Weeks the first payment covers; after the contract it rebuilds the unpaid first invoice too. */
  upfront: (quoteId: string, weeks: number) =>
    api.post<{ upfrontWeeks: number; firstPayment: number; zohoError?: string }>(`/quotes/${quoteId}/upfront`, { weeks }).then((r) => r.data),
  availableUnits: (from: string, to: string, customer?: string) =>
    api.get<AvailableUnit[]>('/quotes/available-units', { params: { from, to, all: 'true', ...(customer ? { customer } : {}) } }).then((r) => r.data),

  // Documents
  documents: (customerId: string) => api.get<CustomerDoc[]>('/documents', { params: { customer: customerId } }).then((r) => r.data),
  uploadDocument: (customerId: string, file: { uri: string; name: string; mimeType: string }, type: string) => {
    const form = new FormData()
    form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob)
    form.append('customer', customerId)
    form.append('type', type)
    form.append('name', file.name)
    return api.post<CustomerDoc>('/documents', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 }).then((r) => r.data)
  },
  removeDocument: (id: string) => api.delete(`/documents/${id}`),

  // Contract
  /** Turns an accepted quote into a draft contract with its first invoice. */
  convertToContract: (quoteId: string, body: { authorizedPersons: AccessPerson[]; paymentMethod?: string; accessType?: string }) =>
    api.post<{ contractId: string; contractNo: string; invoiceId: string; invoiceNo: string }>(`/quotes/${quoteId}/convert-to-contract`, body).then((r) => r.data),
  contract: (id: string) =>
    api.get<{ contract: FlowContract; invoices: FlowInvoice[] }>(`/contracts/${id}`).then((r) => ({ contract: r.data.contract, invoices: r.data.invoices ?? [] })),
  saveContractOptions: (id: string, body: { authorizedPersons: AccessPerson[]; paymentMethod?: string; accessType?: string }) =>
    api.put(`/contracts/${id}`, body),
  signingLink: (id: string) => api.post<{ signingUrl: string }>(`/contracts/${id}/create-signing-link`).then((r) => r.data.signingUrl),
  /** Signed here on the phone, by typed name (the web's "type" mode). */
  signInPerson: (id: string, signerName: string) =>
    api.post(`/contracts/${id}/sign-inperson`, { signerName, signatureDataUrl: null, signMode: 'type' }, { timeout: 90_000 }),
  cancelContract: (id: string, reason: string) => api.post(`/contracts/${id}/cancel`, { reason }),

  // Payment
  /** Our own address for an invoice's card link: it always opens the newest one made. */
  invoicePayUrl: (invoiceId: string) => `${API_BASE_URL}/invoices/pay/link/${invoiceId}`,
  /** The first invoice into Zoho Books (marked sent), then a Stripe card link for its balance. */
  invoicePayLink: (invoiceId: string, recurring = false) =>
    api.post<PayLink>(`/invoices/${invoiceId}/payment-link`, { channel: 'link', zoho: true, ...(recurring ? { recurring: true } : {}) }, { timeout: 90_000 }).then((r) => r.data),
  cardSubscription: (contractId: string) => api.get<CardSubscription>(`/contracts/${contractId}/card-subscription`).then((r) => r.data),
  stopCardSubscription: (contractId: string, reason: string) => api.post<{ stopped: boolean }>(`/contracts/${contractId}/card-subscription/stop`, { reason }, { timeout: 60_000 }).then((r) => r.data),

  // Hand-over
  accountsUsers: () =>
    api.get<{ _id: string; name: string; role?: string }[]>('/users/assignable').then((r) => r.data.filter((u) => u.role === 'accounts')),
  contractTasks: (contractId: string) =>
    api.get<ContractTask[]>('/tasks', { params: { leadId: contractId, leadType: 'contract' } }).then((r) => r.data ?? []),
  /** The hand-over to accounts at the end of a booking, due today, tied to the contract. */
  addTask: (body: { title: string; assignedTo: string; contractId: string; contractNo: string; notes: string; customerName: string }) =>
    api.post('/tasks', {
      title: body.title,
      assignedTo: body.assignedTo,
      dueDate: dubaiToday(),
      leadId: body.contractId,
      leadType: 'contract',
      leadName: body.contractNo,
      description: [body.notes.trim(), body.contractNo ? `Contract: ${body.contractNo}` : '', body.customerName ? `Tenant: ${body.customerName}` : '']
        .filter(Boolean).join('\n'),
      priority: 'medium',
    }),
}

// ── Dates ───────────────────────────────────────────────────────────────────

const DUBAI_MS = 4 * 3600_000
/** YYYY-MM-DD in Dubai (UTC+4, no daylight saving), whatever the phone is set to. */
export function dubaiToday() {
  return new Date(Date.now() + DUBAI_MS).toISOString().slice(0, 10)
}
/** A server date or datetime as the Dubai day it falls on. */
export function dubaiDay(v?: string | null) {
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const t = Date.parse(v)
  return Number.isNaN(t) ? '' : new Date(t + DUBAI_MS).toISOString().slice(0, 10)
}
export function isoOf(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function utc(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
export function addDaysISO(iso: string, days: number) {
  return new Date(utc(iso) + days * 86400000).toISOString().slice(0, 10)
}
/** The check-out day of an N-week stay: the last day, so 4 weeks from the 17th ends on the 13th (28 days). As on the web. */
export function addWeeksISO(iso: string, weeks: number) {
  return addDaysISO(iso, weeks * 7 - 1)
}
export function daysBetween(start: string, end: string) {
  if (!start || !end) return 0
  return Math.round((utc(end.slice(0, 10)) - utc(start.slice(0, 10))) / 86400000)
}
/** Weeks billed for a term — what the server counts. */
export function termWeeks(start: string, end: string) {
  const d = daysBetween(start, end)
  return d > 0 ? Math.ceil(d / 7) : 0
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** "17 Dec 2026", as the web's formatDate shows it, in Dubai. */
export function fmtDate(v?: string | null) {
  const d = dubaiDay(v)
  if (!d) return '—'
  const [y, m, day] = d.split('-').map(Number)
  return `${day} ${MONTHS[m - 1]} ${y}`
}
/** "13-January-2027", the web's "Ends on" form. */
export function fmtLongDate(v: string) {
  const d = dubaiDay(v)
  if (!d) return '—'
  const [y, m, day] = d.split('-').map(Number)
  return `${String(day).padStart(2, '0')}-${MONTHS_LONG[m - 1]}-${y}`
}

// ── Money ───────────────────────────────────────────────────────────────────

export const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100
/** 1281.25 → "1,281.25". Done by hand so every phone shows the same separators. */
export function money(n: number) {
  const v = r2(n)
  const [int, dec] = Math.abs(v).toFixed(2).split('.')
  return `${v < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${dec}`
}
export const AED = (n: number) => `AED ${money(n)}`

// ── Discount steps (client/src/lib/discountSteps.ts) ────────────────────────

export function cleanPlan(plan?: Step[] | null): Step[] {
  if (!Array.isArray(plan)) return []
  const one = (st: Step) => ({
    weeks: Math.max(0, Math.min(520, Math.round(Number(st?.weeks) || 0))),
    pct: Math.min(100, Math.max(0, Math.round((Number(st?.pct) || 0) * 100) / 100)),
  })
  const out: Step[] = []
  for (const st of plan.filter((x) => !x?.atEnd).slice(0, 8)) {
    const c = one(st)
    out.push(c)
    if (!c.weeks) break
  }
  while (out.length && out[out.length - 1].pct === 0) out.pop()
  for (const st of plan.filter((x) => x?.atEnd)) {
    const c = one(st)
    if (c.weeks && c.pct > 0 && out.length < 8) out.push({ ...c, atEnd: true })
  }
  return out
}

export function planPct(n: number, steps: Step[], stayWeeks = 0): number {
  const end = steps.filter((x) => x.atEnd)
  const endWeeks = end.reduce((t, x) => t + x.weeks, 0)
  if (stayWeeks && endWeeks && n >= stayWeeks - endWeeks && n < stayWeeks) {
    let at = stayWeeks - endWeeks
    for (const x of end) { if (n < at + x.weeks) return x.pct; at += x.weeks }
  }
  let at = 0
  for (const x of steps) {
    if (x.atEnd) continue
    if (!x.weeks || n < at + x.weeks) return x.pct
    at += x.weeks
  }
  return 0
}

export function planFor(first: number, rest: number, mid: number | null | undefined, plan?: Step[] | null): Step[] {
  const p = cleanPlan(plan)
  if (p.length) return p
  return [{ weeks: 4, pct: first || 0 }, ...(mid === null || mid === undefined ? [] : [{ weeks: 4, pct: mid }]), { weeks: 0, pct: rest || 0 }]
}

export type Group = { from: number; to: number; weeks: number; pct: number; atEnd?: boolean }
export function planGroups(totalWeeks: number, steps: Step[], stayWeeks = totalWeeks): Group[] {
  const endWeeks = steps.filter((x) => x.atEnd).reduce((t, x) => t + x.weeks, 0)
  const out: Group[] = []
  for (let n = 0; n < totalWeeks; n++) {
    const pct = planPct(n, steps, stayWeeks)
    const atEnd = Boolean(endWeeks) && n >= stayWeeks - endWeeks
    const last = out[out.length - 1]
    if (last && last.pct === pct && Boolean(last.atEnd) === atEnd) { last.to = n + 1; last.weeks += 1 }
    else out.push({ from: n + 1, to: n + 1, weeks: 1, pct, ...(atEnd ? { atEnd: true } : {}) })
  }
  return out
}

/** Rent for a term under a plan (or the three steps when there is none). Rounded to fils. */
export function planTotal(rate: number, totalWeeks: number, steps: Step[]): number {
  const wk = rate / 4
  return Math.round(planGroups(totalWeeks, steps).reduce((t, g) => t + g.weeks * (wk - (wk * g.pct) / 100), 0) * 100) / 100
}

/** A unit's rent for its term, as the server prices it. */
export function unitAmount(u: UnitRow) {
  const tw = termWeeks(u.startDate, u.endDate)
  if (!tw) return 0
  return planTotal(u.rate, tw, planFor(u.discountPct, u.restDiscountPct, u.midDiscountPct, u.discountPlan))
}

/** "4 wks × 170.63 AED/wk (30% off) + 8 wks × 243.75 AED/wk". */
export function rateNote(u: UnitRow) {
  const tw = termWeeks(u.startDate, u.endDate)
  if (!tw) return ''
  const full = u.rate / 4
  const groups = planGroups(tw, planFor(u.discountPct, u.restDiscountPct, u.midDiscountPct, u.discountPlan))
  if (!groups.some((g) => g.pct > 0)) return `${tw} week${tw !== 1 ? 's' : ''} × ${money(full)} AED/wk = ${money(unitAmount(u))} AED`
  return groups.map((g) => `${g.weeks} wk${g.weeks !== 1 ? 's' : ''} × ${money(full - (full * g.pct) / 100)} AED/wk${g.pct ? ` (${g.pct}% off)` : ''}`).join(' + ')
}

/** The refundable advance: four weeks, or the whole term if it is shorter, at the full rate. */
export function unitAdvance(u: UnitRow) {
  const tw = termWeeks(u.startDate, u.endDate)
  if (!tw) return 0
  return r2((u.rate / 4) * Math.min(4, tw))
}

// ── VAT (client/src/lib/quoteVat.ts) ────────────────────────────────────────

const REFUNDABLE = /\brefundable\b|\bdeposit\b|\bsecurity\s+deposit\b|\badvance\b/i
const NOT_REFUNDABLE = /\bdeposit\s*box\b|\bsafe\s*deposit\b/i
/** Is this line a sum held and returned, rather than something sold? */
export function isRefundableRow(name: string | undefined | null) {
  const text = String(name ?? '')
  if (!text.trim() || NOT_REFUNDABLE.test(text)) return false
  return REFUNDABLE.test(text)
}

export type Totals = { unitsTotal: number; advance: number; addOnsTotal: number; vat: number; total: number; cardFee: number }

/** The quotation's figures — identical to what the server stores. */
export function quoteTotals(o: {
  units: UnitRow[]; addOns: AddOnRow[]; adjustment: number; deposit: number
  holdAdvance: boolean; vatEnabled: boolean; cardFeeEnabled: boolean; cardFeePct: number
}): Totals {
  const unitsTotal = o.units.reduce((s, u) => s + unitAmount(u), 0)
  const advance = o.units.reduce((s, u) => s + unitAdvance(u), 0)
  const addOnsTotal = o.addOns.reduce((s, a) => s + a.quantity * a.rate, 0)
  const taxableAddOns = o.addOns.filter((a) => !isRefundableRow(a.name)).reduce((s, a) => s + a.quantity * a.rate, 0)
  // A discount larger than the sale does not earn a VAT credit.
  const base = Math.max(0, Number((unitsTotal + taxableAddOns + o.adjustment).toFixed(2)))
  const vat = o.vatEnabled ? Number((base * 5 / 100).toFixed(2)) : 0
  const total = r2(unitsTotal + addOnsTotal + o.adjustment + vat + (o.holdAdvance ? advance : 0) + o.deposit)
  // Informational only — never part of the total; it applies only if they pay by card.
  const cardFee = o.cardFeeEnabled ? Number((total * (o.cardFeePct / 100)).toFixed(2)) : 0
  return { unitsTotal: r2(unitsTotal), advance: r2(advance), addOnsTotal: r2(addOnsTotal), vat, total, cardFee }
}

// ── Misc ────────────────────────────────────────────────────────────────────

/** 050… is a UAE mobile; WhatsApp wants 971…. */
export function waPhone(phone: string) {
  const d = (phone || '').replace(/\D/g, '').replace(/^00/, '')
  return /^0\d{9}$/.test(d) ? `971${d.slice(1)}` : d
}

export const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function idOf(v: { _id: string } | string | null | undefined) {
  return !v ? '' : typeof v === 'object' ? v._id : v
}

/** Quote units as the wizard edits them. */
export function rowsFromQuote(q: Quote): UnitRow[] {
  return (q.units ?? []).map((u) => ({
    unitId: idOf(u.unit),
    unitNumber: u.unitNumber,
    sizeSqf: u.sizeSqf,
    floor: u.floor,
    startDate: dubaiDay(u.startDate),
    endDate: dubaiDay(u.endDate),
    rate: u.rate,
    discountPct: u.discountPct || 0,
    restDiscountPct: u.restDiscountPct || 0,
    midDiscountPct: u.midDiscountPct ?? null,
    discountPlan: u.discountPlan || [],
  }))
}
