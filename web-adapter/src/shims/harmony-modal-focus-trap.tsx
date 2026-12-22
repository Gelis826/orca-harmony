import React, { useEffect, useRef, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

const FOCUSABLE_SELECTOR =
  'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

function focusQuietly(el: Element | null | undefined): boolean {
  if (!el || typeof (el as HTMLElement).focus !== 'function') {
    return false
  }
  try {
    ;(el as HTMLElement).focus({ preventScroll: true })
  } catch {
    try {
      ;(el as HTMLElement).focus()
    } catch {
      return false
    }
  }
  return typeof document !== 'undefined' && document.activeElement === el
}

/**
 * High-performance HarmonyOS replacement for `react-native-web/dist/exports/Modal/ModalFocusTrap`.
 *
 * Upstream `ModalFocusTrap` synchronously walks EVERY DOM node inside a Modal on mount and calls
 * `child.focus()` on non-focusable `<div>`/`<svg>` elements one by one (~50ms forced layout thrash
 * right during `BottomDrawer`'s opening animation).
 *
 * This replacement:
 * - Never brute-force focuses non-focusable DOM nodes on touch-driven Modal open.
 * - Keeps keyboard Tab focus trapped inside the active Modal using a single native `querySelectorAll`
 *   with `{ preventScroll: true }`.
 */
export default function HarmonyModalFocusTrap({
  active,
  children
}: {
  active?: boolean
  children?: ReactNode
}) {
  const trapElementRef = useRef<HTMLElement | null>(null)
  const trapInProgressRef = useRef(false)
  const lastFocusedRef = useRef<Element | null>(null)

  useEffect(() => {
    if (typeof document === 'undefined' || !active) {
      return
    }
    const trapFocus = () => {
      const root = trapElementRef.current
      if (!root || trapInProgressRef.current) {
        return
      }
      const activeEl = document.activeElement
      if (!activeEl || activeEl === document.body || root.contains(activeEl)) {
        lastFocusedRef.current = activeEl
        return
      }
      trapInProgressRef.current = true
      try {
        const focusables = root.querySelectorAll(FOCUSABLE_SELECTOR)
        if (focusables.length > 0) {
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (lastFocusedRef.current === first) {
            focusQuietly(last)
          } else {
            focusQuietly(first)
          }
        }
      } finally {
        trapInProgressRef.current = false
        lastFocusedRef.current = document.activeElement
      }
    }

    document.addEventListener('focus', trapFocus, true)
    return () => {
      document.removeEventListener('focus', trapFocus, true)
    }
  }, [active])

  useEffect(() => {
    if (typeof document === 'undefined') {
      return
    }
    const prevOutside = document.activeElement
    return () => {
      if (
        prevOutside &&
        prevOutside !== document.body &&
        document.contains(prevOutside) &&
        trapElementRef.current &&
        document.activeElement &&
        trapElementRef.current.contains(document.activeElement)
      ) {
        focusQuietly(prevOutside)
      }
    }
  }, [])

  return React.createElement(
    View,
    {
      ref: trapElementRef as never,
      style: styles.container
    },
    children
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1
  }
})
