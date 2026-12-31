import * as React from 'react'
import { Animated, Image, StyleSheet, View } from 'react-native'
import {
  getHeaderTitle,
  Header,
  HeaderBackButton,
  HeaderBackContext,
  SafeAreaProviderCompat,
  Screen,
  useHeaderHeight
} from 'expo-router/build/react-navigation/elements'
import { useLinkBuilder } from 'expo-router/build/react-navigation/native'
import { AnimatedHeaderHeightContext } from 'expo-router/build/react-navigation/native-stack/utils/useAnimatedHeaderHeight'
import { getPlatformHeaderTransparent } from 'expo-router/build/react-navigation/native-stack/views/headerAppearance'
import { scheduleNextRouteWarmup } from '../entry/boot-route-preload'
import { RouteBackActiveContext, RouteShownContext } from './harmony-route-shown'

const TRANSPARENT_PRESENTATIONS = new Set(['transparentModal', 'containedTransparentModal'])
const SKIPPED_PRESENTATIONS = new Set([
  'transparentModal',
  'containedTransparentModal',
  'modal'
])

export const STACK_PUSH_DURATION_MS = 200
export const STACK_POP_DURATION_MS = 180
export const STACK_REDUCED_FADE_MS = 100
export const STACK_PUSH_EASING = 'cubic-bezier(0.2, 0.85, 0.25, 1)'
export const STACK_POP_EASING = 'cubic-bezier(0.32, 0, 0.67, 0)'
export const STACK_REDUCED_EASING = 'ease-out'
export const STACK_PUSH_FROM_SHIFT_PCT = 24
export const STACK_PUSH_FROM_OPACITY = 0.72
export const STACK_POP_TO_SHIFT_PCT = 28
export const STACK_POP_TO_OPACITY = 0
const TIMEOUT_MARGIN_MS = 120

type StackRoute = {
  key: string
  name: string
  params?: Record<string, unknown>
}

type StackDescriptor = {
  route: StackRoute
  navigation: { goBack: () => void; [key: string]: unknown }
  options: Record<string, unknown> & {
    header?: (props: Record<string, unknown>) => React.ReactNode
    headerShown?: boolean
    headerBackIcon?: { source?: unknown }
    headerBackImageSource?: unknown
    headerLeft?: unknown
    headerTransparent?: boolean
    headerBackTitle?: string
    presentation?: string
    animation?: string
    contentStyle?: unknown
  }
  render: () => React.ReactNode
}

type NativeStackViewProps = {
  state: {
    index: number
    routes: StackRoute[]
  }
  descriptors: Record<string, StackDescriptor>
  isPreloaded: (key: string) => boolean
  isRemovalPrevented?: (key: string) => boolean
}

type TransitionKind = 'push' | 'pop'

type TransitionSpec = {
  id: number
  kind: TransitionKind
  movingKey: string
  keepVisibleKey: string | null
}

type LeavingSnapshot = {
  key: string
  isTransparent: boolean
  element: React.ReactElement
}

type MotionState = {
  transition: TransitionSpec
  leaving: LeavingSnapshot | null
}

export function shouldSkipStackAnimation(
  options: Pick<StackDescriptor['options'], 'presentation' | 'animation'> | undefined
): boolean {
  if (!options) {
    return false
  }
  if (typeof options.presentation === 'string' && SKIPPED_PRESENTATIONS.has(options.presentation)) {
    return true
  }
  if (options.animation === 'none') {
    return true
  }
  return false
}

function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
  } catch {
    return false
  }
}

function routeNameToPathname(route: StackRoute | undefined): string {
  if (!route) {
    return '/'
  }
  const clean = route.name.replace(/\/index$/, '').replace(/^index$/, '')
  return clean ? (clean.startsWith('/') ? clean : `/${clean}`) : '/'
}

function clearMotionStyles(el: HTMLElement | null): void {
  if (!el) {
    return
  }
  el.style.removeProperty('will-change')
  el.style.removeProperty('transform')
  el.style.removeProperty('opacity')
}

/**
 * Ultra-light single-layer WAAPI stack transition:
 * - Zero parallax under-layer, zero dim overlay, zero tapShield, zero MutationObserver wait.
 * - Immediately cleans up will-change/transform/opacity on finish, cancel, or safety timeout.
 */
export function runUltraLightStackTransition(args: {
  kind: TransitionKind
  moving: HTMLElement | null
  reducedMotion?: boolean
  onDone: () => void
}): () => void {
  const { kind, moving, onDone } = args
  if (!moving || typeof moving.animate !== 'function') {
    onDone()
    return () => {}
  }

  const reduced = args.reducedMotion ?? prefersReducedMotion()
  const isPush = kind === 'push'
  const duration = reduced
    ? STACK_REDUCED_FADE_MS
    : isPush
      ? STACK_PUSH_DURATION_MS
      : STACK_POP_DURATION_MS
  const easing = reduced
    ? STACK_REDUCED_EASING
    : isPush
      ? STACK_PUSH_EASING
      : STACK_POP_EASING

  let anim: Animation | null = null
  let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null
  let settled = false

  const cleanup = (notify: boolean) => {
    if (settled) {
      return
    }
    settled = true
    if (hardTimeoutTimer !== null) {
      clearTimeout(hardTimeoutTimer)
      hardTimeoutTimer = null
    }
    if (anim) {
      anim.onfinish = null
      anim.oncancel = null
      try {
        anim.cancel()
      } catch {
        // Ignore already-canceled animations
      }
      anim = null
    }
    clearMotionStyles(moving)
    if (notify) {
      onDone()
    }
  }

  moving.style.willChange = reduced ? 'opacity' : 'transform, opacity'
  const keyframes: Keyframe[] = reduced
    ? [{ opacity: isPush ? 0 : 1 }, { opacity: isPush ? 1 : 0 }]
    : isPush
      ? [
          {
            transform: `translate3d(${STACK_PUSH_FROM_SHIFT_PCT}%, 0, 0)`,
            opacity: STACK_PUSH_FROM_OPACITY
          },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 }
        ]
      : [
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          {
            transform: `translate3d(${STACK_POP_TO_SHIFT_PCT}%, 0, 0)`,
            opacity: STACK_POP_TO_OPACITY
          }
        ]

  anim = moving.animate(keyframes, { duration, easing, fill: 'none' })
  anim.onfinish = () => cleanup(true)
  anim.oncancel = () => cleanup(false)

  // Safety net if a backgrounded tab drops onfinish; guarantees leaving nodes always unmount.
  hardTimeoutTimer = setTimeout(() => cleanup(true), duration + TIMEOUT_MARGIN_MS)

  return () => cleanup(false)
}

function AnimatedHeaderHeightProvider({ children }: { children: React.ReactNode }) {
  const headerHeight = useHeaderHeight()
  const [animatedHeaderHeight] = React.useState(() => new Animated.Value(headerHeight))
  React.useEffect(() => {
    animatedHeaderHeight.setValue(headerHeight)
  }, [animatedHeaderHeight, headerHeight])
  return (
    <AnimatedHeaderHeightContext.Provider value={animatedHeaderHeight}>
      {children}
    </AnimatedHeaderHeightContext.Provider>
  )
}

export function NativeStackView({
  state,
  descriptors,
  isPreloaded
}: NativeStackViewProps) {
  const parentHeaderBack = React.use(HeaderBackContext)
  const parentRouteShown = React.useContext(RouteShownContext)
  const parentRouteBackActive = React.useContext(RouteBackActiveContext)
  const { buildHref } = useLinkBuilder()

  const slotRefs = React.useRef<Map<string, HTMLElement>>(new Map())
  const cancelActiveRef = React.useRef<(() => void) | null>(null)
  const lastSnapshotsRef = React.useRef<Map<string, LeavingSnapshot>>(new Map())
  const lastOptionsRef = React.useRef<Map<string, StackDescriptor['options']>>(new Map())
  const nextTransitionIdRef = React.useRef<number>(1)

  const activeRoutes = state.routes.filter((route) => !isPreloaded(route.key))
  const activeTopRoute =
    activeRoutes.find((route) => route.key === state.routes[state.index]?.key) ??
    activeRoutes[activeRoutes.length - 1]
  const activeTopKey = activeTopRoute?.key ?? null
  const activeKeysSignature = activeRoutes.map((route) => route.key).join('|')

  const [prevTrack, setPrevTrack] = React.useState<{
    topKey: string | null
    keys: string[]
  }>(() => ({
    topKey: activeTopKey,
    keys: activeRoutes.map((route) => route.key)
  }))
  const [motion, setMotion] = React.useState<MotionState | null>(null)

  // Synchronously adjust single-layer transition state on stack change so there is zero blank frame
  // on push and the popped route stays mounted only during its 180ms non-interactive exit slide.
  if (prevTrack.topKey !== activeTopKey) {
    const prevTopKey = prevTrack.topKey
    const prevKeys = prevTrack.keys
    const currKeys = activeRoutes.map((route) => route.key)
    const currTopOptions = activeTopKey ? descriptors[activeTopKey]?.options : undefined
    const prevTopOptions = prevTopKey ? lastOptionsRef.current.get(prevTopKey) : undefined
    const prevTopStillPresent = prevTopKey !== null && currKeys.includes(prevTopKey)
    const currTopWasPresent = activeTopKey !== null && prevKeys.includes(activeTopKey)

    setPrevTrack({ topKey: activeTopKey, keys: currKeys })

    if (prevTopKey !== null && activeTopKey !== null) {
      if (
        prevTopStillPresent &&
        !currTopWasPresent &&
        !shouldSkipStackAnimation(currTopOptions)
      ) {
        setMotion({
          transition: {
            id: nextTransitionIdRef.current++,
            kind: 'push',
            movingKey: activeTopKey,
            keepVisibleKey: prevTopKey
          },
          leaving: null
        })
      } else if (
        !prevTopStillPresent &&
        currTopWasPresent &&
        !shouldSkipStackAnimation(prevTopOptions)
      ) {
        const snapshot = lastSnapshotsRef.current.get(prevTopKey) ?? null
        if (snapshot) {
          setMotion({
            transition: {
              id: nextTransitionIdRef.current++,
              kind: 'pop',
              movingKey: prevTopKey,
              keepVisibleKey: null
            },
            leaving: snapshot
          })
        } else {
          setMotion(null)
        }
      } else {
        setMotion(null)
      }
    }
  } else if (prevTrack.keys.join('|') !== activeKeysSignature) {
    setPrevTrack({ topKey: activeTopKey, keys: activeRoutes.map((route) => route.key) })
  }

  const activeTransition = motion?.transition ?? null
  const leaving = motion?.leaving ?? null

  React.useLayoutEffect(() => {
    if (!activeTransition) {
      return
    }
    cancelActiveRef.current?.()
    cancelActiveRef.current = null

    const movingEl = slotRefs.current.get(activeTransition.movingKey) ?? null
    const activeId = activeTransition.id

    const cancel = runUltraLightStackTransition({
      kind: activeTransition.kind,
      moving: movingEl,
      onDone: () => {
        setMotion((curr) => (curr && curr.transition.id === activeId ? null : curr))
      }
    })
    cancelActiveRef.current = cancel
    return () => {
      cancel()
      if (cancelActiveRef.current === cancel) {
        cancelActiveRef.current = null
      }
    }
  }, [activeTransition])

  // Gentle S2: warm likeliest next-hop routes only after 2s idle on the focused route.
  const activeRoutePathname = routeNameToPathname(activeTopRoute)
  React.useEffect(() => {
    if (!activeTopRoute) {
      return
    }
    const locPath =
      typeof window !== 'undefined' && window.location?.pathname
        ? window.location.pathname
        : activeRoutePathname
    return scheduleNextRouteWarmup(locPath)
  }, [activeTopKey, activeRoutePathname])

  // Prune stale cached snapshots for popped routes that are no longer animating out.
  React.useEffect(() => {
    const liveKeys = new Set(state.routes.map((route) => route.key))
    if (leaving) {
      liveKeys.add(leaving.key)
    }
    for (const key of lastSnapshotsRef.current.keys()) {
      if (!liveKeys.has(key)) {
        lastSnapshotsRef.current.delete(key)
      }
    }
    for (const key of lastOptionsRef.current.keys()) {
      if (!liveKeys.has(key)) {
        lastOptionsRef.current.delete(key)
      }
    }
  }, [state.routes, leaving])

  const liveKeySet = new Set(state.routes.map((route) => route.key))

  const renderedLiveSlots = state.routes.map((route, i) => {
    const isFocused = state.index === i
    const activeIndex = activeRoutes.findIndex((activeRoute) => activeRoute.key === route.key)
    const previousKey = activeIndex > 0 ? activeRoutes[activeIndex - 1]?.key : undefined
    const nextKey = activeIndex >= 0 ? activeRoutes[activeIndex + 1]?.key : undefined
    const previousDescriptor = previousKey ? descriptors[previousKey] : undefined
    const nextDescriptor = nextKey ? descriptors[nextKey] : undefined
    const { options, navigation, render } = descriptors[route.key]
    const headerBack = previousDescriptor
      ? {
          title: getHeaderTitle(previousDescriptor.options as never, previousDescriptor.route.name),
          href: buildHref(previousDescriptor.route.name, previousDescriptor.route.params)
        }
      : parentHeaderBack
    const canGoBack = headerBack != null
    const {
      header,
      headerShown,
      headerBackIcon,
      headerBackImageSource,
      headerLeft,
      headerTransparent: headerTransparentOption,
      headerBackTitle,
      presentation,
      contentStyle,
      ...rest
    } = options
    const headerTransparent = getPlatformHeaderTransparent(headerTransparentOption)
    const nextPresentation = nextDescriptor?.options.presentation
    const routeIsPreloaded = isPreloaded(route.key)
    const isTransparent =
      typeof presentation === 'string' && TRANSPARENT_PRESENTATIONS.has(presentation)
    const isUnderTransparent =
      typeof nextPresentation === 'string' && TRANSPARENT_PRESENTATIONS.has(nextPresentation)
    const isKeepVisible = activeTransition?.keepVisibleKey === route.key
    const isDisplayed = (isFocused || isUnderTransparent || isKeepVisible) && !routeIsPreloaded

    const screenElement = (
      <Screen
        focused={isFocused}
        route={route as never}
        navigation={navigation as never}
        headerShown={headerShown}
        headerTransparent={headerTransparent}
        header={
          header !== undefined ? (
            header({
              back: headerBack,
              options,
              route,
              navigation
            })
          ) : (
            <Header
              {...(rest as Record<string, unknown>)}
              back={headerBack}
              title={getHeaderTitle(options as never, route.name)}
              headerLeft={
                (typeof headerLeft === 'function'
                  ? ({ label, ...leftRest }: { label?: string; [key: string]: unknown }) =>
                      (headerLeft as (props: Record<string, unknown>) => React.ReactNode)({
                        ...leftRest,
                        label: headerBackTitle ?? label
                      })
                  : headerLeft === undefined && canGoBack
                    ? ({
                        tintColor,
                        label,
                        ...backRest
                      }: {
                        tintColor?: unknown
                        label?: string
                        [key: string]: unknown
                      }) => (
                        <HeaderBackButton
                          {...(backRest as Record<string, unknown>)}
                          label={headerBackTitle ?? label}
                          tintColor={tintColor as never}
                          backImage={
                            headerBackIcon !== undefined || headerBackImageSource !== undefined
                              ? () => (
                                  <Image
                                    source={(headerBackIcon?.source ?? headerBackImageSource) as never}
                                    resizeMode="contain"
                                    tintColor={tintColor as never}
                                    style={styles.backImage}
                                  />
                                )
                              : undefined
                          }
                          onPress={navigation.goBack}
                        />
                      )
                    : headerLeft) as never
              }
              headerTransparent={headerTransparent}
            />
          )
        }
        style={[styles.screenInner, isTransparent ? styles.transparent : null]}
      >
        <HeaderBackContext.Provider value={headerBack}>
          <AnimatedHeaderHeightProvider>
            <View style={[styles.contentContainer, contentStyle as never]}>{render()}</View>
          </AnimatedHeaderHeightProvider>
        </HeaderBackContext.Provider>
      </Screen>
    )

    lastOptionsRef.current.set(route.key, options)
    if (isFocused) {
      lastSnapshotsRef.current.set(route.key, {
        key: route.key,
        isTransparent,
        element: screenElement
      })
    }

    const zIndex = isFocused ? (activeTransition?.kind === 'push' ? 2 : 1) : isKeepVisible ? 1 : 0
    return (
      <View
        key={route.key}
        ref={(node: unknown) => {
          if (node instanceof HTMLElement) {
            slotRefs.current.set(route.key, node)
          } else {
            slotRefs.current.delete(route.key)
          }
        }}
        pointerEvents={isKeepVisible ? 'none' : undefined}
        aria-hidden={!isDisplayed ? true : undefined}
        style={[
          StyleSheet.absoluteFill,
          { display: isDisplayed ? 'flex' : 'none', zIndex },
          isTransparent ? styles.transparent : null
        ]}
      >
        <RouteShownContext.Provider value={isKeepVisible ? false : parentRouteShown}>
          <RouteBackActiveContext.Provider value={isKeepVisible ? false : parentRouteBackActive}>
            {screenElement}
          </RouteBackActiveContext.Provider>
        </RouteShownContext.Provider>
      </View>
    )
  })

  if (leaving && !liveKeySet.has(leaving.key)) {
    renderedLiveSlots.push(
      <View
        key={leaving.key}
        ref={(node: unknown) => {
          if (node instanceof HTMLElement) {
            slotRefs.current.set(leaving.key, node)
          } else {
            slotRefs.current.delete(leaving.key)
          }
        }}
        pointerEvents="none"
        aria-hidden={true}
        style={[
          StyleSheet.absoluteFill,
          { display: 'flex', zIndex: 2 },
          leaving.isTransparent ? styles.transparent : null
        ]}
      >
        <RouteShownContext.Provider value={false}>
          <RouteBackActiveContext.Provider value={false}>
            {leaving.element}
          </RouteBackActiveContext.Provider>
        </RouteShownContext.Provider>
      </View>
    )
  }

  // Intentionally omit `overflow: 'hidden'` so ArkWeb avoids an extra fullscreen clipping layer.
  return (
    <SafeAreaProviderCompat>
      <View style={styles.stackContainer}>{renderedLiveSlots}</View>
    </SafeAreaProviderCompat>
  )
}

const styles = StyleSheet.create({
  stackContainer: {
    flex: 1
  },
  screenInner: {
    flex: 1
  },
  transparent: {
    backgroundColor: 'transparent'
  },
  contentContainer: {
    flex: 1
  },
  backImage: {
    height: 24,
    width: 24,
    margin: 3
  }
})
