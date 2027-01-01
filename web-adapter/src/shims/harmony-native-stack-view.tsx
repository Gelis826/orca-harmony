import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties
} from 'react'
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
import type {
  NativeStackDescriptorMap,
  NativeStackNavigationConfig,
  NativeStackViewEmit,
  NativeStackViewState
} from 'expo-router/build/react-navigation/native-stack/types'
import { useMobileColorScheme } from '../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme'
import { RouteBackActiveContext } from './harmony-route-shown'
import {
  clearStackPopTransition,
  markStackPopTransition
} from './harmony-stack-transition-state'

export const PUSH_DURATION_MS = 260
export const PUSH_EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
export const POP_DURATION_MS = 240
export const POP_EASING = 'cubic-bezier(0.2, 0.85, 0.25, 1)'
export const TRANSITION_SAFETY_BUFFER_MS = 180
export const POP_PREPAINT_BUFFER_MS = 32

const TRANSPARENT_PRESENTATIONS = new Set<string>([
  'transparentModal',
  'containedTransparentModal'
])

const SKIP_PRESENTATIONS = new Set<string>([
  'transparentModal',
  'containedTransparentModal',
  'modal'
])

export const PUSH_KEYFRAMES: Keyframe[] = [
  { transform: 'translate3d(100%, 0, 0)' },
  { transform: 'translate3d(0, 0, 0)' }
]

export const POP_KEYFRAMES: Keyframe[] = [
  { transform: 'translate3d(0, 0, 0)' },
  { transform: 'translate3d(100%, 0, 0)' }
]

export type StackRoute = NativeStackViewState['routes'][number]
export type StackDescriptor = NativeStackDescriptorMap[string]

export type CardPalette = {
  backgroundColor: string
  leftEdgeBorder: string
}

export function resolveStackCardPalette(scheme: 'light' | 'dark'): CardPalette {
  const docTheme =
    typeof document !== 'undefined' ? document.documentElement?.dataset?.theme : undefined
  const isDark = docTheme === 'dark' ? true : docTheme === 'light' ? false : scheme === 'dark'
  if (isDark) {
    return {
      backgroundColor: '#0a0a0a',
      leftEdgeBorder: '1px solid rgba(255, 255, 255, 0.08)'
    }
  }
  return {
    backgroundColor: '#ffffff',
    leftEdgeBorder: '1px solid rgba(0, 0, 0, 0.08)'
  }
}

export function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function shouldSkipStackTransition(params: {
  presentation?: string
  animation?: string
  prefersReducedMotion: boolean
}): boolean {
  if (params.prefersReducedMotion) {
    return true
  }
  if (params.animation === 'none') {
    return true
  }
  if (params.presentation != null && SKIP_PRESENTATIONS.has(params.presentation)) {
    return true
  }
  return false
}

export type ActiveStackTransition = {
  id: number
  kind: 'push' | 'pop'
  cardKey: string
  underKey: string
  leaving?: {
    route: StackRoute
    descriptor: StackDescriptor
    insertIndex: number
  }
}

type StackSnapshot = {
  activeRoutes: StackRoute[]
  activeKeysSignature: string
  activeDescriptors: Record<string, StackDescriptor>
  topKey: string | null
  index: number
}

export function classifyStackTransition(params: {
  prev: StackSnapshot
  next: StackSnapshot
  nextId: number
  prefersReducedMotion: boolean
}): ActiveStackTransition | null {
  const { prev, next, nextId, prefersReducedMotion } = params
  if (prev.activeRoutes.length === 0 || next.activeRoutes.length === 0) {
    return null
  }
  const prevTop = prev.activeRoutes[prev.activeRoutes.length - 1]
  const nextTop = next.activeRoutes[next.activeRoutes.length - 1]
  if (!prevTop || !nextTop || prevTop.key === nextTop.key) {
    return null
  }

  const prevKeys = new Set(prev.activeRoutes.map((route) => route.key))
  const nextKeys = new Set(next.activeRoutes.map((route) => route.key))

  // Push: stack grew, previous top stays alive underneath, new top wasn't previously active.
  if (
    next.activeRoutes.length > prev.activeRoutes.length &&
    nextKeys.has(prevTop.key) &&
    !prevKeys.has(nextTop.key)
  ) {
    const incomingDesc = next.activeDescriptors[nextTop.key]
    if (
      !incomingDesc ||
      shouldSkipStackTransition({
        presentation: incomingDesc.options.presentation,
        animation: incomingDesc.options.animation,
        prefersReducedMotion
      })
    ) {
      return null
    }
    return {
      id: nextId,
      kind: 'push',
      cardKey: nextTop.key,
      underKey: prevTop.key
    }
  }

  // Pop: stack shrank, previous top left the stack, new top was already alive underneath.
  if (
    next.activeRoutes.length < prev.activeRoutes.length &&
    !nextKeys.has(prevTop.key) &&
    prevKeys.has(nextTop.key)
  ) {
    const leavingDesc = prev.activeDescriptors[prevTop.key]
    if (
      !leavingDesc ||
      shouldSkipStackTransition({
        presentation: leavingDesc.options.presentation,
        animation: leavingDesc.options.animation,
        prefersReducedMotion
      })
    ) {
      return null
    }
    return {
      id: nextId,
      kind: 'pop',
      cardKey: prevTop.key,
      underKey: nextTop.key,
      leaving: {
        route: prevTop,
        descriptor: leavingDesc,
        insertIndex: prev.activeRoutes.length - 1
      }
    }
  }

  return null
}

function buildSnapshot(
  state: NativeStackViewState,
  descriptors: NativeStackDescriptorMap,
  isPreloaded: (key: string) => boolean
): StackSnapshot {
  const activeRoutes = state.routes.filter((route) => !isPreloaded(route.key))
  const activeDescriptors: Record<string, StackDescriptor> = {}
  for (const route of activeRoutes) {
    const desc = descriptors[route.key]
    if (desc) {
      activeDescriptors[route.key] = desc
    }
  }
  const topKey = activeRoutes.length > 0 ? activeRoutes[activeRoutes.length - 1].key : null
  return {
    activeRoutes,
    activeKeysSignature: activeRoutes.map((route) => route.key).join('\0'),
    activeDescriptors,
    topKey,
    index: state.index
  }
}

type TransitionState = {
  snapshot: StackSnapshot
  transition: ActiveStackTransition | null
  seq: number
}

type RenderEntry = {
  key: string
  route: StackRoute
  descriptor: StackDescriptor
  leaving: boolean
  isPreloaded: boolean
  isFocused: boolean
  activeIndex: number
}

type NativeStackViewProps = {
  state: NativeStackViewState
  descriptors: NativeStackDescriptorMap
  emit: NativeStackViewEmit
  isPreloaded: (key: string) => boolean
  isRemovalPrevented: (key: string) => boolean
  pop: (count: number, sourceRouteKey: string) => void
} & NativeStackNavigationConfig

function clearCardTransitionStyles(el: HTMLElement | null): void {
  if (!el?.style) {
    return
  }
  el.style.transform = ''
  el.style.willChange = ''
  el.style.borderLeft = ''
  el.style.visibility = ''
}

export function NativeStackView({
  state,
  descriptors,
  isPreloaded,
  isRemovalPrevented: _isRemovalPrevented
}: NativeStackViewProps) {
  const { buildHref } = useLinkBuilder()
  const colorScheme = useMobileColorScheme()
  const palette = resolveStackCardPalette(colorScheme)
  const paletteRef = useRef(palette)
  paletteRef.current = palette

  const currentSnapshot = buildSnapshot(state, descriptors, isPreloaded)

  const [transitionState, setTransitionState] = useState<TransitionState>(() => ({
    snapshot: currentSnapshot,
    transition: null,
    seq: 0
  }))

  // Adjust transition state synchronously before paint so Pop keeps the leaving card mounted
  // at its exact original key/position with zero 1-frame flash.
  if (
    currentSnapshot.activeKeysSignature !== transitionState.snapshot.activeKeysSignature ||
    currentSnapshot.index !== transitionState.snapshot.index
  ) {
    const nextSeq = transitionState.seq + 1
    const nextTransition = classifyStackTransition({
      prev: transitionState.snapshot,
      next: currentSnapshot,
      nextId: nextSeq,
      prefersReducedMotion: readPrefersReducedMotion()
    })
    setTransitionState({
      snapshot: currentSnapshot,
      transition: nextTransition,
      seq: nextSeq
    })
  }

  const activeTransition = transitionState.transition
  const cardRefs = useRef<Map<string, HTMLDivElement | null>>(new Map())
  const activeAnimRef = useRef<Animation | null>(null)

  const setCardRef = (key: string) => (node: HTMLDivElement | null) => {
    if (node) {
      cardRefs.current.set(key, node)
    } else {
      cardRefs.current.delete(key)
    }
  }

  // Run WAAPI single-layer opaque card slide inside useLayoutEffect so:
  // 1) Pop calls markStackPopTransition() BEFORE child MobileHomeTabBar's useEffect runs.
  // 2) Initial translate3d + opaque bg + 1px left edge are applied BEFORE the first paint.
  // 3) Double rAF lets first-frame layout/style commit & newly-visible under-layer paint cleanly
  //    behind the 100% opaque top card before composite-only transform sliding begins.
  useLayoutEffect(() => {
    if (!activeTransition) {
      return
    }
    const { id, kind, cardKey } = activeTransition
    const duration = kind === 'push' ? PUSH_DURATION_MS : POP_DURATION_MS
    const easing = kind === 'push' ? PUSH_EASING : POP_EASING
    const keyframes = kind === 'push' ? PUSH_KEYFRAMES : POP_KEYFRAMES

    if (kind === 'pop') {
      markStackPopTransition(POP_DURATION_MS + POP_PREPAINT_BUFFER_MS)
    } else {
      clearStackPopTransition()
    }

    const el = cardRefs.current.get(cardKey) ?? null
    if (!el || typeof el.animate !== 'function') {
      setTransitionState((prev) =>
        prev.transition?.id === id ? { ...prev, transition: null } : prev
      )
      return
    }

    const currentPalette = paletteRef.current
    el.style.opacity = '1'
    el.style.backgroundColor = currentPalette.backgroundColor
    el.style.boxSizing = 'border-box'
    el.style.borderLeft = currentPalette.leftEdgeBorder
    el.style.willChange = 'transform'
    el.style.transform = kind === 'push' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)'

    let cancelled = false
    let settled = false
    let raf1Id = 0
    let raf2Id = 0
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    let anim: Animation | null = null

    const finish = () => {
      if (settled || cancelled) {
        return
      }
      settled = true
      if (timeoutId !== null) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      if (activeAnimRef.current === anim) {
        activeAnimRef.current = null
      }
      if (kind === 'pop') {
        // Keep the exited card parked off-screen & hidden until React unmounts it to avoid
        // any 1-frame snap-back between anim.cancel() and the unmount commit.
        el.style.transform = 'translate3d(100%, 0, 0)'
        el.style.visibility = 'hidden'
        el.style.willChange = ''
        el.style.borderLeft = ''
      } else {
        clearCardTransitionStyles(el)
      }
      try {
        anim?.cancel()
      } catch {
        // Ignore animation cancel errors
      }
      setTransitionState((prev) =>
        prev.transition?.id === id ? { ...prev, transition: null } : prev
      )
    }

    const startAnimation = () => {
      if (cancelled || settled) {
        return
      }
      try {
        anim = el.animate(keyframes, {
          duration,
          easing,
          fill: 'forwards'
        })
        activeAnimRef.current = anim
        anim.onfinish = finish
        if (anim.finished && typeof anim.finished.then === 'function') {
          void anim.finished.then(finish, () => undefined)
        }
        timeoutId = setTimeout(finish, duration + TRANSITION_SAFETY_BUFFER_MS)
      } catch {
        finish()
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      raf1Id = requestAnimationFrame(() => {
        raf1Id = 0
        if (cancelled || settled) {
          return
        }
        raf2Id = requestAnimationFrame(() => {
          raf2Id = 0
          startAnimation()
        })
      })
    } else {
      startAnimation()
    }

    return () => {
      cancelled = true
      if (raf1Id && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf1Id)
        raf1Id = 0
      }
      if (raf2Id && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(raf2Id)
        raf2Id = 0
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      if (activeAnimRef.current === anim) {
        activeAnimRef.current = null
      }
      try {
        anim?.cancel()
      } catch {
        // Ignore animation cancel errors
      }
      clearCardTransitionStyles(el)
    }
  }, [activeTransition?.id])

  // Ensure any lingering animation is cancelled on unmount.
  useEffect(() => {
    return () => {
      try {
        activeAnimRef.current?.cancel()
      } catch {
        // Ignore cancel errors
      }
      activeAnimRef.current = null
    }
  }, [])

  const activeRoutes = currentSnapshot.activeRoutes
  const entries: RenderEntry[] = state.routes.map((route, i) => ({
    key: route.key,
    route,
    descriptor: descriptors[route.key],
    leaving: false,
    isPreloaded: isPreloaded(route.key),
    isFocused: state.index === i,
    activeIndex: activeRoutes.findIndex((activeRoute) => activeRoute.key === route.key)
  }))

  // Keep the leaving route mounted in-place at its original index with its stable React key.
  if (
    activeTransition?.kind === 'pop' &&
    activeTransition.leaving &&
    !entries.some((entry) => entry.key === activeTransition.leaving!.route.key)
  ) {
    const { route, descriptor, insertIndex } = activeTransition.leaving
    const safeIndex = Math.max(0, Math.min(insertIndex, entries.length))
    entries.splice(safeIndex, 0, {
      key: route.key,
      route,
      descriptor,
      leaving: true,
      isPreloaded: false,
      isFocused: false,
      activeIndex: -1
    })
  }

  return (
    <SafeAreaProviderCompat>
      <HeaderBackContext.Consumer>
        {(outerHeaderBack) => (
          <div data-testid="harmony-native-stack-container" style={containerStyle}>
            {entries.map((entry) => {
              const { route, descriptor, leaving, isFocused, activeIndex, isPreloaded: routeIsPreloaded } =
                entry
              const previousKey = activeIndex > 0 ? activeRoutes[activeIndex - 1]?.key : undefined
              const nextKey =
                activeIndex >= 0 ? activeRoutes[activeIndex + 1]?.key : undefined
              const previousDescriptor = previousKey ? descriptors[previousKey] : undefined
              const nextDescriptor = nextKey ? descriptors[nextKey] : undefined
              const { options, navigation, render } = descriptor
              const headerBack = previousDescriptor
                ? {
                    title: getHeaderTitle(
                      previousDescriptor.options,
                      previousDescriptor.route.name
                    ),
                    href: buildHref(
                      previousDescriptor.route.name,
                      previousDescriptor.route.params
                    )
                  }
                : outerHeaderBack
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
              const isTransparent =
                presentation != null && TRANSPARENT_PRESENTATIONS.has(presentation)
              const isSlidingCard = activeTransition?.cardKey === route.key
              const isUnderLayer = activeTransition?.underKey === route.key
              const isVisible =
                leaving ||
                ((isFocused ||
                  isUnderLayer ||
                  (nextPresentation != null &&
                    TRANSPARENT_PRESENTATIONS.has(nextPresentation))) &&
                  !routeIsPreloaded)

              const cardStyle: CSSProperties = {
                position: 'absolute',
                inset: 0,
                display: isVisible ? 'flex' : 'none',
                flexDirection: 'column',
                zIndex: isSlidingCard || leaving ? 2 : isUnderLayer ? 1 : isFocused ? 2 : 1,
                opacity: 1,
                pointerEvents: leaving ? 'none' : undefined,
                backgroundColor: isTransparent
                  ? 'transparent'
                  : isSlidingCard
                    ? palette.backgroundColor
                    : undefined,
                boxSizing: isSlidingCard ? 'border-box' : undefined,
                willChange: isSlidingCard ? 'transform' : undefined,
                borderLeft: isSlidingCard ? palette.leftEdgeBorder : undefined,
                transform:
                  isSlidingCard && activeTransition?.kind === 'push'
                    ? 'translate3d(100%, 0, 0)'
                    : undefined
              }

              return (
                <div
                  key={route.key}
                  ref={setCardRef(route.key)}
                  data-testid={`harmony-stack-card-${route.name}`}
                  style={cardStyle}
                >
                  <RouteBackActiveContext.Provider value={!leaving}>
                    <Screen
                      focused={isFocused}
                      route={route}
                      navigation={navigation}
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
                            {...rest}
                            back={headerBack}
                            title={getHeaderTitle(options, route.name)}
                            headerLeft={
                              typeof headerLeft === 'function'
                                ? ({ label, ...leftRest }) =>
                                    headerLeft({
                                      ...leftRest,
                                      label: headerBackTitle ?? label
                                    })
                                : headerLeft === undefined && canGoBack
                                  ? ({ tintColor, label, ...leftRest }) => (
                                      <HeaderBackButton
                                        {...leftRest}
                                        label={headerBackTitle ?? label}
                                        tintColor={tintColor}
                                        backImage={
                                          headerBackIcon !== undefined ||
                                          headerBackImageSource !== undefined
                                            ? () => (
                                                <Image
                                                  source={
                                                    headerBackIcon?.source ?? headerBackImageSource
                                                  }
                                                  resizeMode="contain"
                                                  tintColor={tintColor}
                                                  style={styles.backImage}
                                                />
                                              )
                                            : undefined
                                        }
                                        onPress={navigation.goBack}
                                      />
                                    )
                                  : headerLeft
                            }
                            headerTransparent={headerTransparent}
                          />
                        )
                      }
                      style={[
                        StyleSheet.absoluteFill,
                        isTransparent
                          ? { backgroundColor: 'transparent' }
                          : isSlidingCard
                            ? { backgroundColor: palette.backgroundColor }
                            : null
                      ]}
                    >
                      <HeaderBackContext.Provider value={headerBack}>
                        <AnimatedHeaderHeightProvider>
                          <View style={[styles.contentContainer, contentStyle]}>{render()}</View>
                        </AnimatedHeaderHeightProvider>
                      </HeaderBackContext.Provider>
                    </Screen>
                  </RouteBackActiveContext.Provider>
                </div>
              )
            })}
          </div>
        )}
      </HeaderBackContext.Consumer>
    </SafeAreaProviderCompat>
  )
}

function AnimatedHeaderHeightProvider({ children }: { children: React.ReactNode }) {
  const headerHeight = useHeaderHeight()
  const [animatedHeaderHeight] = useState(() => new Animated.Value(headerHeight))
  useEffect(() => {
    animatedHeaderHeight.setValue(headerHeight)
  }, [animatedHeaderHeight, headerHeight])
  return (
    <AnimatedHeaderHeightContext.Provider value={animatedHeaderHeight}>
      {children}
    </AnimatedHeaderHeightContext.Provider>
  )
}

const containerStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflow: 'clip'
}

const styles = StyleSheet.create({
  contentContainer: {
    flex: 1
  },
  backImage: {
    height: 24,
    width: 24,
    margin: 3
  }
})
