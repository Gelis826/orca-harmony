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

const PUSH_DURATION_MS = 300
const POP_DURATION_MS = 260
const REDUCED_FADE_MS = 150
const SLIDE_EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const FADE_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)'
const UNDER_SHIFT_PCT = -30
const UNDER_DIM_OPACITY = 0.12
const LAZY_CONTENT_WAIT_CAP_MS = 1000
const SHIELD_TIMEOUT_MARGIN_MS = 180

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
  underKey: string | null
  keepVisibleKey: string | null
}

type LeavingSnapshot = {
  key: string
  isTransparent: boolean
  element: React.ReactElement
}

function shouldSkipAnimation(options: StackDescriptor['options'] | undefined): boolean {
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

function appendOverlay(parent: HTMLElement, style: Partial<CSSStyleDeclaration>): HTMLDivElement {
  const el = document.createElement('div')
  Object.assign(el.style, {
    position: 'absolute',
    inset: '0',
    ...style
  })
  parent.appendChild(el)
  return el
}

function clearMotionStyles(el: HTMLElement | null): void {
  if (!el) {
    return
  }
  el.style.removeProperty('will-change')
  el.style.removeProperty('transform')
  el.style.removeProperty('opacity')
}

function runSelfContainedStackTransition(args: {
  container: HTMLElement | null
  kind: TransitionKind
  moving: HTMLElement | null
  under: HTMLElement | null
  onDone: () => void
}): () => void {
  const { container, kind, moving, under: rawUnder, onDone } = args
  if (!moving || typeof moving.animate !== 'function') {
    onDone()
    return () => {}
  }

  const reduced = prefersReducedMotion()
  const isPush = kind === 'push'
  const under = reduced ? null : rawUnder
  const duration = reduced ? REDUCED_FADE_MS : isPush ? PUSH_DURATION_MS : POP_DURATION_MS
  const easing = reduced ? FADE_EASING : SLIDE_EASING

  const animations: Animation[] = []
  let dim: HTMLDivElement | null = null
  let shield: HTMLDivElement | null = null
  let observer: MutationObserver | null = null
  let waitCapTimer: ReturnType<typeof setTimeout> | null = null
  let hardTimeoutTimer: ReturnType<typeof setTimeout> | null = null
  let settled = false

  const cleanup = (notify: boolean) => {
    if (settled) {
      return
    }
    settled = true
    observer?.disconnect()
    observer = null
    if (waitCapTimer !== null) {
      clearTimeout(waitCapTimer)
      waitCapTimer = null
    }
    if (hardTimeoutTimer !== null) {
      clearTimeout(hardTimeoutTimer)
      hardTimeoutTimer = null
    }
    for (const anim of animations) {
      try {
        anim.cancel()
      } catch {
        // Ignore already-finished animations
      }
    }
    animations.length = 0
    dim?.remove()
    dim = null
    shield?.remove()
    shield = null
    clearMotionStyles(moving)
    clearMotionStyles(under)
    if (notify) {
      onDone()
    }
  }

  if (container) {
    shield = appendOverlay(container, {
      zIndex: '9999',
      background: 'transparent',
      pointerEvents: 'auto'
    })
  }

  moving.style.willChange = reduced ? 'opacity' : 'transform'
  const movingAnim = reduced
    ? moving.animate(
        [{ opacity: isPush ? 0 : 1 }, { opacity: isPush ? 1 : 0 }],
        { duration, easing, fill: 'forwards' }
      )
    : moving.animate(
        [
          { transform: isPush ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)' },
          { transform: isPush ? 'translate3d(0, 0, 0)' : 'translate3d(100%, 0, 0)' }
        ],
        { duration, easing, fill: 'forwards' }
      )
  animations.push(movingAnim)

  if (under && typeof under.animate === 'function') {
    under.style.willChange = 'transform'
    const underAnim = under.animate(
      [
        { transform: isPush ? 'translate3d(0, 0, 0)' : `translate3d(${UNDER_SHIFT_PCT}%, 0, 0)` },
        { transform: isPush ? `translate3d(${UNDER_SHIFT_PCT}%, 0, 0)` : 'translate3d(0, 0, 0)' }
      ],
      { duration, easing, fill: 'forwards' }
    )
    animations.push(underAnim)

    dim = appendOverlay(under, {
      background: `rgba(0, 0, 0, ${UNDER_DIM_OPACITY})`,
      pointerEvents: 'none',
      zIndex: '2'
    })
    dim.style.willChange = 'opacity'
    const dimAnim = dim.animate(
      [{ opacity: isPush ? 0 : 1 }, { opacity: isPush ? 1 : 0 }],
      { duration, easing, fill: 'forwards' }
    )
    animations.push(dimAnim)
  }

  movingAnim.onfinish = () => cleanup(true)
  movingAnim.oncancel = () => cleanup(false)

  const waitingForLazyContent = isPush && moving.childElementCount === 0
  if (waitingForLazyContent && typeof MutationObserver === 'function') {
    for (const anim of animations) {
      try {
        anim.pause()
      } catch {
        // Ignore pause errors
      }
    }
    const resume = () => {
      observer?.disconnect()
      observer = null
      if (waitCapTimer !== null) {
        clearTimeout(waitCapTimer)
        waitCapTimer = null
      }
      if (settled) {
        return
      }
      for (const anim of animations) {
        try {
          anim.play()
        } catch {
          // Ignore play errors
        }
      }
    }
    observer = new MutationObserver(resume)
    observer.observe(moving, { childList: true, subtree: true })
    waitCapTimer = setTimeout(resume, LAZY_CONTENT_WAIT_CAP_MS)
  }

  // Hard timeout guarantee: tapShield and leaving routes can never lock interactions.
  const hardTimeoutMs =
    (waitingForLazyContent ? LAZY_CONTENT_WAIT_CAP_MS : 0) + duration + SHIELD_TIMEOUT_MARGIN_MS
  hardTimeoutTimer = setTimeout(() => cleanup(true), hardTimeoutMs)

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

  const containerRef = React.useRef<HTMLElement | null>(null)
  const slotRefs = React.useRef<Map<string, HTMLElement>>(new Map())
  const cancelActiveRef = React.useRef<(() => void) | null>(null)
  const lastSnapshotsRef = React.useRef<Map<string, LeavingSnapshot>>(new Map())
  const lastOptionsRef = React.useRef<Map<string, StackDescriptor['options']>>(new Map())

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
  const [transition, setTransition] = React.useState<TransitionSpec | null>(null)
  const [leaving, setLeaving] = React.useState<LeavingSnapshot | null>(null)

  // Adjust transition & leaving state synchronously on stack changes so a popped route stays
  // mounted in-place (preserving scroll position & DOM) across its 260ms exit slide.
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
        !shouldSkipAnimation(currTopOptions)
      ) {
        setLeaving(null)
        setTransition({
          id: (transition?.id ?? 0) + 1,
          kind: 'push',
          movingKey: activeTopKey,
          underKey: prevTopKey,
          keepVisibleKey: prevTopKey
        })
      } else if (
        !prevTopStillPresent &&
        currTopWasPresent &&
        !shouldSkipAnimation(prevTopOptions)
      ) {
        const snapshot = lastSnapshotsRef.current.get(prevTopKey) ?? null
        if (snapshot) {
          setLeaving(snapshot)
          setTransition({
            id: (transition?.id ?? 0) + 1,
            kind: 'pop',
            movingKey: prevTopKey,
            underKey: activeTopKey,
            keepVisibleKey: null
          })
        } else {
          setLeaving(null)
          setTransition(null)
        }
      } else {
        setLeaving(null)
        setTransition(null)
      }
    }
  } else if (prevTrack.keys.join('|') !== activeKeysSignature) {
    setPrevTrack({ topKey: activeTopKey, keys: activeRoutes.map((route) => route.key) })
  }

  React.useLayoutEffect(() => {
    if (!transition) {
      return
    }
    cancelActiveRef.current?.()
    cancelActiveRef.current = null

    const movingEl = slotRefs.current.get(transition.movingKey) ?? null
    const underEl = transition.underKey ? (slotRefs.current.get(transition.underKey) ?? null) : null
    const activeId = transition.id

    const cancel = runSelfContainedStackTransition({
      container: containerRef.current,
      kind: transition.kind,
      moving: movingEl,
      under: underEl,
      onDone: () => {
        setTransition((curr) => (curr && curr.id === activeId ? null : curr))
        setLeaving((curr) =>
          transition.kind === 'pop' && curr && curr.key === transition.movingKey ? null : curr
        )
      }
    })
    cancelActiveRef.current = cancel
    return () => {
      cancel()
      if (cancelActiveRef.current === cancel) {
        cancelActiveRef.current = null
      }
    }
  }, [transition])

  // S2: Warm likeliest next-hop routes whenever resting on a new focused screen.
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
        lastOptionsRef.current.delete(key)
      }
    }
  }, [state.routes, leaving])

  const liveKeySet = new Set(state.routes.map((route) => route.key))
  const keepVisibleKey = transition?.keepVisibleKey ?? null

  const renderedLiveSlots = state.routes.map((route, i) => {
    const isFocused = state.index === i
    const activeIndex = activeRoutes.findIndex((activeRoute) => activeRoute.key === route.key)
    const previousKey = activeIndex > 0 ? activeRoutes[activeIndex - 1]?.key : undefined
    const nextKey = activeIndex >= 0 ? activeRoutes[activeIndex + 1]?.key : undefined
    const previousDescriptor = previousKey ? descriptors[previousKey] : undefined
    const nextDescriptor = nextKey ? descriptors[nextKey] : undefined
    const descriptor = descriptors[route.key]!
    const { options, navigation, render } = descriptor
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
      presentation != null && TRANSPARENT_PRESENTATIONS.has(presentation)
    const isDisplayed =
      (isFocused ||
        route.key === keepVisibleKey ||
        (nextPresentation != null && TRANSPARENT_PRESENTATIONS.has(nextPresentation))) &&
      !routeIsPreloaded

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

    const zIndex = isFocused ? (transition?.kind === 'push' ? 2 : 1) : 0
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
        aria-hidden={!isDisplayed ? true : undefined}
        style={[
          StyleSheet.absoluteFill,
          { display: isDisplayed ? 'flex' : 'none', zIndex },
          isTransparent ? styles.transparent : null
        ]}
      >
        <RouteShownContext.Provider value={parentRouteShown}>
          <RouteBackActiveContext.Provider value={parentRouteBackActive}>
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

  return (
    <SafeAreaProviderCompat>
      <View
        ref={(node: unknown) => {
          containerRef.current = node instanceof HTMLElement ? node : null
        }}
        style={styles.stackContainer}
      >
        {renderedLiveSlots}
      </View>
    </SafeAreaProviderCompat>
  )
}

const styles = StyleSheet.create({
  stackContainer: {
    flex: 1,
    overflow: 'hidden'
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
