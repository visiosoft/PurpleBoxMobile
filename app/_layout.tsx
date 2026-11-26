import '../global.css'
import { useEffect, useRef, useState } from 'react'
import { AppState, Platform, type AppStateStatus } from 'react-native'
import { Stack, useRouter, useSegments } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context'
import { focusManager } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { queryClient, persister, shouldSaveQuery, CACHE_MAX_AGE } from '../src/lib/queryClient'
import * as SplashScreen from 'expo-splash-screen'
// The 2Capacity look: Outfit for headings, Manrope for text.
import { useFonts as useOutfit, Outfit_500Medium, Outfit_600SemiBold } from '@expo-google-fonts/outfit'
import { useFonts as useManrope, Manrope_400Regular, Manrope_500Medium, Manrope_700Bold } from '@expo-google-fonts/manrope'
import { useFonts as useIconFont } from 'expo-font'
import Ionicons from '@expo/vector-icons/Ionicons'
import { AuthProvider, useAuth } from '../src/lib/auth'
import {
  callSyncSupported, requestCallLogPermission, syncCalls, takePendingNoteCall, saveCallNote,
  startBackgroundCallSync, stopBackgroundCallSync, type LeadCall,
} from '../src/lib/callSync'
import CallNoteSheet from '../src/components/CallNoteSheet'
import { notify } from '../src/lib/alert'

const supportsRemotePush = Platform.OS !== 'web'
  && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient

function loadPushNotifications() {
  return supportsRemotePush ? import('../src/lib/pushNotifications') : Promise.resolve(null)
}

SplashScreen.preventAutoHideAsync().catch(() => { })

// React Native has no window focus event, so React Query never knew the app
// had come back from the background: chats and lists kept showing whatever
// they had when the phone was locked until the next timer happened to fire.
// Coming back to the app now counts as focus, and anything stale refetches.
if (Platform.OS !== 'web') {
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener('change', (state) => handleFocus(state === 'active'))
    return () => sub.remove()
  })
}

/**
 * Every screen behind the login wall lives under (tabs); every screen in
 * front of it does not. This is the one place that decides which side of
 * the wall the person currently belongs on, and moves them there the
 * moment auth state actually changes — not just on first load, so signing
 * out from deep inside a tab still lands back on the login screen rather
 * than an authenticated-looking blank one.
 */
function RouteGuard({ children }: { children: React.ReactNode }) {
  const { isSignedIn, isLoading, user } = useAuth()
  const segments = useSegments()
  const router = useRouter()

  const checkedLaunch = useRef(false)

  useEffect(() => {
    if (isLoading) return
    // The tabs, plus the full screens pushed over them from any tab.
    const inAuthGroup = ['(tabs)', 'person', 'book', 'units'].includes(segments[0] as string)
    if (!isSignedIn && inAuthGroup) {
      router.replace('/login')
    } else if (isSignedIn && !inAuthGroup) {
      // Same landing tab as (tabs)/_layout.tsx's own initialRouteName.
      router.replace('/leads')
    }
    // The app was opened by tapping a message notification: go to that chat
    // now that the person is signed in, after the landing redirect above,
    // so the redirect can't leave them on Leads instead.
    if (isSignedIn && !checkedLaunch.current) {
      checkedLaunch.current = true
      loadPushNotifications().then(async (push) => {
        const target = await push?.takeLaunchTarget()
        if (push && target) setTimeout(() => push.openTarget(router, target), 0)
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn, isLoading, segments.join('/')])

  return <>{children}</>
}

/**
 * Lead-assignment push, wired once here rather than in any individual
 * screen — a notification can be tapped from a completely cold start, before
 * any tab has mounted, and the token/badge upkeep below has nothing to do
 * with which screen happens to be on top.
 *
 * Gated on `isSignedIn`: the registration endpoint is authenticated, and a
 * token belonging to whoever just signed out should stop being useful to
 * them immediately rather than at their next reply.
 */
function PushIntegration() {
  const { isSignedIn } = useAuth()
  const router = useRouter()
  const wasSignedIn = useRef(false)

  // Tap handling, and remembering which delivered notification belongs to
  // which lead so a later silent push can clear it — both apply regardless
  // of auth state; RouteGuard above already sends a signed-out tap to
  // /login instead of the thread it named.
  useEffect(() => {
    let cleanup: (() => void) | undefined
    let active = true
    loadPushNotifications().then((push) => {
      if (active && push) cleanup = push.wireNotificationListeners(router)
    })
    return () => {
      active = false
      cleanup?.()
    }
  }, [router])

  useEffect(() => {
    if (isSignedIn && !wasSignedIn.current) {
      loadPushNotifications().then((push) => {
        push?.registerForPushNotificationsAsync()
        push?.refreshBadgeFromServer()
      })
    } else if (!isSignedIn && wasSignedIn.current) {
      loadPushNotifications().then((push) => push?.unregisterCurrentPushToken())
    }
    wasSignedIn.current = isSignedIn
  }, [isSignedIn])

  useEffect(() => {
    if (!isSignedIn) return undefined
    let cleanup: (() => void) | undefined
    let active = true
    loadPushNotifications().then((push) => {
      if (active && push) {
        const sub = push.addTokenRefreshListener()
        cleanup = () => sub.remove()
      }
    })
    return () => {
      active = false
      cleanup?.()
    }
  }, [isSignedIn])

  // The one thing that can never go stale: whatever a push tray does or
  // does not still show, the badge itself is re-read from the server the
  // moment somebody actually opens the app.
  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active' && isSignedIn) {
        loadPushNotifications().then((push) => push?.refreshBadgeFromServer())
      }
    }
    const sub = AppState.addEventListener('change', onChange)
    return () => sub.remove()
  }, [isSignedIn])

  return null
}

/**
 * Android call-log sync (src/lib/callSync.ts): asks for the call log once
 * signed in, syncs on open and on every return to the app, keeps a
 * background sync going, and after an answered call to a lead offers a
 * quick note.
 */
function CallSyncIntegration() {
  const { isSignedIn } = useAuth()
  const [noteFor, setNoteFor] = useState<LeadCall | null>(null)

  useEffect(() => {
    if (!callSyncSupported) return undefined
    if (!isSignedIn) {
      stopBackgroundCallSync().catch(() => { })
      return undefined
    }
    const syncNow = async () => {
      await syncCalls().catch(() => [])
      const call = await takePendingNoteCall()
      if (call) setNoteFor(call)
    }
    requestCallLogPermission().then((granted) => {
      if (!granted) return
      startBackgroundCallSync().catch(() => { })
      syncNow()
    })
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') syncNow() })
    return () => sub.remove()
  }, [isSignedIn])

  return (
    <CallNoteSheet
      name={noteFor?.name ?? null}
      onClose={() => setNoteFor(null)}
      onSave={(note) => {
        const call = noteFor
        setNoteFor(null)
        if (call && note) saveCallNote(call.id, note).catch(() => notify('Note not saved', 'Please add it on the lead instead.'))
      }}
    />
  )
}

export default function RootLayout() {
  const [outfitLoaded] = useOutfit({ Outfit_500Medium, Outfit_600SemiBold })
  const [manropeLoaded] = useManrope({ Manrope_400Regular, Manrope_500Medium, Manrope_700Bold })
  /* Every <Ionicons> instance tracks its own Font.isLoaded('ionicons') state
     and renders a blank <Text/> until it resolves (@expo/vector-icons'
     createIconSet) — on native this resolves fast enough nobody notices, but
     on web the font is fetched over the network, so without this gate the
     tab bar icons (WhatsApp's especially, since its badge count re-renders
     it on every poll) could paint blank on first load. */
  const [iconsLoaded] = useIconFont(Ionicons.font)
  const fontsLoaded = outfitLoaded && manropeLoaded && iconsLoaded
  const [appReady, setAppReady] = useState(false)

  useEffect(() => {
    if (fontsLoaded) {
      setAppReady(true)
      SplashScreen.hideAsync().catch(() => { })
    }
  }, [fontsLoaded])

  if (!appReady) return null

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{ persister, maxAge: CACHE_MAX_AGE, buster: 'v1', dehydrateOptions: { shouldDehydrateQuery: shouldSaveQuery } }}
        >
          <AuthProvider>
            <RouteGuard>
              <PushIntegration />
              <CallSyncIntegration />
              <StatusBar style="dark" />
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="login" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="person" />
                <Stack.Screen name="book" />
                <Stack.Screen name="units" />
              </Stack>
            </RouteGuard>
          </AuthProvider>
        </PersistQueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
