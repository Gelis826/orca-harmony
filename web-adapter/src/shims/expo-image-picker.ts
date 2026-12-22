import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import { registerVirtualFileBytes } from './expo-file-system'

export enum UIImagePickerPreferredAssetRepresentationMode {
  Automatic = 'automatic',
  Current = 'current',
  Compatible = 'compatible'
}

export interface ImagePickerOptions {
  mediaTypes?: string[] | string
  base64?: boolean
  quality?: number
  allowsMultipleSelection?: boolean
  selectionLimit?: number
  orderedSelection?: boolean
  preferredAssetRepresentationMode?: UIImagePickerPreferredAssetRepresentationMode
}

export interface ImagePickerAsset {
  uri: string
  width: number
  height: number
  fileName?: string | null
  fileSize?: number
  mimeType?: string
  base64?: string | null
}

export interface ImagePickerResult {
  canceled: boolean
  assets: ImagePickerAsset[] | null
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function pickImagesViaBrowserInput(options: ImagePickerOptions): Promise<ImagePickerResult> {
  if (typeof document === 'undefined') {
    return Promise.resolve({ canceled: true, assets: null })
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = Boolean(options.allowsMultipleSelection)
    input.style.display = 'none'
    document.body.appendChild(input)

    let settled = false
    const finish = (result: ImagePickerResult) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(result)
    }

    input.addEventListener('cancel', () => finish({ canceled: true, assets: null }))
    input.addEventListener('change', async () => {
      const files = Array.from(input.files ?? [])
      if (files.length === 0) {
        finish({ canceled: true, assets: null })
        return
      }
      const limit = options.allowsMultipleSelection ? (options.selectionLimit ?? 10) : 1
      const assets: ImagePickerAsset[] = []
      for (const file of files.slice(0, limit)) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const uri = `file:///picked-images/${Date.now()}-${encodeURIComponent(file.name)}`
        registerVirtualFileBytes(uri, bytes)
        assets.push({
          uri,
          width: 0,
          height: 0,
          fileName: file.name,
          fileSize: bytes.byteLength,
          mimeType: file.type || 'image/jpeg'
        })
      }
      finish({ canceled: false, assets })
    })
    input.click()
  })
}

export async function requestMediaLibraryPermissionsAsync() {
  return { granted: true, canAskAgain: true, status: 'granted' as const }
}

export async function requestCameraPermissionsAsync() {
  return { granted: true, canAskAgain: true, status: 'granted' as const }
}

export async function launchImageLibraryAsync(
  options: ImagePickerOptions = {}
): Promise<ImagePickerResult> {
  if (isRunningInHarmonyOS()) {
    const result = await invokeHarmonyAsync(
      'media.pickImages',
      {
        multiple: Boolean(options.allowsMultipleSelection),
        maxSelectNumber: options.allowsMultipleSelection ? (options.selectionLimit ?? 10) : 1
      },
      120_000
    )
    if (result.canceled || !result.assets.length) {
      return { canceled: true, assets: null }
    }
    const assets: ImagePickerAsset[] = result.assets.map((asset) => {
      if (asset.base64) {
        registerVirtualFileBytes(asset.uri, base64ToBytes(asset.base64))
      }
      return {
        uri: asset.uri,
        width: asset.width ?? 0,
        height: asset.height ?? 0,
        fileName: asset.name,
        fileSize: asset.size,
        mimeType: asset.mimeType,
        base64: options.base64 ? (asset.base64 ?? null) : null
      }
    })
    return { canceled: false, assets }
  }
  return pickImagesViaBrowserInput(options)
}

export async function launchCameraAsync(
  options: ImagePickerOptions = {}
): Promise<ImagePickerResult> {
  return launchImageLibraryAsync({ ...options, allowsMultipleSelection: false })
}
