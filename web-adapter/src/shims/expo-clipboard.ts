import { getNativeHarmonyBridge, invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export type ClipboardImage = {
  data: string
  size: { width: number; height: number }
}

function triggerCopySuccessHaptic(): void {
  const bridge = getNativeHarmonyBridge()
  if (!bridge) {
    return
  }
  setTimeout(() => {
    try {
      bridge.hapticsTrigger('lightImpact')
    } catch {
      // Best-effort copy confirmation haptic
    }
  }, 0)
}

export async function setStringAsync(text: string): Promise<boolean> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('clipboard.writeText', { text })
    if (res.ok) {
      triggerCopySuccessHaptic()
    }
    return res.ok
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall back to execCommand below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(textarea)
      return ok
    } catch {
      return false
    }
  }
  return false
}

export async function getStringAsync(): Promise<string> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('clipboard.readText', {})
    return res.text ?? ''
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    return await navigator.clipboard.readText()
  }
  return ''
}

export async function hasStringAsync(): Promise<boolean> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('clipboard.hasText', {})
    return res.hasText
  }
  try {
    const text = await getStringAsync()
    return text.length > 0
  } catch {
    return false
  }
}

export async function hasImageAsync(): Promise<boolean> {
  if (isRunningInHarmonyOS()) {
    const res = await invokeHarmonyAsync('clipboard.hasImage', {}).catch(() => ({ hasImage: false }))
    return Boolean(res.hasImage)
  }
  return false
}

export async function getImageAsync(_options?: { format?: string }): Promise<ClipboardImage | null> {
  if (isRunningInHarmonyOS()) {
    const img = await invokeHarmonyAsync('clipboard.readImage', {})
    if (!img || !img.base64) {
      return null
    }
    return {
      data: img.base64,
      size: { width: img.width, height: img.height }
    }
  }
  return null
}

export async function setImageAsync(base64Image: string): Promise<void> {
  if (isRunningInHarmonyOS()) {
    await invokeHarmonyAsync('clipboard.writeImage', { base64: base64Image })
  }
}
