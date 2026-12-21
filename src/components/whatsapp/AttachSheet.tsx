import { Modal, View, Text, Pressable } from 'react-native'
import PressableScale from '../PressableScale'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { COLORS, FONTS } from '../../lib/theme'

export type AttachChoice = 'photos' | 'camera' | 'video' | 'document' | 'location' | 'crm' | 'quick'
type IconName = React.ComponentProps<typeof Ionicons>['name']

const TILES: { key: AttachChoice; label: string; icon: IconName; color: string }[] = [
  { key: 'photos', label: 'Photos', icon: 'images', color: '#2563EB' },
  { key: 'camera', label: 'Camera', icon: 'camera', color: '#3D3654' },
  { key: 'video', label: 'Record video', icon: 'videocam', color: '#C21F5B' },
  { key: 'location', label: 'Location', icon: 'location', color: '#147A3D' },
  { key: 'document', label: 'Document', icon: 'document', color: '#4B2C9F' },
  { key: 'crm', label: 'Quote / Contract', icon: 'document-text', color: '#B93F0B' },
  { key: 'quick', label: 'Quick reply', icon: 'flash', color: '#C98A00' },
]

/** The + menu under the message box: a grid of what can go into the chat. */
export default function AttachSheet({ visible, hide, onPick, onClose }: {
  visible: boolean; hide?: AttachChoice[]; onPick: (c: AttachChoice) => void; onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const tiles = TILES.filter((t) => !hide?.includes(t.key))
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,23,48,0.35)', justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{ backgroundColor: COLORS.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: insets.bottom + 16 }}
        >
          <View style={{ alignItems: 'center', paddingVertical: 10 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: COLORS.line }} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, rowGap: 18, paddingTop: 6 }}>
            {tiles.map((t) => (
              <View key={t.key} style={{ width: '25%', alignItems: 'center' }}>
              <PressableScale
                onPress={() => { onClose(); onPick(t.key) }}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                style={{ width: '100%', alignItems: 'center', gap: 8 }}
              >
                <View style={{ width: 60, height: 44, borderRadius: 22, backgroundColor: COLORS.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={t.icon} size={24} color={t.color} />
                </View>
                <Text numberOfLines={2} style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, lineHeight: 16, color: COLORS.ink2, textAlign: 'center', paddingHorizontal: 2 }}>
                  {t.label}
                </Text>
              </PressableScale>
              </View>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
