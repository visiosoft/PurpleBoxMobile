import { useEffect, useState } from 'react'
import { View, Text, Image, Pressable, ActivityIndicator } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio'
import { Ionicons } from '@expo/vector-icons'
import { loadMediaUri } from '../../lib/media'
import { openAttachment, saveAttachment } from '../../lib/chatFiles'
import { COLORS, FONTS } from '../../lib/theme'
import ImageViewer from './ImageViewer'
import VideoViewer from './VideoViewer'
import SaveButton from './SaveButton'
import type { WaMedia } from '../../lib/whatsapp'

/** Renders whatever a WhatsApp message attached — image, video, voice note,
 *  or document — the same four kinds the web console's chat handles.
 *  `media.link` (a hosted-video watch link) needs no fetch; everything else
 *  comes back from Meta through our own authenticated media proxy, cached
 *  to a local file by loadMediaUri so scrolling and polling never refetch
 *  it. */
export default function Attachment({ messageId, media, onLongPress }: { messageId: string; media: WaMedia; onLongPress?: () => void }) {
  const [uri, setUri] = useState<string | null>(media.link || null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (media.link) { setUri(media.link); return }
    let alive = true
    loadMediaUri(messageId, media.mimeType)
      .then((u) => { if (alive) setUri(u) })
      .catch(() => { if (alive) setError('Attachment unavailable') })
    return () => { alive = false }
  }, [messageId, media.link, media.mimeType])

  if (error) {
    return <Text style={{ fontFamily: FONTS.body, fontSize: 12, fontStyle: 'italic', color: COLORS.muted }}>{error}</Text>
  }

  if (!uri) {
    return (
      <View style={{ width: 200, height: 130, borderRadius: 12, backgroundColor: 'rgba(31,31,31,0.06)', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={COLORS.brand} />
      </View>
    )
  }

  const save = () => saveAttachment(messageId, media)

  if (media.kind === 'image') {
    return <ImageBubble uri={uri} onSave={save} onLongPress={onLongPress} />
  }
  if (media.kind === 'sticker') {
    return <Image source={{ uri }} style={{ width: 220, height: 220, borderRadius: 12 }} resizeMode="cover" />
  }
  if (media.kind === 'video') {
    return <VideoBubble uri={uri} onSave={save} onLongPress={onLongPress} />
  }
  if (media.kind === 'audio' || media.kind === 'voice') {
    return <AudioBubble uri={uri} onSave={save} />
  }
  return (
    <Pressable
      onPress={() => { openAttachment(messageId, media) }}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={`Open ${media.filename || 'document'}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(31,31,31,0.05)', borderRadius: 10, padding: 10, width: 240, maxWidth: '100%' }}
    >
      <Ionicons name="document-text-outline" size={22} color={COLORS.brandDark} />
      <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 13, color: COLORS.ink, flex: 1 }} numberOfLines={1}>
        {media.filename || 'Document'}
      </Text>
      <SaveButton onSave={save} color={COLORS.brandDark} background="rgba(31,31,31,0.06)" />
    </Pressable>
  )
}

/** Tap for the whole photo. The long press is the bubble's own (delete), handed
 *  down because this touchable would otherwise swallow it. */
function ImageBubble({ uri, onSave, onLongPress }: { uri: string; onSave: () => Promise<void>; onLongPress?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Pressable onPress={() => setOpen(true)} onLongPress={onLongPress} accessibilityRole="imagebutton" accessibilityLabel="Open photo full screen">
        <Image source={{ uri }} style={{ width: 220, height: 220, borderRadius: 12 }} resizeMode="cover" />
        <SaveButton onSave={onSave} style={{ position: 'absolute', right: 8, bottom: 8 }} />
      </Pressable>
      {open && <ImageViewer uri={uri} onSave={onSave} onClose={() => setOpen(false)} />}
    </>
  )
}

/** The video's first picture with a play button; a tap plays it full screen. */
function VideoBubble({ uri, onSave, onLongPress }: { uri: string; onSave: () => Promise<void>; onLongPress?: () => void }) {
  const [open, setOpen] = useState(false)
  const player = useVideoPlayer(uri)
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel="Play video full screen"
        style={{ width: 240, height: 240, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' }}
      >
        {/* The player must not take the tap. textureView: the default surface
            ignores the rounded corners and can draw over the play button. */}
        <View pointerEvents="none" style={{ flex: 1 }}>
          <VideoView player={player} style={{ flex: 1 }} nativeControls={false} contentFit="cover" surfaceType="textureView" />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={28} color="#fff" style={{ marginLeft: 3 }} />
          </View>
        </View>
        <SaveButton onSave={onSave} style={{ position: 'absolute', right: 8, bottom: 8 }} />
      </Pressable>
      {open && <VideoViewer uri={uri} onSave={onSave} onClose={() => setOpen(false)} />}
    </>
  )
}

function AudioBubble({ uri, onSave }: { uri: string; onSave: () => Promise<void> }) {
  const player = useAudioPlayer(uri)
  const status = useAudioPlayerStatus(player)

  return (
    <Pressable
      onPress={() => {
        if (status.playing) { player.pause(); return }
        if (status.didJustFinish) player.seekTo(0)
        // Without this an iPhone on silent plays nothing.
        setAudioModeAsync({ playsInSilentMode: true }).catch(() => {}).finally(() => player.play())
      }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 170, paddingVertical: 2 }}
    >
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.brand, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={16} color="#fff" />
      </View>
      <Text style={{ fontFamily: FONTS.body, fontSize: 12, color: COLORS.muted }}>
        {formatDuration(status.playing ? status.currentTime : status.duration)}
      </Text>
      <SaveButton onSave={onSave} color={COLORS.brandDark} background="rgba(31,31,31,0.06)" style={{ marginLeft: 'auto' }} />
    </Pressable>
  )
}

function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}
