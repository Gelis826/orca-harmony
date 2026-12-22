import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import { registerVirtualFileBytes } from './expo-file-system'

export interface DocumentPickerOptions {
  type?: string | string[]
  multiple?: boolean
  copyToCacheDirectory?: boolean
}

export interface DocumentPickerAsset {
  uri: string
  name: string
  size?: number
  mimeType?: string
}

export interface DocumentPickerResult {
  canceled: boolean
  assets: DocumentPickerAsset[] | null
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

function pickDocumentsViaBrowserInput(
  options: DocumentPickerOptions
): Promise<DocumentPickerResult> {
  if (typeof document === 'undefined') {
    return Promise.resolve({ canceled: true, assets: null })
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (options.type) {
      input.accept = Array.isArray(options.type) ? options.type.join(',') : options.type
    }
    input.multiple = Boolean(options.multiple)
    input.style.display = 'none'
    document.body.appendChild(input)

    let settled = false
    const finish = (result: DocumentPickerResult) => {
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
      const assets: DocumentPickerAsset[] = []
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const uri = `file:///picked-docs/${Date.now()}-${encodeURIComponent(file.name)}`
        registerVirtualFileBytes(uri, bytes)
        assets.push({
          uri,
          name: file.name,
          size: bytes.byteLength,
          mimeType: file.type || 'application/octet-stream'
        })
      }
      finish({ canceled: false, assets })
    })
    input.click()
  })
}

export async function getDocumentAsync(
  options: DocumentPickerOptions = {}
): Promise<DocumentPickerResult> {
  if (isRunningInHarmonyOS()) {
    const mimeTypes = options.type
      ? Array.isArray(options.type)
        ? options.type
        : [options.type]
      : undefined
    const result = await invokeHarmonyAsync(
      'media.pickDocuments',
      {
        multiple: Boolean(options.multiple),
        mimeTypes
      },
      120_000
    )
    if (result.canceled || !result.assets.length) {
      return { canceled: true, assets: null }
    }
    const assets: DocumentPickerAsset[] = result.assets.map((asset) => {
      if (asset.base64) {
        registerVirtualFileBytes(asset.uri, base64ToBytes(asset.base64))
      }
      return {
        uri: asset.uri,
        name: asset.name,
        size: asset.size,
        mimeType: asset.mimeType
      }
    })
    return { canceled: false, assets }
  }
  return pickDocumentsViaBrowserInput(options)
}
