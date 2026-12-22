import { useCallback } from 'react'
import {
  ImageActionRefusedError,
  type ImageAction,
  type ImageActionRefusal,
  type ImageActionsFor
} from '../../../orca-upstream/mobile/src/platform/image-actions/image-actions-contract'
import type { BridgeImageOperation as ImageOperation } from '../../../orca-upstream/mobile/src/mobile-web-shell/bridge/native-capabilities/bridge-image-verbs'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export { ImageActionRefusedError }
export type { ImageAction, ImageActionRefusal, ImageActionsFor, ImageOperation }

function parseDataUri(uri: string): { mimeType: string; base64: string } | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(uri)
  if (!match) return null
  return { mimeType: match[1]!, base64: match[2]! }
}

async function fetchUriToBase64(uri: string): Promise<{ mimeType: string; base64: string }> {
  const parsed = parseDataUri(uri)
  if (parsed) {
    return parsed
  }
  const response = await fetch(uri)
  if (!response.ok) {
    throw new Error(`Failed to fetch image (${response.status})`)
  }
  const mimeType = response.headers.get('content-type') || 'image/png'
  const buf = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < buf.length; i += chunkSize) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunkSize))
  }
  return { mimeType, base64: btoa(binary) }
}

function triggerBrowserDownload(base64: string, mimeType: string, fileName: string): void {
  if (typeof document === 'undefined') return
  const link = document.createElement('a')
  link.href = `data:${mimeType};base64,${base64}`
  link.download = fileName
  link.click()
}

export function useImageActions(): ImageActionsFor | null {
  return useCallback<ImageActionsFor>((uri: string) => {
    if (!uri || uri.startsWith('data:image/svg+xml')) {
      return null
    }
    return async (operation: ImageOperation) => {
      const { mimeType, base64 } = await fetchUriToBase64(uri)
      const ext = mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png'
      const fileName = `orca-image-${Date.now()}.${ext}`

      if (!isRunningInHarmonyOS()) {
        if (operation === 'save' || operation === 'share') {
          triggerBrowserDownload(base64, mimeType, fileName)
        }
        return
      }

      if (operation === 'copy') {
        const res = await invokeHarmonyAsync('clipboard.writeImage', { base64, mimeType })
        if (!res.ok) {
          throw new Error('Failed to copy image to HarmonyOS pasteboard')
        }
      } else if (operation === 'save') {
        const res = await invokeHarmonyAsync('media.saveImageToGallery', {
          base64,
          mimeType,
          fileName
        })
        if (!res.ok) {
          if (res.reason === 'photos-access-denied') {
            throw new ImageActionRefusedError(
              'photos-access-denied',
              'Allow photo library access to save images'
            )
          }
          throw new Error('Failed to save image to HarmonyOS Gallery')
        }
      } else if (operation === 'share') {
        const res = await invokeHarmonyAsync('media.shareFile', { base64, mimeType, fileName })
        if (!res.ok) {
          throw new Error('Failed to share image')
        }
      }
    }
  }, [])
}
