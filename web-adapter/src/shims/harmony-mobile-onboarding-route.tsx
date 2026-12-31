import { useCallback, useMemo, useRef, useState } from 'react'
import {
  Animated,
  BackHandler,
  Easing,
  Image,
  Linking,
  Text,
  View,
  type LayoutChangeEvent
} from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ORCEA_BRAND } from '../brand/harmony-brand-config'
import { ensureNotificationPermissions } from '@orca-upstream-notification-permissions'
import {
  MobileOnboardingPage,
  type MobileOnboardingBusyChoice,
  type NotificationOnboardingChoice
} from '../../../orca-upstream/mobile/src/onboarding/MobileOnboardingPage'
import { parseMobileOnboardingSteps } from '../../../orca-upstream/mobile/src/onboarding/mobile-onboarding-plan'
import { PUSH_CURVE, PUSH_SLIDE_MS } from '../../../orca-upstream/mobile/src/navigation/push-motion'
import { useReduceMotion } from '../../../orca-upstream/mobile/src/platform/accessibility/use-reduced-motion'
import { mobileOnboardingStylesSheet } from '../../../orca-upstream/mobile/src/onboarding/mobile-onboarding-styles'
import {
  saveDefaultSessionView,
  type MobileSessionView
} from '@orca-upstream-session-view-preferences'
import { setRemotePushEnabled } from '@orca-upstream-push-registration'
import { useMobileTranslation } from '../../../orca-upstream/mobile/src/i18n/use-mobile-translation'
import { useThemedStyles } from '../../../orca-upstream/mobile/src/theme/themed-styles'

export default function MobileOnboardingScreen() {
  const params = useLocalSearchParams<{
    hostId?: string | string[]
    steps?: string | string[]
  }>()
  const hostId = firstParam(params.hostId)
  const rawSteps = firstParam(params.steps)

  return (
    <MobileOnboardingFlow
      key={`${hostId ?? 'home'}:${rawSteps ?? 'all'}`}
      hostId={hostId}
      rawSteps={rawSteps}
    />
  )
}

function MobileOnboardingFlow({
  hostId,
  rawSteps
}: {
  hostId: string | undefined
  rawSteps: string | undefined
}) {
  const styles = useThemedStyles(mobileOnboardingStylesSheet)
  const t = useMobileTranslation()
  const router = useRouter()
  const steps = useMemo(() => parseMobileOnboardingSteps(rawSteps), [rawSteps])
  const [width, setWidth] = useState<number | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [busyChoice, setBusyChoice] = useState<MobileOnboardingBusyChoice>(null)
  const [error, setError] = useState<string | null>(null)
  const choiceInFlightRef = useRef(false)
  const slideProgress = useRef(new Animated.Value(0)).current
  const reducedMotionEnabled = useReduceMotion()

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => true)
      return () => subscription.remove()
    }, [])
  )

  const continueToApp = useCallback(() => {
    // Home may be waiting underneath; going back to it keeps its page, where a replace would load a second one.
    if (hostId) {
      router.replace(`/h/${hostId}`)
    } else {
      router.dismissTo('/')
    }
  }, [hostId, router])

  const advanceOrContinue = useCallback(() => {
    const nextIndex = activeIndex + 1
    if (nextIndex >= steps.length) {
      continueToApp()
      return
    }
    setActiveIndex(nextIndex)
    setError(null)
    Animated.timing(slideProgress, {
      toValue: nextIndex,
      duration: reducedMotionEnabled === true ? 0 : PUSH_SLIDE_MS,
      easing: Easing.bezier(...PUSH_CURVE),
      useNativeDriver: true
    }).start(() => {
      setBusyChoice(null)
      choiceInFlightRef.current = false
    })
  }, [activeIndex, continueToApp, reducedMotionEnabled, slideProgress, steps.length])

  const chooseSessionView = useCallback(
    async (view: MobileSessionView) => {
      if (choiceInFlightRef.current) {
        return
      }
      choiceInFlightRef.current = true
      setBusyChoice(view)
      setError(null)
      try {
        await saveDefaultSessionView(view)
        advanceOrContinue()
      } catch {
        setError(
          t('app.mobileOnboarding.saveChoiceFailed', 'Your choice could not be saved. Try again.')
        )
        setBusyChoice(null)
        choiceInFlightRef.current = false
      }
    },
    [advanceOrContinue, t]
  )

  const chooseNotifications = useCallback(
    async (choice: NotificationOnboardingChoice) => {
      if (choiceInFlightRef.current) {
        return
      }
      choiceInFlightRef.current = true
      setBusyChoice(choice)
      setError(null)
      try {
        const enabled = choice === 'enable' ? await ensureNotificationPermissions() : false
        await setRemotePushEnabled(enabled)
        advanceOrContinue()
      } catch {
        setError(
          t(
            'app.mobileOnboarding.notificationSettingsFailed',
            'Notification settings could not be updated. Try again.'
          )
        )
        setBusyChoice(null)
        choiceInFlightRef.current = false
      }
    },
    [advanceOrContinue, t]
  )

  const translateX = useMemo(
    () => Animated.multiply(slideProgress, -(width ?? 0)),
    [slideProgress, width]
  )
  const onViewportLayout = useCallback((event: LayoutChangeEvent) => {
    const measured = event.nativeEvent.layout.width
    if (measured > 0) {
      setWidth(measured)
    }
  }, [])

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.bar}>
        <View style={styles.brand}>
          <Image
            source={{ uri: ORCEA_BRAND.appIconUrl }}
            style={{ width: 24, height: 24, borderRadius: 6 }}
            resizeMode="cover"
            accessibilityLabel={ORCEA_BRAND.appName}
          />
          <Text style={styles.brandName}>{ORCEA_BRAND.appName}</Text>
        </View>
        {steps.length > 1 ? (
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('app.mobileOnboarding.progress', 'Onboarding progress')}
            accessibilityValue={{
              text: t('app.mobileOnboarding.stepProgress', 'Step {{step}} of {{total}}', {
                step: activeIndex + 1,
                total: steps.length
              })
            }}
            style={styles.progress}
          >
            {steps.map((step, index) => (
              <View
                key={step}
                style={[styles.progressDot, index === activeIndex && styles.progressDotActive]}
              />
            ))}
          </View>
        ) : null}
      </View>

      <View style={styles.carouselViewport} onLayout={onViewportLayout}>
        {width === null ? null : (
          <Animated.View
            style={[
              styles.carouselTrack,
              { width: width * steps.length, transform: [{ translateX }] }
            ]}
          >
            {steps.map((step, index) => (
              <MobileOnboardingPage
                key={step}
                step={step}
                width={width}
                active={index === activeIndex}
                busyChoice={busyChoice}
                error={error}
                notificationsBlocked={false}
                onOpenSettings={() => void Linking.openSettings()}
                onSessionChoice={(view) => void chooseSessionView(view)}
                onNotificationChoice={(choice) => void chooseNotifications(choice)}
              />
            ))}
          </Animated.View>
        )}
      </View>
    </SafeAreaView>
  )
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}
