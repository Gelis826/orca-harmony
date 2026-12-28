import {
  downloadMobileFileMedia,
  MobileMediaHostOutdatedError,
  MobileMediaTooLargeError,
  type MobileMediaSink
} from '@orca-upstream-mobile-file-media-download'
import {
  createMobileChatAttachmentReader,
  TEXT_ATTACHMENT_HOST_UPDATE_ERROR
} from '@orca-upstream-mobile-chat-attachment-read'
import {
  attachmentBase64Ranges,
  AttachmentOverSizeLimitError,
  readAttachmentBase64InRanges
} from '@orca-upstream-attachment-paged-read'
import { scopeRpcClientToExecutionHost } from '@orca-upstream-execution-host-scoped-rpc'
import { invokeHarmonyAsync } from '../bridge/harmony-bridge-client'
import type { HarmonyStreamCommitAction } from '../bridge/harmony-bridge-protocol'
import { bytesToBase64 } from './expo-file-system'

// Safe ceiling for sending base64 payloads over ArkWeb JSBridge (legacy fallback path).
export const HARMONY_FILE_HANDOFF_MAX_BYTES = 24 * 1024 * 1024
// Streaming sandbox ceiling matching MediaBridge.MAX_SANDBOX_MEDIA_FILE_BYTES.
export const HARMONY_STREAM_HANDOFF_MAX_BYTES = 64 * 1024 * 1024
// Flush chunks around 512 KiB so JS heap never accumulates whole-file base64 strings.
export const HARMONY_STREAM_FLUSH_BYTES = 512 * 1024

export type HarmonyFileHandoffTarget =
  | { worktreeId: string; relativePath: string }
  | { attachmentPath: string }

export class HarmonyHandoffTooLargeError extends Error {
  constructor(maxMb: number) {
    super(`Files larger than ${maxMb} MB cannot be handed off on HarmonyOS`)
    this.name = 'HarmonyHandoffTooLargeError'
  }
}

export class HarmonyHandoffHostOutdatedError extends Error {
  constructor() {
    super('Update Orca where this workspace runs to open or share this file on mobile')
    this.name = 'HarmonyHandoffHostOutdatedError'
  }
}

export function extractSafeFileName(path: string, fallback = 'document'): string {
  const normalized = path.replace(/\\/g, '/')
  const segments = normalized.split('/').filter((s) => s.length > 0)
  const raw = segments.at(-1) ?? ''
  if (!raw || raw === '.' || raw === '..' || raw.includes('\0')) {
    return fallback
  }
  return raw
}

export function inferMimeTypeFromFileName(fileName: string, kindHint?: 'pdf' | 'office'): string {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.pdf')) return 'application/pdf'
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  }
  if (lower.endsWith('.doc')) return 'application/msword'
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel'
  if (lower.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  }
  if (lower.endsWith('.ppt')) return 'application/vnd.ms-powerpoint'
  if (lower.endsWith('.csv')) return 'text/csv'
  if (lower.endsWith('.txt') || lower.endsWith('.log') || lower.endsWith('.md')) return 'text/plain'
  if (lower.endsWith('.json')) return 'application/json'
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html'
  if (lower.endsWith('.xml')) return 'application/xml'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4'
  if (lower.endsWith('.mov')) return 'video/quicktime'
  if (lower.endsWith('.webm')) return 'video/webm'
  if (lower.endsWith('.zip')) return 'application/zip'
  if (kindHint === 'pdf') return 'application/pdf'
  return 'application/octet-stream'
}

export function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const chunk of chunks) {
    total += chunk.byteLength
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export async function downloadHostFileAsBase64(options: {
  client: unknown
  executionHost?: string
  target: HarmonyFileHandoffTarget
  signal: AbortSignal
  allowEmpty: boolean
  maxBytes?: number
  kindHint?: 'pdf' | 'office'
}): Promise<{ base64: string; fileName: string; mimeType: string }> {
  const maxBytes = options.maxBytes ?? HARMONY_FILE_HANDOFF_MAX_BYTES
  const maxMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)))
  const scopedClient =
    options.executionHost && options.executionHost.startsWith('runtime:')
      ? scopeRpcClientToExecutionHost(options.client, options.executionHost)
      : options.client

  const rawPath =
    'attachmentPath' in options.target ? options.target.attachmentPath : options.target.relativePath
  const fileName = extractSafeFileName(rawPath)
  const mimeType = inferMimeTypeFromFileName(fileName, options.kindHint)

  if ('attachmentPath' in options.target) {
    const read = createMobileChatAttachmentReader(scopedClient)
    try {
      const base64 = await readAttachmentBase64InRanges(
        (request) => read(request, options.signal),
        options.target.attachmentPath,
        maxBytes
      )
      if (base64 === null) {
        throw new HarmonyHandoffTooLargeError(maxMb)
      }
      if (options.signal.aborted) {
        throw new Error('File download cancelled')
      }
      return { base64, fileName, mimeType }
    } catch (error) {
      if (error instanceof HarmonyHandoffTooLargeError) {
        throw error
      }
      if (error instanceof Error && error.message === TEXT_ATTACHMENT_HOST_UPDATE_ERROR) {
        throw new HarmonyHandoffHostOutdatedError()
      }
      throw error
    }
  }

  const chunks: Uint8Array[] = []
  let mergedBase64 = ''
  const sink: MobileMediaSink = {
    append: (bytes: Uint8Array) => {
      chunks.push(bytes)
    },
    finish: () => {
      mergedBase64 = bytesToBase64(concatUint8Arrays(chunks))
      chunks.length = 0
      return 'memory://handoff'
    },
    dispose: () => {
      chunks.length = 0
    }
  }

  try {
    await downloadMobileFileMedia(
      scopedClient,
      {
        worktreeId: options.target.worktreeId,
        relativePath: options.target.relativePath
      },
      sink,
      options.signal,
      () => {},
      {
        allowEmpty: options.allowEmpty,
        maxBytes
      }
    )
  } catch (error) {
    if (error instanceof MobileMediaHostOutdatedError) {
      throw new HarmonyHandoffHostOutdatedError()
    }
    if (error instanceof MobileMediaTooLargeError) {
      throw new HarmonyHandoffTooLargeError(maxMb)
    }
    throw error
  }

  if (options.signal.aborted) {
    throw new Error('File download cancelled')
  }

  return { base64: mergedBase64, fileName, mimeType }
}

/**
 * Streams a desktop-hosted file directly into HarmonyOS cacheDir via chunked
 * `media.streamOpen` / `media.streamWrite` / `media.streamCommit` calls, avoiding
 * whole-file base64 aggregation inside the ArkWeb JS heap.
 */
export async function downloadAndHandoffHostFile(options: {
  client: unknown
  executionHost?: string
  target: HarmonyFileHandoffTarget
  action: HarmonyStreamCommitAction
  signal: AbortSignal
  allowEmpty: boolean
  maxBytes?: number
  kindHint?: 'pdf' | 'office'
}): Promise<{ ok: boolean; reason?: string; fileName: string; mimeType: string; bytesWritten: number }> {
  const maxBytes = options.maxBytes ?? HARMONY_STREAM_HANDOFF_MAX_BYTES
  const maxMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)))
  const scopedClient =
    options.executionHost && options.executionHost.startsWith('runtime:')
      ? scopeRpcClientToExecutionHost(options.client, options.executionHost)
      : options.client

  const rawPath =
    'attachmentPath' in options.target ? options.target.attachmentPath : options.target.relativePath
  const fileName = extractSafeFileName(rawPath)
  const mimeType = inferMimeTypeFromFileName(fileName, options.kindHint)

  let streamId: string | null = null
  let bytesWritten = 0
  let committed = false

  const abortRemoteStream = async (): Promise<void> => {
    if (!streamId || committed) {
      return
    }
    const id = streamId
    streamId = null
    await invokeHarmonyAsync('media.streamAbort', { streamId: id }, 10_000).catch(() => {})
  }

  try {
    const opened = await invokeHarmonyAsync(
      'media.streamOpen',
      { fileName, mimeType },
      15_000
    )
    streamId = opened.streamId
    if (options.signal.aborted) {
      throw new Error('File download cancelled')
    }

    const writeChunkBase64 = async (chunkBase64: string): Promise<void> => {
      if (!streamId) {
        throw new Error('Stream closed unexpectedly')
      }
      if (!chunkBase64) {
        return
      }
      const res = await invokeHarmonyAsync(
        'media.streamWrite',
        { streamId, chunkBase64 },
        30_000
      )
      bytesWritten = res.bytesWritten
    }

    if ('attachmentPath' in options.target) {
      const read = createMobileChatAttachmentReader(scopedClient)
      try {
        for await (const { base64 } of attachmentBase64Ranges(
          (request: Record<string, unknown>) => read(request, options.signal),
          options.target.attachmentPath,
          maxBytes
        )) {
          if (options.signal.aborted) {
            throw new Error('File download cancelled')
          }
          await writeChunkBase64(base64)
        }
      } catch (error) {
        if (error instanceof AttachmentOverSizeLimitError) {
          throw new HarmonyHandoffTooLargeError(maxMb)
        }
        if (error instanceof Error && error.message === TEXT_ATTACHMENT_HOST_UPDATE_ERROR) {
          throw new HarmonyHandoffHostOutdatedError()
        }
        throw error
      }
    } else {
      const pendingChunks: Uint8Array[] = []
      let pendingBytes = 0

      const flushPending = async (): Promise<void> => {
        if (pendingChunks.length === 0) {
          return
        }
        const merged =
          pendingChunks.length === 1 ? pendingChunks[0]! : concatUint8Arrays(pendingChunks)
        pendingChunks.length = 0
        pendingBytes = 0
        await writeChunkBase64(bytesToBase64(merged))
      }

      const sink: MobileMediaSink = {
        append: async (bytes: Uint8Array) => {
          if (bytes.byteLength === 0) {
            return
          }
          pendingChunks.push(bytes)
          pendingBytes += bytes.byteLength
          if (pendingBytes >= HARMONY_STREAM_FLUSH_BYTES) {
            await flushPending()
          }
        },
        finish: () => 'stream://pending',
        dispose: () => {
          pendingChunks.length = 0
          pendingBytes = 0
        }
      }

      try {
        await downloadMobileFileMedia(
          scopedClient,
          {
            worktreeId: options.target.worktreeId,
            relativePath: options.target.relativePath
          },
          sink,
          options.signal,
          () => {},
          {
            allowEmpty: options.allowEmpty,
            maxBytes
          }
        )
        if (options.signal.aborted) {
          throw new Error('File download cancelled')
        }
        await flushPending()
      } catch (error) {
        if (error instanceof MobileMediaHostOutdatedError) {
          throw new HarmonyHandoffHostOutdatedError()
        }
        if (error instanceof MobileMediaTooLargeError) {
          throw new HarmonyHandoffTooLargeError(maxMb)
        }
        throw error
      }
    }

    if (options.signal.aborted) {
      throw new Error('File download cancelled')
    }
    const activeId = streamId
    if (!activeId) {
      throw new Error('Stream closed before commit')
    }
    committed = true
    streamId = null
    const commitRes = await invokeHarmonyAsync(
      'media.streamCommit',
      { streamId: activeId, action: options.action },
      60_000
    )
    return {
      ok: commitRes.ok,
      reason: commitRes.reason,
      fileName,
      mimeType,
      bytesWritten
    }
  } catch (error) {
    await abortRemoteStream()
    throw error
  }
}
