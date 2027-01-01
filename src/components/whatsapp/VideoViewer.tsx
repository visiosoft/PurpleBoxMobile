import { Modal, View, Pressable, StatusBar } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import SaveButton from './SaveButton'

/** A chat video, whole and full screen, playing as soon as it opens. Mount it
 *  only while open, so closing it stops the video. */
export default function VideoViewer({ uri, onSave, onClose }: { uri: string; onSave: () => Promise<void>; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const player = useVideoPlayer(uri, (p) => p.play())
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: '#000', paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 }}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close video"
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
          <SaveButton onSave={onSave} size={40} background="rgba(255,255,255,0.16)" />
        </View>
        {/* Already full screen: a second full-screen button would only confuse. */}
        <VideoView player={player} style={{ flex: 1 }} nativeControls contentFit="contain" fullscreenOptions={{ enable: false }} />
      </View>
    </Modal>
  )
}
