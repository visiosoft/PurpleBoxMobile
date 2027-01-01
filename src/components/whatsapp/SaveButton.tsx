import { useState } from 'react'
import { ActivityIndicator, Pressable, type StyleProp, type ViewStyle } from 'react-native'
import { Ionicons } from '@expo/vector-icons'

/** Round download button; spins while the file is fetched and saved. */
export default function SaveButton({ onSave, size = 32, color = '#fff', background = 'rgba(0,0,0,0.5)', style }: {
  onSave: () => Promise<void>
  size?: number
  color?: string
  background?: string
  style?: StyleProp<ViewStyle>
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Pressable
      onPress={() => { setBusy(true); onSave().finally(() => setBusy(false)) }}
      disabled={busy}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Download"
      accessibilityState={{ busy }}
      style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: background, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name="download-outline" size={Math.round(size * 0.56)} color={color} />}
    </Pressable>
  )
}
