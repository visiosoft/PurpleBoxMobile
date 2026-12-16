import { COLORS } from './theme'
import type { LeadStatus } from './leads'

/** Same pipeline, same order, same wording as the web app's LEAD_STATUS_FLOW
 *  (client/src/components/ui.tsx) — a rep moving between web and mobile
 *  should never see a different name for the same stage. */
export const LEAD_STATUS_FLOW: { value: LeadStatus; label: string }[] = [
  { value: 'new', label: 'New Lead' },
  { value: 'contact_attempted', label: 'Contact Attempted' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'site_visit_scheduled', label: 'Site Visit Scheduled' },
  { value: 'follow_up_scheduled', label: 'Follow-Up Scheduled' },
  { value: 'quotation_sent', label: 'Quotation Sent' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
]

const TONE: Record<string, { bg: string; fg: string }> = {
  blue: { bg: '#EEF1F6', fg: '#46536A' },
  amber: { bg: COLORS.warnBg, fg: COLORS.warn },
  purple: { bg: COLORS.brandTint, fg: COLORS.brandDark },
  gray: { bg: '#F7F5FC', fg: '#645E79' },
  green: { bg: COLORS.goodBg, fg: COLORS.good },
  red: { bg: COLORS.badBg, fg: COLORS.bad },
}

const STATUS_TONE: Record<string, keyof typeof TONE> = {
  new: 'blue',
  contact_attempted: 'amber',
  contacted: 'purple',
  site_visit_scheduled: 'blue',
  follow_up_scheduled: 'amber',
  quotation_sent: 'gray',
  won: 'green',
  lost: 'red',
  already_customer: 'gray',
}

/** The server's own LOST_REASONS codes (PATCH /leads/:id/status refuses any
 *  other), with the words a rep would use. */
export const LOST_REASONS: { value: string; label: string }[] = [
  { value: 'no_response', label: 'Stopped replying' },
  { value: 'price', label: 'Price too high' },
  { value: 'went_elsewhere', label: 'Went to another company' },
  { value: 'timing', label: 'Not the right time' },
  { value: 'wrong_size', label: "We don't have the size" },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'wrong_number', label: 'Not a real enquiry' },
  { value: 'other', label: 'Other' },
]

export function statusLabel(s: string): string {
  const found = LEAD_STATUS_FLOW.find((x) => x.value === s)
  if (found) return found.label
  return s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

export function statusTone(s: string): { bg: string; fg: string } {
  return TONE[STATUS_TONE[s] ?? 'gray']
}

/** Badge look for each of the 9 backend statuses: soft background, dark
 *  text, and the dot shown next to a lead's stage in the Leads list. */
const STATUS_META: Record<string, { bg: string; text: string; dot: string }> = {
  // The redesign's tones: hot for fresh leads, warm while chasing, brand once
  // talking, cold for a quote out, success / muted for the outcome.
  new: { bg: '#FFF0E6', text: '#B93F0B', dot: '#B93F0B' },
  contact_attempted: { bg: '#FFF6DC', text: '#8A5A00', dot: '#C98A00' },
  contacted: { bg: '#EFEBFC', text: '#4B2C9F', dot: '#4B2C9F' },
  site_visit_scheduled: { bg: '#EFEBFC', text: '#4B2C9F', dot: '#6A4FC0' },
  follow_up_scheduled: { bg: '#FFF6DC', text: '#8A5A00', dot: '#C98A00' },
  quotation_sent: { bg: '#EEF1F6', text: '#46536A', dot: '#46536A' },
  won: { bg: '#E7F6ED', text: '#147A3D', dot: '#147A3D' },
  lost: { bg: '#F7F5FC', text: '#645E79', dot: '#645E79' },
  already_customer: { bg: '#E7F6ED', text: '#147A3D', dot: '#147A3D' },
}

export function statusMeta(s: string): { label: string; bg: string; text: string; dot: string } {
  const meta = STATUS_META[s] ?? STATUS_META.lost
  return { label: statusLabel(s), ...meta }
}

export const TEMPERATURE_LABEL: Record<string, string> = { hot: '🔥 Hot', warm: '🌤️ Warm', cold: '❄️ Cold' }

/** A generated stand-in rather than a name somebody gave us — the same
 *  check the WhatsApp inbox and the web console's whatsappDisplay.tsx use. */
export function isPlaceholderLeadName(n?: string): boolean {
  return !n || /^whatsapp\s*contact/i.test(n.trim())
}

/** What to call a lead: their real name if it's a real name, otherwise the
 *  one they set on their own WhatsApp profile, otherwise the number —
 *  never the auto-generated "WhatsApp Contact ####" a lead gets at birth
 *  from an inbound chat with nobody assigned to name it yet. */
export function leadDisplayName(lead: { fullName: string; whatsappProfileName?: string; phone?: string }): string {
  if (!isPlaceholderLeadName(lead.fullName)) return lead.fullName
  return lead.whatsappProfileName || lead.phone || lead.fullName
}
