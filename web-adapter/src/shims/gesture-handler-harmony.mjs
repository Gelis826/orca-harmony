import React, { useEffect, useRef } from 'react'
import {
  Gesture,
  GestureDetector as UpstreamGestureDetector,
  GestureHandlerRootView
} from '../../../orca-upstream/mobile/web-entry/gesture-handler-page.mjs'
import {
  createVerticalDrawerTopDragGuard,
  flattenGestures,
  isLongPressScrollContainerGesture,
  isVerticalDrawerSimultaneousPan,
  resolveHarmonyDefaultTouchAction
} from './gesture-handler-touch-action'

export {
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

function findScrollableInsideRoot(root, target) {
  let cursor =
    target && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement ? target : null
  while (cursor && cursor !== root) {
    if (isScrollableYElement(cursor)) {
      return cursor
    }
    cursor = cursor.parentElement
  }
  if (isScrollableYElement(root)) {
    return root
  }
  if (root && typeof root.querySelectorAll === 'function') {
    const candidates = root.querySelectorAll('div')
    for (let i = 0; i < candidates.length; i += 1) {
      if (isScrollableYElement(candidates[i])) {
        return candidates[i]
      }
    }
  }
  return null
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

    const guard = createVerticalDrawerTopDragGuard((touchTarget) =>
      findScrollableInsideRoot(targetNode, touchTarget)
    )
    targetNode.addEventListener('touchstart', guard.onTouchStart, { passive: true })
    targetNode.addEventListener('touchmove', guard.onTouchMove, { passive: false })
    targetNode.addEventListener('touchend', guard.onTouchEnd, { passive: true })
    targetNode.addEventListener('touchcancel', guard.onTouchCancel, { passive: true })
    return () => {
      guard.onTouchCancel()
      targetNode.removeEventListener('touchstart', guard.onTouchStart)
      targetNode.removeEventListener('touchmove', guard.onTouchMove)
      targetNode.removeEventListener('touchend', guard.onTouchEnd)
      targetNode.removeEventListener('touchcancel', guard.onTouchCancel)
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
