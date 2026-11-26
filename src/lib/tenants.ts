import { api } from './api'

/**
 * Tenants are active contracts (server/src/routes/contracts.js). Everything a
 * staff member does here goes through the same endpoints the web console's
 * contract page uses, so it lands in the same contract Activity with the
 * person's name and the time:
 *
 * - Check in: a note on the contract ("Checked in …"). The contract has no
 *   moved-in field of its own; its Check In date is the agreed day.
 * - Check out: POST /:id/end, which needs a reason and moves the Check Out
 *   date to the day they left.
 * - Extend: PUT /:id with a new endDate, a reason type and the reason in
 *   words. The server writes "Updated Check Out: … — reason" to the
 *   Activity and a renewal-history row, both with who did it.
 * - Follow-up: a task about the contract (leadType 'contract').
 */

export type TenantCustomer = {
  _id: string
  fullName: string
  clientId?: string
  email?: string
  phone?: string
  phones?: string[]
  address?: string
  company?: string
  nationality?: string
}

export type ContractStatus = 'draft' | 'pending_signature' | 'active' | 'ended' | 'cancelled'

export type ContractTimelineEntry = { _id?: string; at: string; text: string; author?: string; pinned?: boolean; byHand?: boolean }

export type Contract = {
  _id: string
  contractNo: string
  status: ContractStatus
  startDate: string
  endDate: string
  rate?: number
  billingPeriod?: 'weekly' | 'monthly' | string
  customer: TenantCustomer | null
  unit: { _id: string; unitNumber: string; floor?: string; sizeSqf?: number } | null
  units?: { _id: string; unitNumber: string; floor?: string; sizeSqf?: number }[]
  timeline?: ContractTimelineEntry[]
  renewalIntent?: 'undecided' | 'renewing' | 'not_renewing'
  resignNeeded?: { at: string; reason: string } | null
}

export type ContractPage = { data: Contract[]; total: number; page: number; pages: number; limit: number }

/** Why the check-out date moves later: the server's own END_DATE_REASONS. */
export type ExtendReason = 'extension_short' | 'extension_long' | 'renewal' | 'other'
export const EXTEND_REASONS: { value: ExtendReason; label: string }[] = [
  { value: 'extension_short', label: 'Short extension' },
  { value: 'extension_long', label: 'Long extension' },
  { value: 'renewal', label: 'Renewal' },
  { value: 'other', label: 'Other' },
]

export type FollowUpTask = {
  _id: string
  title: string
  description?: string
  leadId: string | null
  leadType: 'storage' | 'moving' | 'contract' | null
  leadName?: string
  leadPhone?: string
  dueDate: string | null
  status: 'todo' | 'in_progress' | 'done'
  assignedTo?: { _id: string; name: string } | null
}

/** A tenant's main phone, in the 971… form WhatsApp files chats under. */
export function tenantPhone(c: Contract | null | undefined): string {
  const raw = c?.customer?.phones?.find(Boolean) || c?.customer?.phone || ''
  const digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('00')) return digits.slice(2)
  if (digits.startsWith('0')) return `971${digits.slice(1)}`
  if (digits.length === 9 && digits.startsWith('5')) return `971${digits}`
  return digits
}

export function unitLabel(c: Contract): string {
  const all = c.units?.length ? c.units : c.unit ? [c.unit] : []
  if (!all.length) return 'No unit'
  return all.map((u) => u.unitNumber).join(', ')
}

/** "Checked in" notes on the contract, newest first — what the Check in
 *  button writes, so the screen can say who checked them in and when. */
export const CHECK_IN_PREFIX = 'Checked in'
export function lastCheckIn(c: Contract): ContractTimelineEntry | null {
  const rows = (c.timeline ?? []).filter((t) => t.text.startsWith(CHECK_IN_PREFIX))
  return rows.length ? rows[rows.length - 1] : null
}

export const tenantApi = {
  list: (params: { search?: string; page?: number; limit?: number; sort?: string }) =>
    api.get<ContractPage>('/contracts', { params: { status: 'active', ...params } }).then((r) => r.data),
  get: (id: string) => api.get<{ contract: Contract }>(`/contracts/${id}`).then((r) => r.data.contract),
  addNote: (id: string, text: string, author: string) =>
    api.post<ContractTimelineEntry[]>(`/contracts/${id}/notes`, { text, author }).then((r) => r.data),
  checkIn: (id: string, author: string, day: Date, note?: string) => {
    const when = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    const text = `${CHECK_IN_PREFIX} — moved in on ${when}${note ? `. ${note}` : ''}`
    return api.post<ContractTimelineEntry[]>(`/contracts/${id}/notes`, { text, author }).then((r) => r.data)
  },
  /** Ends the contract: the tenant has moved out. The server refuses it without a reason. */
  checkOut: (id: string, reason: string, endDate: string) =>
    api.post<Contract>(`/contracts/${id}/end`, { reason, endDate }).then((r) => r.data),
  /** 202 { pendingApproval } when an approval rule catches the change. */
  extend: (id: string, body: { endDate: string; reason: ExtendReason; note: string }) =>
    api
      .put<Contract | { pendingApproval: true; message: string }>(`/contracts/${id}`, {
        endDate: body.endDate, endDateReason: body.reason, endDateNote: body.note,
      })
      .then((r) => r.data),
}

/** Tasks on a contract are also invoices, renewals and the like; a
 *  follow-up is the kind this app creates, titled "Follow up: <name>". */
export const FOLLOW_UP_TITLE = 'Follow up:'
export function isTenantFollowUp(t: FollowUpTask): boolean {
  return t.leadType === 'contract' && !!t.leadId && t.title.startsWith(FOLLOW_UP_TITLE)
}

export const followUpTaskApi = {
  /** Open tasks — a rep gets their own (the server scopes it). */
  open: () =>
    api.get<FollowUpTask[]>('/tasks', { params: { leadType: 'contract', status: 'todo,in_progress' } }).then((r) => r.data.filter(isTenantFollowUp)),
  forContract: (contractId: string) =>
    api.get<FollowUpTask[]>('/tasks', { params: { leadId: contractId, leadType: 'contract', status: 'todo,in_progress' } }).then((r) => r.data.filter(isTenantFollowUp)),
  create: (body: { contractId: string; name: string; dueDate: string; note?: string }) =>
    api.post<FollowUpTask>('/tasks', {
      title: `${FOLLOW_UP_TITLE} ${body.name}`,
      description: body.note || '',
      leadId: body.contractId,
      leadType: 'contract',
      leadName: body.name,
      dueDate: body.dueDate,
    }).then((r) => r.data),
  done: (id: string) => api.patch<FollowUpTask>(`/tasks/${id}`, { status: 'done' }).then((r) => r.data),
}
