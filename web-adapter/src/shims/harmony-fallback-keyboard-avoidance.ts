import { subscribeHarmonyEvent } from '../bridge/harmony-bridge-client'

const SELF_AVOIDING_SELECTOR = [
  '.orca-terminal-document-host',
  '[data-native-chat-prompt-editor="true"]',
  '[data-testid="native-chat-view"]',
  '[aria-modal="true"]',
  '[role="dialog"]',
  '[data-harmony-kav="true"]'
].join(', ')

const FULL_SCREEN_TEXTAREA_VIEWPORT_RATIO = 0.45
const FALLBACK_PAGE_CONTAINER_VIEWPORT_RATIO = 0.6

function isEditableElement(el: Element | null): el is HTMLElement {
  if (!el || typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) {
    return false
  }
  const tag = el.tagName
  if (tag === 'TEXTAREA') {
    return true
  }
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase() ?? 'text'
    return ![
      'button',
      'submit',
      'reset',
      'checkbox',
      'radio',
      'file',
      'hidden',
      'range',
      'color'
    ].includes(type)
  }
  return el.isContentEditable
}

function readComputedStyleSafe(el: HTMLElement): CSSStyleDeclaration | null {
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      return window.getComputedStyle(el)
    } catch {
      // Ignore synthetic elements in tests
    }
  }
  return null
}

function isScrollableVertically(el: HTMLElement): boolean {
  const computed = readComputedStyleSafe(el)
  if (computed) {
    const overflowY = computed.overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return true
    }
  }
  const inlineOverflow = el.style?.overflowY
  return inlineOverflow === 'auto' || inlineOverflow === 'scroll'
}

function isHorizontalFlexContainer(el: HTMLElement): boolean {
  const computed = readComputedStyleSafe(el)
  const display = computed?.display || el.style?.display || ''
  const flexDirection = computed?.flexDirection || el.style?.flexDirection || ''
  if (display.includes('flex') && (flexDirection === 'row' || flexDirection === 'row-reverse')) {
    return true
  }
  return flexDirection === 'row' || flexDirection === 'row-reverse'
}

function currentViewportHeight(): number {
  if (typeof window !== 'undefined' && typeof window.innerHeight === 'number' && window.innerHeight > 0) {
    return window.innerHeight
  }
  return 844
}

function findScrollableVerticalAncestor(active: HTMLElement): HTMLElement | null {
  let cursor: HTMLElement | null = active.parentElement
  while (
    cursor &&
    (typeof document === 'undefined' ||
      (cursor !== document.body && cursor !== document.documentElement))
  ) {
    if (isScrollableVertically(cursor)) {
      return cursor
    }
    cursor = cursor.parentElement
  }
  return null
}

function isLargeSelfScrollingTextarea(active: HTMLElement): boolean {
  if (active.tagName !== 'TEXTAREA') {
    return false
  }
  const viewportHeight = currentViewportHeight()
  const threshold = viewportHeight * FULL_SCREEN_TEXTAREA_VIEWPORT_RATIO
  if (typeof active.getBoundingClientRect === 'function') {
    try {
      const rect = active.getBoundingClientRect()
      if (rect.height > 0) {
        return rect.height >= threshold
      }
    } catch {
      // Fall back to inline/synthetic style inspection
    }
  }
  const explicitHeight = Number.parseFloat(active.style?.height || '')
  if (Number.isFinite(explicitHeight) && explicitHeight > 0) {
    return explicitHeight >= threshold
  }
  const explicitMaxHeight = Number.parseFloat(active.style?.maxHeight || '')
  if (Number.isFinite(explicitMaxHeight) && explicitMaxHeight > 0) {
    return explicitMaxHeight >= threshold
  }
  return true
}

function findSafePageContainer(active: HTMLElement): HTMLElement | null {
  const viewportHeight = currentViewportHeight()
  const minPageHeight = viewportHeight * FALLBACK_PAGE_CONTAINER_VIEWPORT_RATIO
  let cursor: HTMLElement | null = active.parentElement
  while (
    cursor &&
    (typeof document === 'undefined' ||
      (cursor !== document.body && cursor !== document.documentElement))
  ) {
    if (!isHorizontalFlexContainer(cursor) && typeof cursor.getBoundingClientRect === 'function') {
      try {
        const rect = cursor.getBoundingClientRect()
        if (rect.height >= minPageHeight) {
          return cursor
        }
      } catch {
        // Ignore synthetic measurement errors
      }
    }
    cursor = cursor.parentElement
  }
  return null
}

export function isInsideSelfAvoidingContainer(active: HTMLElement): boolean {
  return Boolean(typeof active.closest === 'function' && active.closest(SELF_AVOIDING_SELECTOR))
}

export function findFallbackAvoidanceTarget(active: HTMLElement): HTMLElement | null {
  if (isInsideSelfAvoidingContainer(active)) {
    return null
  }
  const scrollableAncestor = findScrollableVerticalAncestor(active)
  if (scrollableAncestor) {
    return scrollableAncestor
  }
  // Only a full-screen / large self-scrolling multiline editor `<textarea>` (such as
  // `MobileFilePreviewEditableSource`, which has no outer `ScrollView`) should receive bottom
  // padding directly. Applying keyboard-height padding to fixed-height/form `<textarea>` controls
  // collapses their inner content box to 0px and hides typed text and caret.
  if (active.tagName === 'TEXTAREA') {
    return isLargeSelfScrollingTextarea(active) ? active : null
  }
  // Never stretch an immediate horizontal flex row container (`active.parentElement`); fall back
  // to a page-level vertical container when available, or rely on `scrollIntoView` alone.
  return findSafePageContainer(active)
}

/**
 * Global fallback keyboard avoidance for HarmonyOS (`KeyboardAvoidMode.NONE` + `OVERLAYS_CONTENT`).
 *
 * Upstream screens that expect Android `adjustResize` (such as `MobileFilePreviewEditableSource`
 * and inline form `<TextInput>`s) do not wrap themselves in `KeyboardAvoidingView` or subscribe
 * to `useKeyboardOcclusion()`. When the soft keyboard opens over such an input, this helper
 * temporarily pads the target scrollable container by the keyboard height and reveals the focused
 * field, restoring the exact original inline style on blur or keyboard close.
 */
export function startHarmonyFallbackKeyboardAvoidance(): () => void {
  if (typeof document === 'undefined') {
    return () => {}
  }

  let latestHeight = 0
  let paddedEl: HTMLElement | null = null
  let savedPaddingBottom = ''
  let savedBoxSizing = ''
  let focusOutTimer: ReturnType<typeof setTimeout> | null = null

  const clearFocusOutTimer = () => {
    if (focusOutTimer !== null) {
      clearTimeout(focusOutTimer)
      focusOutTimer = null
    }
  }

  const restore = () => {
    if (!paddedEl) {
      return
    }
    paddedEl.style.paddingBottom = savedPaddingBottom
    paddedEl.style.boxSizing = savedBoxSizing
    paddedEl = null
    savedPaddingBottom = ''
    savedBoxSizing = ''
  }

  const sync = () => {
    const height = Math.max(0, latestHeight)
    const active = document.activeElement
    if (height <= 0 || !isEditableElement(active) || isInsideSelfAvoidingContainer(active)) {
      restore()
      return
    }
    const target = findFallbackAvoidanceTarget(active)
    if (!target) {
      restore()
      if (typeof active.scrollIntoView === 'function') {
        try {
          active.scrollIntoView({ block: 'nearest' })
        } catch {
          // Ignore older signature issues
        }
      }
      return
    }
    if (paddedEl !== target) {
      restore()
      paddedEl = target
      savedPaddingBottom = target.style.paddingBottom
      savedBoxSizing = target.style.boxSizing
    }
    const basePx = Number.parseFloat(savedPaddingBottom || '0') || 0
    target.style.boxSizing = 'border-box'
    target.style.paddingBottom = `${Math.max(basePx, height + 16)}px`
    if (typeof active.scrollIntoView === 'function') {
      try {
        active.scrollIntoView({ block: 'nearest' })
      } catch {
        // Ignore older signature issues
      }
    }
  }

  const unsubKeyboard = subscribeHarmonyEvent('keyboardHeightChange', ({ height }) => {
    latestHeight = Math.max(0, height)
    sync()
  })

  const onFocusIn = () => {
    clearFocusOutTimer()
    if (latestHeight > 0) {
      sync()
    }
  }
  const onFocusOut = () => {
    clearFocusOutTimer()
    focusOutTimer = setTimeout(() => {
      focusOutTimer = null
      sync()
    }, 0)
  }

  document.addEventListener('focusin', onFocusIn, true)
  document.addEventListener('focusout', onFocusOut, true)

  return () => {
    clearFocusOutTimer()
    restore()
    unsubKeyboard()
    document.removeEventListener('focusin', onFocusIn, true)
    document.removeEventListener('focusout', onFocusOut, true)
  }
}
