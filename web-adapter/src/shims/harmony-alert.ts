import { getHarmonyInitialState, subscribeHarmonyEvent } from '../bridge/harmony-bridge-client'
import { registerHarmonyBackHandler } from './harmony-back-claim'

export type AlertButtonStyle = 'default' | 'cancel' | 'destructive'

export interface AlertButton {
  text?: string
  onPress?: (value?: string) => void
  style?: AlertButtonStyle
  isPreferred?: boolean
}

export interface AlertOptions {
  cancelable?: boolean
  onDismiss?: () => void
  userInterfaceStyle?: 'unspecified' | 'light' | 'dark'
}

export interface QueuedAlertEntry {
  readonly id: number
  readonly title: string
  readonly message?: string
  readonly buttons: readonly AlertButton[]
  readonly cancelable: boolean
  readonly onDismiss?: () => void
  readonly userInterfaceStyle?: 'unspecified' | 'light' | 'dark'
}

interface AlertPalette {
  backdrop: string
  surface: string
  border: string
  separator: string
  title: string
  message: string
  defaultAction: string
  cancelAction: string
  destructiveAction: string
  pressedBg: string
  shadow: string
}

const DARK_PALETTE: AlertPalette = {
  backdrop: 'rgba(0, 0, 0, 0.56)',
  surface: '#262626',
  border: 'rgba(255, 255, 255, 0.12)',
  separator: 'rgba(255, 255, 255, 0.10)',
  title: '#fafafa',
  message: '#acacac',
  defaultAction: '#3276f2',
  cancelAction: '#acacac',
  destructiveAction: '#ff6568',
  pressedBg: 'rgba(255, 255, 255, 0.08)',
  shadow: '0 16px 40px rgba(0, 0, 0, 0.55)'
}

const LIGHT_PALETTE: AlertPalette = {
  backdrop: 'rgba(0, 0, 0, 0.36)',
  surface: '#ffffff',
  border: 'rgba(0, 0, 0, 0.08)',
  separator: 'rgba(0, 0, 0, 0.09)',
  title: '#171717',
  message: '#525252',
  defaultAction: '#2563eb',
  cancelAction: '#525252',
  destructiveAction: '#dc2626',
  pressedBg: 'rgba(0, 0, 0, 0.05)',
  shadow: '0 16px 40px rgba(0, 0, 0, 0.18)'
}

let nextAlertId = 1
let activeAlert: QueuedAlertEntry | null = null
const alertQueue: QueuedAlertEntry[] = []

let activeBackdropEl: HTMLDivElement | null = null
let activeBackUnregister: (() => void) | null = null
let activeKeydownCleanup: (() => void) | null = null
let activeSchemeUnsub: (() => void) | null = null

function resolveDefaultOkLabel(): string {
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    if (/^zh/i.test(document.documentElement.lang)) {
      return '确定'
    }
  }
  const primaryLocale = getHarmonyInitialState().locales?.[0]?.languageCode
  if (primaryLocale && /^zh/i.test(primaryLocale)) {
    return '确定'
  }
  return 'OK'
}

function resolveColorScheme(preferred?: 'unspecified' | 'light' | 'dark'): 'light' | 'dark' {
  if (preferred === 'light' || preferred === 'dark') {
    return preferred
  }
  if (typeof document !== 'undefined' && document.documentElement?.style?.colorScheme) {
    const scheme = document.documentElement.style.colorScheme
    if (scheme === 'light' || scheme === 'dark') {
      return scheme
    }
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light'
      }
      if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark'
      }
    } catch {
      // Ignore matchMedia errors
    }
  }
  return getHarmonyInitialState().colorScheme === 'light' ? 'light' : 'dark'
}

function paletteForScheme(scheme: 'light' | 'dark'): AlertPalette {
  return scheme === 'light' ? LIGHT_PALETTE : DARK_PALETTE
}

function normalizeButtons(buttons?: readonly AlertButton[]): readonly AlertButton[] {
  if (!Array.isArray(buttons) || buttons.length === 0) {
    return [{ text: resolveDefaultOkLabel(), style: 'default' }]
  }
  return buttons.map((btn) => ({
    text: btn.text && btn.text.length > 0 ? btn.text : resolveDefaultOkLabel(),
    onPress: btn.onPress,
    style: btn.style ?? 'default',
    isPreferred: btn.isPreferred
  }))
}

function teardownActivePresentation(): void {
  if (activeBackUnregister) {
    const unreg = activeBackUnregister
    activeBackUnregister = null
    unreg()
  }
  if (activeKeydownCleanup) {
    const cleanup = activeKeydownCleanup
    activeKeydownCleanup = null
    cleanup()
  }
  if (activeSchemeUnsub) {
    const unsub = activeSchemeUnsub
    activeSchemeUnsub = null
    unsub()
  }
  if (activeBackdropEl) {
    const el = activeBackdropEl
    activeBackdropEl = null
    el.remove()
  }
}

function finishActiveAlert(callback?: () => void): void {
  if (!activeAlert) {
    return
  }
  activeAlert = null
  teardownActivePresentation()

  try {
    callback?.()
  } finally {
    // Advance queue after callback completes (even if callback throws or enqueues another alert).
    if (!activeAlert && alertQueue.length > 0) {
      const next = alertQueue.shift()!
      presentAlert(next)
    }
  }
}

function pressButton(index: number): void {
  const current = activeAlert
  if (!current) {
    return
  }
  const btn = current.buttons[index]
  if (!btn) {
    return
  }
  finishActiveAlert(() => btn.onPress?.())
}

function dismissActiveAlertIfCancelable(): boolean {
  const current = activeAlert
  if (!current) {
    return false
  }
  if (!current.cancelable) {
    return true
  }
  const onDismiss = current.onDismiss
  finishActiveAlert(onDismiss)
  return true
}

function renderDomAlert(entry: QueuedAlertEntry, schemeOverride?: 'unspecified' | 'light' | 'dark'): void {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  const backdrop = document.createElement('div')
  backdrop.setAttribute('role', 'dialog')
  backdrop.setAttribute('aria-modal', 'true')
  backdrop.setAttribute('data-orca-harmony-alert', String(entry.id))
  if (entry.title) {
    backdrop.setAttribute('aria-label', entry.title)
  }

  Object.assign(backdrop.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483000',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    boxSizing: 'border-box',
    touchAction: 'manipulation',
    WebkitTapHighlightColor: 'transparent'
  })

  const card = document.createElement('div')
  Object.assign(card.style, {
    width: '100%',
    maxWidth: '320px',
    borderRadius: '16px',
    overflow: 'hidden',
    borderWidth: '1px',
    borderStyle: 'solid',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "HarmonyOS Sans", "PingFang SC", "Segoe UI", Roboto, sans-serif'
  })

  const body = document.createElement('div')
  Object.assign(body.style, {
    padding: '20px 20px 18px 20px',
    textAlign: 'center'
  })

  let titleEl: HTMLDivElement | null = null
  if (entry.title) {
    titleEl = document.createElement('div')
    titleEl.textContent = entry.title
    Object.assign(titleEl.style, {
      fontSize: '17px',
      fontWeight: '600',
      lineHeight: '22px',
      wordBreak: 'break-word'
    })
    body.appendChild(titleEl)
  }

  let messageEl: HTMLDivElement | null = null
  if (entry.message) {
    messageEl = document.createElement('div')
    messageEl.textContent = entry.message
    Object.assign(messageEl.style, {
      marginTop: entry.title ? '8px' : '0',
      fontSize: '14px',
      fontWeight: '400',
      lineHeight: '20px',
      whiteSpace: 'pre-line',
      wordBreak: 'break-word'
    })
    body.appendChild(messageEl)
  }

  card.appendChild(body)

  const stacked = entry.buttons.length > 2
  const actionsEl = document.createElement('div')
  Object.assign(actionsEl.style, {
    display: 'flex',
    flexDirection: stacked ? 'column' : 'row',
    borderTopWidth: '1px',
    borderTopStyle: 'solid'
  })

  const buttonEls: Array<{ el: HTMLButtonElement; style: AlertButtonStyle }> = []
  entry.buttons.forEach((btn, idx) => {
    const btnEl = document.createElement('button')
    btnEl.type = 'button'
    btnEl.textContent = btn.text ?? ''
    Object.assign(btnEl.style, {
      flex: stacked ? 'none' : '1 1 0%',
      minHeight: '46px',
      padding: '12px 14px',
      border: 'none',
      background: 'transparent',
      cursor: 'pointer',
      fontSize: '16px',
      lineHeight: '20px',
      fontWeight: btn.style === 'cancel' ? '500' : '600',
      fontFamily: 'inherit',
      touchAction: 'manipulation',
      WebkitTapHighlightColor: 'transparent',
      ...(idx > 0
        ? stacked
          ? { borderTopWidth: '1px', borderTopStyle: 'solid' }
          : { borderLeftWidth: '1px', borderLeftStyle: 'solid' }
        : {})
    })
    btnEl.addEventListener('click', (event) => {
      event.stopPropagation()
      pressButton(idx)
    })
    actionsEl.appendChild(btnEl)
    buttonEls.push({ el: btnEl, style: btn.style ?? 'default' })
  })

  card.appendChild(actionsEl)
  backdrop.appendChild(card)

  const applyTheme = (scheme: 'light' | 'dark') => {
    const p = paletteForScheme(scheme)
    backdrop.style.backgroundColor = p.backdrop
    card.style.backgroundColor = p.surface
    card.style.borderColor = p.border
    card.style.boxShadow = p.shadow
    if (titleEl) {
      titleEl.style.color = p.title
    }
    if (messageEl) {
      messageEl.style.color = p.message
    }
    actionsEl.style.borderTopColor = p.separator
    for (const item of buttonEls) {
      item.el.style.color =
        item.style === 'destructive'
          ? p.destructiveAction
          : item.style === 'cancel'
            ? p.cancelAction
            : p.defaultAction
      item.el.style.borderTopColor = p.separator
      item.el.style.borderLeftColor = p.separator
    }
  }

  applyTheme(resolveColorScheme(schemeOverride))

  if (!schemeOverride || schemeOverride === 'unspecified') {
    activeSchemeUnsub = subscribeHarmonyEvent('colorSchemeChange', ({ colorScheme }) => {
      applyTheme(colorScheme === 'light' ? 'light' : 'dark')
    })
  }

  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop && entry.cancelable) {
      dismissActiveAlertIfCancelable()
    }
  })

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      dismissActiveAlertIfCancelable()
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', onKeyDown, true)
    activeKeydownCleanup = () => window.removeEventListener('keydown', onKeyDown, true)
  }

  document.body.appendChild(backdrop)
  activeBackdropEl = backdrop
}

function presentAlert(entry: QueuedAlertEntry): void {
  activeAlert = entry
  // Claim HarmonyOS Back at 'top' priority so Back dismisses cancelable alerts (or blocks leaving for non-cancelable ones).
  activeBackUnregister = registerHarmonyBackHandler(() => dismissActiveAlertIfCancelable(), 'top')
  renderDomAlert(entry, entry.userInterfaceStyle)
}

/**
 * HarmonyOS shim for React Native's `Alert` (`react-native-web/dist/exports/Alert`).
 *
 * Replaces `react-native-web`'s no-op `Alert.alert` with a themed, accessible modal dialog
 * supporting arbitrary buttons, cancelable/onDismiss semantics, FIFO queueing, and HarmonyOS
 * hardware Back interception via `harmony-back-claim`.
 */
export const Alert = {
  alert(
    title: string,
    message?: string,
    buttons?: readonly AlertButton[],
    options?: AlertOptions
  ): void {
    const normalizedButtons = normalizeButtons(buttons)
    const cancelable =
      options?.cancelable ??
      (normalizedButtons.length <= 1 || normalizedButtons.some((btn) => btn.style === 'cancel'))

    const entry: QueuedAlertEntry = {
      id: nextAlertId++,
      title: title ?? '',
      message: message || undefined,
      buttons: normalizedButtons,
      cancelable,
      onDismiss: options?.onDismiss,
      userInterfaceStyle: options?.userInterfaceStyle
    }

    if (activeAlert !== null) {
      alertQueue.push(entry)
      return
    }
    presentAlert(entry)
  },

  prompt(
    title: string,
    message?: string,
    callbackOrButtons?: ((text: string) => void) | readonly AlertButton[]
  ): void {
    if (Array.isArray(callbackOrButtons)) {
      Alert.alert(title, message, callbackOrButtons)
    } else {
      Alert.alert(title, message)
    }
  }
}

export function __getActiveAlertForTests(): QueuedAlertEntry | null {
  return activeAlert
}

export function __getQueuedAlertCountForTests(): number {
  return alertQueue.length
}

export function __pressAlertButtonForTests(index: number): void {
  pressButton(index)
}

export function __dismissActiveAlertForTests(): boolean {
  return dismissActiveAlertIfCancelable()
}

export function __resetAlertsForTests(): void {
  alertQueue.length = 0
  activeAlert = null
  teardownActivePresentation()
}

export default Alert
