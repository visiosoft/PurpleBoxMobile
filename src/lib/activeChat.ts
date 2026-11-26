/**
 * Which customer's chat is on screen right now, if any. Kept in a plain
 * module with no native imports so the chat screen can set it on every
 * platform, and the notification handler (src/lib/pushNotifications.ts) can
 * skip the banner for a message the rep is already looking at — the same
 * thing WhatsApp does.
 */
let activePhone: string | null = null

const digits = (p: string | null | undefined) => (p || '').replace(/\D/g, '')

export function setActiveChat(phone: string | null) {
  activePhone = phone ? digits(phone) : null
}

export function isActiveChat(phone: string | null | undefined): boolean {
  const d = digits(phone)
  return !!d && !!activePhone && (d === activePhone || d.endsWith(activePhone.slice(-9)) || activePhone.endsWith(d.slice(-9)))
}

/** Same customer, whichever way the number was written (971… or 05…). */
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digits(a)
  const y = digits(b)
  return !!x && !!y && x.slice(-9) === y.slice(-9)
}
