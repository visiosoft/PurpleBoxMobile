import { useState } from 'react'
import { ActivityIndicator, Pressable, Text } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { isOurPdfLink, openLink, savePdfLink } from '../../lib/chatFiles'
import { COLORS, FONTS } from '../../lib/theme'

const LINK = /((?:https?:\/\/|www\.)[^\s<>]+)/gi

/** "See https://x.ae/a." — the full stop ends the sentence, not the link.
 *  A closing bracket stays only if the link opened one. */
function trimLink(raw: string): string {
  let s = raw
  for (;;) {
    const last = s.slice(-1)
    if (/[.,;:!?'"*_~\]}]/.test(last) || (last === ')' && !s.includes('('))) s = s.slice(0, -1)
    else return s
  }
}

/** A message's words with its links tappable, and a download button under a
 *  message that links to one of our PDFs. */
export default function MessageText({ text, onLongPress }: { text: string; onLongPress?: () => void }) {
  // Splitting on a captured group leaves the links at the odd places.
  const parts = (text || '').split(LINK)
  const pdf = parts.filter((_, i) => i % 2).map(trimLink).find(isOurPdfLink)
  return (
    <>
      <Text style={{ fontFamily: FONTS.body, fontSize: 14.5, color: COLORS.ink }}>
        {parts.map((part, i) => {
          if (i % 2 === 0) return part
          const shown = trimLink(part)
          const url = /^www\./i.test(shown) ? `https://${shown}` : shown
          return (
            <Text key={i}>
              <Text
                accessibilityRole="link"
                onPress={() => { openLink(url, text) }}
                onLongPress={onLongPress}
                style={{ color: '#1A5FB4', textDecorationLine: 'underline' }}
              >
                {shown}
              </Text>
              {part.slice(shown.length)}
            </Text>
          )
        })}
      </Text>
      {pdf && <PdfButton url={pdf} text={text} />}
    </>
  )
}

function PdfButton({ url, text }: { url: string; text: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <Pressable
      onPress={() => { setBusy(true); savePdfLink(url, text).finally(() => setBusy(false)) }}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ busy }}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8, paddingVertical: 10, borderRadius: 10, backgroundColor: 'rgba(31,31,31,0.06)' }}
    >
      {busy ? <ActivityIndicator size="small" color={COLORS.brandDark} /> : <Ionicons name="download-outline" size={18} color={COLORS.brandDark} />}
      <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13, color: COLORS.brandDark }}>Download PDF</Text>
    </Pressable>
  )
}
