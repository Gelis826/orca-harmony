import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import type { HarmonyPickedMediaAsset } from '../bridge/harmony-bridge-protocol'
import {
  base64ToBytes,
  bytesToBase64,
  registerRemoteVirtualFile,
  registerVirtualFileBytes
} from './expo-file-system'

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

async function fetchStreamedAssetBase64(uri: string): Promise<string | null> {
  try {
    const res = await fetch(uri)
    if (!res.ok) {
      return null
    }
    return bytesToBase64(new Uint8Array(await res.arrayBuffer()))
  } catch {
    return null
  }
}

async function mapHarmonyMediaAssets(
  nativeAssets: HarmonyPickedMediaAsset[],
  includeBase64: boolean
): Promise<ImagePickerAsset[]> {
  const mapped: ImagePickerAsset[] = []
  for (const asset of nativeAssets) {
    if (asset.base64) {
      registerVirtualFileBytes(asset.uri, base64ToBytes(asset.base64))
    } else {
      registerRemoteVirtualFile(asset.uri, {
        size: asset.size,
        mimeType: asset.mimeType
      })
    }
    let b64: string | null = null
    if (includeBase64) {
      b64 = asset.base64 || (await fetchStreamedAssetBase64(asset.uri))
    }
    mapped.push({
      uri: asset.uri,
      width: asset.width ?? 0,
      height: asset.height ?? 0,
      fileName: asset.name,
      fileSize: asset.size,
      mimeType: asset.mimeType,
      base64: b64
    })
  }
  return mapped
}

function pickImagesViaBrowserInput(
  options: ImagePickerOptions,
  captureCamera = false
): Promise<ImagePickerResult> {
  if (typeof document === 'undefined') {
    return Promise.resolve({ canceled: true, assets: null })
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = !captureCamera && Boolean(options.allowsMultipleSelection)
    if (captureCamera) {
      input.setAttribute('capture', 'environment')
    }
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
      const limit = !captureCamera && options.allowsMultipleSelection ? (options.selectionLimit ?? 10) : 1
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
          mimeType: file.type || 'image/jpeg',
          base64: options.base64 ? bytesToBase64(bytes) : null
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
    const assets = await mapHarmonyMediaAssets(result.assets, Boolean(options.base64))
    return { canceled: false, assets }
  }
  return pickImagesViaBrowserInput(options, false)
}

export async function launchCameraAsync(
  options: ImagePickerOptions = {}
): Promise<ImagePickerResult> {
  if (isRunningInHarmonyOS()) {
    const result = await invokeHarmonyAsync('media.takePhoto', {}, 120_000)
    if (result.canceled || !result.assets.length) {
      if (result.reason === 'no-camera' || result.reason === 'failed') {
        throw new Error(
          result.errorMessage ||
            (result.reason === 'no-camera'
              ? '当前设备未检测到可用摄像头'
              : '无法启动系统相机')
        )
      }
      return { canceled: true, assets: null }
    }
    const assets = await mapHarmonyMediaAssets(result.assets, Boolean(options.base64))
    return { canceled: false, assets }
  }
  return pickImagesViaBrowserInput({ ...options, allowsMultipleSelection: false }, true)
}
