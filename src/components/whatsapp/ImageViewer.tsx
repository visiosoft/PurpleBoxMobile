import { useState } from 'react'
import { Modal, View, Pressable, StatusBar, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import SaveButton from './SaveButton'

const MAX_SCALE = 5
const DOUBLE_TAP_SCALE = 2.5

/** A chat photo, whole and full screen: pinch or double-tap to zoom, drag to
 *  look around. Mount it only while open, so each photo starts unzoomed. */
export default function ImageViewer({ uri, onSave, onClose }: { uri: string; onSave: () => Promise<void>; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [box, setBox] = useState({ width, height })
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)

  // The photo's size on screen at 1x, so dragging stops at its edges rather
  // than at the edges of the black bars around it.
  const fit = natural ? Math.min(box.width / natural.width, box.height / natural.height) : 0
  const shownW = natural ? natural.width * fit : box.width
  const shownH = natural ? natural.height * fit : box.height

  const scale = useSharedValue(1)
  const x = useSharedValue(0)
  const y = useSharedValue(0)

  const limit = (value: number, shown: number, room: number, s: number) => {
    'worklet'
    const max = Math.max(0, (shown * s - room) / 2)
    return Math.min(max, Math.max(-max, value))
  }

  // Focal points are measured from the middle, where the scaling happens, so
  // the spot under the fingers stays under them.
  const pinch = Gesture.Pinch()
    .onChange((e) => {
      const next = Math.min(MAX_SCALE, Math.max(1, scale.get() * e.scaleChange))
      const ratio = next / scale.get()
      const fx = e.focalX - box.width / 2
      const fy = e.focalY - box.height / 2
      x.set(limit(fx - (fx - x.get()) * ratio, shownW, box.width, next))
      y.set(limit(fy - (fy - y.get()) * ratio, shownH, box.height, next))
      scale.set(next)
    })

  const pan = Gesture.Pan()
    .onChange((e) => {
      x.set(limit(x.get() + e.changeX, shownW, box.width, scale.get()))
      y.set(limit(y.get() + e.changeY, shownH, box.height, scale.get()))
    })

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e, success) => {
      if (!success) return
      const next = scale.get() > 1 ? 1 : DOUBLE_TAP_SCALE
      const ratio = next / scale.get()
      const fx = e.x - box.width / 2
      const fy = e.y - box.height / 2
      x.set(withTiming(limit(fx - (fx - x.get()) * ratio, shownW, box.width, next)))
      y.set(withTiming(limit(fy - (fy - y.get()) * ratio, shownH, box.height, next)))
      scale.set(withTiming(next))
    })

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }))

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar barStyle="light-content" />
      {/* A Modal is its own window on Android: gestures need their own root in it. */}
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000' }}>
        <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
          <View
            collapsable={false}
            style={{ flex: 1, overflow: 'hidden' }}
            onLayout={(e) => {
              const { width: w, height: h } = e.nativeEvent.layout
              setBox({ width: w, height: h })
              // Turned or unfolded phone: the old position no longer fits.
              scale.set(1)
              x.set(0)
              y.set(0)
            }}
          >
            <Animated.Image
              source={{ uri }}
              // Android otherwise shrinks a large photo to the screen's size,
              // and zooming in shows only blur.
              resizeMethod="scale"
              resizeMode="contain"
              onLoad={(e) => {
                const s = e.nativeEvent.source
                if (s?.width && s?.height) setNatural({ width: s.width, height: s.height })
              }}
              style={[{ width: '100%', height: '100%' }, imageStyle]}
            />
          </View>
        </GestureDetector>

        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close photo"
          style={{ position: 'absolute', top: insets.top + 10, left: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close" size={22} color="#fff" />
        </Pressable>
        <SaveButton onSave={onSave} size={40} background="rgba(0,0,0,0.45)" style={{ position: 'absolute', top: insets.top + 10, right: 16 }} />
      </GestureHandlerRootView>
    </Modal>
  )
}
