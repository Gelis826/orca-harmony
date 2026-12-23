import React, { useEffect, useRef } from 'react'
import {
  Gesture,
  GestureDetector as UpstreamGestureDetector,
  GestureHandlerRootView
} from '../../../orca-upstream/mobile/web-entry/gesture-handler-page.mjs'
import {
  createCachedScrollableResolver,
  createVerticalDrawerTopDragGuard,
  flattenGestures,
  isLongPressScrollContainerGesture,
  isVerticalDrawerSimultaneousPan,
  resolveHarmonyDefaultTouchAction
} from './gesture-handler-touch-action'

export {
  createCachedScrollableResolver,
  createVerticalDrawerTopDragGuard,
  isLongPressScrollContainerGesture,
  isVerticalDrawerSimultaneousPan,
  resolveHarmonyDefaultTouchAction
}

const longPressStateByGesture = new WeakMap()

function getOrInstrumentLongPressState(gesture) {
  const list = flattenGestures(gesture)
  const states = []
  for (const g of list) {
    if (
      g?.handlerName !== 'PanGestureHandler' ||
      typeof g?.config?.activateAfterLongPress !== 'number' ||
      g.config.activateAfterLongPress <= 0 ||
      !g.handlers
    ) {
      continue
    }
    let state = longPressStateByGesture.get(g)
    if (!state) {
      state = { active: false }
      longPressStateByGesture.set(g, state)
      const origStart = g.handlers.onStart
      g.handlers.onStart = (...args) => {
        state.active = true
        return origStart?.(...args)
      }
      const origFinalize = g.handlers.onFinalize
      g.handlers.onFinalize = (...args) => {
        state.active = false
        return origFinalize?.(...args)
      }
    }
    states.push(state)
  }
  return states
}

function resolveRealDomNode(wrapper) {
  let el = wrapper
  while (
    el &&
    typeof HTMLElement !== 'undefined' &&
    el instanceof HTMLElement &&
    el.style.display === 'contents' &&
    el.firstElementChild instanceof HTMLElement
  ) {
    el = el.firstElementChild
  }
  return el
}

function isScrollableYElement(el) {
  if (!el || typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) {
    return false
  }
  if (el.scrollTop > 0) {
    return true
  }
  const inline = el.style?.overflowY
  if (inline === 'auto' || inline === 'scroll') {
    return true
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const ov = window.getComputedStyle(el).overflowY
      return ov === 'auto' || ov === 'scroll'
    } catch {
      return false
    }
  }
  return false
}

const scrollableResolver = createCachedScrollableResolver(isScrollableYElement)

function findScrollableInsideRoot(root, target) {
  return scrollableResolver.resolve(root, target)
}

export function GestureDetector(props) {
  const resolvedTouchAction = resolveHarmonyDefaultTouchAction(
    props.gesture,
    props.children,
    props.touchAction
  )
  const needsLongPressLock =
    props.touchAction === undefined &&
    isLongPressScrollContainerGesture(props.gesture, props.children)
  const needsDrawerTopDragGuard =
    props.touchAction === undefined &&
    isVerticalDrawerSimultaneousPan(props.gesture, props.children)

  const hostRef = useRef(null)
  const longPressStates = needsLongPressLock ? getOrInstrumentLongPressState(props.gesture) : null
  const longPressStatesRef = useRef(longPressStates)
  longPressStatesRef.current = longPressStates

  useEffect(() => {
    if (!needsLongPressLock && !needsDrawerTopDragGuard) {
      return
    }
    const targetNode = resolveRealDomNode(hostRef.current)
    if (!targetNode || typeof targetNode.addEventListener !== 'function') {
      return
    }

    if (needsLongPressLock) {
      // Keep non-passive listener strictly on long-press diff review containers where Blink
      // latches touchmove passiveness at touchstart (preventing range-selection regression).
      const onTouchMove = (event) => {
        const states = longPressStatesRef.current
        if (states && states.some((s) => s.active) && event.cancelable) {
          event.preventDefault()
        }
      }
      const clearActive = () => {
        const states = longPressStatesRef.current
        if (states) {
          for (const s of states) {
            s.active = false
          }
        }
      }
      targetNode.addEventListener('touchmove', onTouchMove, { passive: false })
      targetNode.addEventListener('touchend', clearActive, { passive: true })
      targetNode.addEventListener('touchcancel', clearActive, { passive: true })
      return () => {
        clearActive()
        targetNode.removeEventListener('touchmove', onTouchMove)
        targetNode.removeEventListener('touchend', clearActive)
        targetNode.removeEventListener('touchcancel', clearActive)
      }
    }

    // Boundary-toggle non-passive touchmove on vertical drawers/sheets: attach ONLY while the
    // cached scroller rests at scrollTop <= 0 so mid-drawer scrolling runs asynchronously on GPU.
    let nonPassiveAttached = false
    const guard = createVerticalDrawerTopDragGuard((touchTarget) =>
      findScrollableInsideRoot(targetNode, touchTarget)
    )
    const syncNonPassiveMove = (scroller) => {
      const shouldAttach = !scroller || scroller.scrollTop <= 0
      if (shouldAttach === nonPassiveAttached) {
        return
      }
      if (shouldAttach) {
        targetNode.addEventListener('touchmove', guard.onTouchMove, { passive: false })
        nonPassiveAttached = true
      } else {
        targetNode.removeEventListener('touchmove', guard.onTouchMove)
        nonPassiveAttached = false
      }
    }
    const handleTouchStart = (event) => {
      const scroller = findScrollableInsideRoot(targetNode, event.target)
      syncNonPassiveMove(scroller)
      guard.onTouchStart(event)
    }
    const handleTouchEnd = () => {
      guard.onTouchEnd()
      syncNonPassiveMove(findScrollableInsideRoot(targetNode, null))
    }
    const handleTouchCancel = () => {
      guard.onTouchCancel()
      syncNonPassiveMove(findScrollableInsideRoot(targetNode, null))
    }
    const handleScroll = (event) => {
      const scroller = findScrollableInsideRoot(targetNode, event.target)
      syncNonPassiveMove(scroller)
    }

    syncNonPassiveMove(findScrollableInsideRoot(targetNode, null))
    targetNode.addEventListener('touchstart', handleTouchStart, { passive: true })
    targetNode.addEventListener('touchend', handleTouchEnd, { passive: true })
    targetNode.addEventListener('touchcancel', handleTouchCancel, { passive: true })
    targetNode.addEventListener('scroll', handleScroll, { capture: true, passive: true })
    return () => {
      guard.onTouchCancel()
      if (nonPassiveAttached) {
        targetNode.removeEventListener('touchmove', guard.onTouchMove)
        nonPassiveAttached = false
      }
      scrollableResolver.invalidate(targetNode)
      targetNode.removeEventListener('touchstart', handleTouchStart)
      targetNode.removeEventListener('touchend', handleTouchEnd)
      targetNode.removeEventListener('touchcancel', handleTouchCancel)
      targetNode.removeEventListener('scroll', handleScroll, { capture: true })
    }
  }, [needsLongPressLock, needsDrawerTopDragGuard])

  const detectorElement =
    resolvedTouchAction !== props.touchAction
      ? React.createElement(UpstreamGestureDetector, {
          ...props,
          touchAction: resolvedTouchAction
        })
      : React.createElement(UpstreamGestureDetector, props)

  if (needsLongPressLock || needsDrawerTopDragGuard) {
    return React.createElement(
      'div',
      { ref: hostRef, style: { display: 'contents' } },
      detectorElement
    )
  }

  return detectorElement
}

export { Gesture, GestureHandlerRootView }
