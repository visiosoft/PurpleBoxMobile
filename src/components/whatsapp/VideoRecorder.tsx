import { useEffect, useRef, useState } from 'react'
import { Modal, View, Text, Pressable, ActivityIndicator, StatusBar } from 'react-native'
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera'
import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { COLORS, FONTS } from '../../lib/theme'

const MAX_SECONDS = 120
/* Low enough that about a minute and a half fits WhatsApp's 16 MB as recorded,
   with nothing to re-encode before sending. Android only: an iPhone's .mov is
   always converted, so it records at full quality. */
const VIDEO_BPS = 1_200_000

function clock(ms: number): string {
  const t = Math.floor(ms / 1000)
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** A full-screen camera for a video message, in the app: tap the big button to
 *  start, tap again to stop. No trip out to the phone's camera app and back. */
export default function VideoRecorder({ visible, onClose, onRecorded }: {
  visible: boolean
  onClose: () => void
  onRecorded: (uri: string, durationMs: number) => void
}) {
  const insets = useSafeAreaInsets()
  const camera = useRef<CameraView>(null)
  const [camPerm, askCam] = useCameraPermissions()
  const [micPerm, askMic] = useMicrophonePermissions()
  const [facing, setFacing] = useState<CameraType>('back')
  const [ready, setReady] = useState(false)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const startedAt = useRef(0)
  const discard = useRef(false)

  useEffect(() => {
    if (!visible) return
    setReady(false); setRecording(false); setElapsed(0); setFacing('back')
    if (camPerm && !camPerm.granted && camPerm.canAskAgain) askCam()
    if (micPerm && !micPerm.granted && micPerm.canAskAgain) askMic()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  useEffect(() => {
    if (!recording) return undefined
    const t = setInterval(() => setElapsed(Date.now() - startedAt.current), 200)
    return () => clearInterval(t)
  }, [recording])

  const allowed = Boolean(camPerm?.granted && micPerm?.granted)
  const denied = Boolean(camPerm && micPerm && (!camPerm.granted || !micPerm.granted) && (!camPerm.canAskAgain || !micPerm.canAskAgain))

  async function toggle() {
    if (!ready) return
    if (recording) { camera.current?.stopRecording(); return }
    discard.current = false
    startedAt.current = Date.now()
    setElapsed(0)
    setRecording(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
    try {
      const r = await camera.current?.recordAsync({ maxDuration: MAX_SECONDS })
      const ms = Date.now() - startedAt.current
      setRecording(false)
      if (!discard.current && r?.uri && ms > 800) onRecorded(r.uri, ms)
    } catch {
      setRecording(false)
    }
  }

  function close() {
    if (recording) { discard.current = true; camera.current?.stopRecording() }
    onClose()
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <StatusBar hidden />
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {allowed ? (
          <CameraView
            ref={camera}
            style={{ flex: 1 }}
            facing={facing}
            mode="video"
            videoQuality="720p"
            videoBitrate={VIDEO_BPS}
            onCameraReady={() => setReady(true)}
          />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 }}>
            {denied ? (
              <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 15, color: '#fff', textAlign: 'center' }}>
                Allow camera and microphone for PurpleBox in your phone's Settings to record a video.
              </Text>
            ) : <ActivityIndicator color="#fff" />}
          </View>
        )}

        <View style={{ position: 'absolute', top: insets.top + 10, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable onPress={close} hitSlop={10} accessibilityLabel="Close camera"
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
          {recording && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 }}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: '#FF3B30' }} />
              <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 14, color: '#fff', fontVariant: ['tabular-nums'] }}>{clock(elapsed)}</Text>
            </View>
          )}
          <View style={{ width: 40 }} />
        </View>

        <View style={{ position: 'absolute', bottom: insets.bottom + 28, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
          {!recording && allowed && (
            <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 12, color: 'rgba(255,255,255,0.85)', marginBottom: 14 }}>Tap to record · up to 2 minutes</Text>
          )}
          <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
            <Pressable onPress={toggle} disabled={!allowed || !ready} accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
              style={{ width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: allowed && ready ? 1 : 0.4 }}>
              <View style={recording
                ? { width: 30, height: 30, borderRadius: 6, backgroundColor: '#FF3B30' }
                : { width: 62, height: 62, borderRadius: 31, backgroundColor: '#FF3B30' }} />
            </Pressable>
            {!recording && allowed && (
              <Pressable onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} hitSlop={10} accessibilityLabel="Flip camera"
                style={{ position: 'absolute', right: 36, width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="camera-reverse" size={24} color="#fff" />
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  )
}
