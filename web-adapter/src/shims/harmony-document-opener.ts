import { useEffect, useMemo, useRef } from 'react'
import { useGlobalSearchParams } from 'expo-router'
import { useHostClient } from '@orca-upstream-host-client-hooks'
import { useWorkspaceExecutionHost } from '@orca-upstream-workspace-execution-host'
import {
  DocumentHostOutdatedError,
  DocumentOpenRefusedError,
  type DocumentKind,
  type DocumentOpener
} from '../../../orca-upstream/mobile/src/platform/document-viewing/document-opener-contract'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import {
  downloadHostFileAsBase64,
  HarmonyHandoffHostOutdatedError,
  HarmonyHandoffTooLargeError
} from './harmony-host-file-handoff'

export { DocumentHostOutdatedError, DocumentOpenRefusedError }
export type { DocumentKind, DocumentOpener }

export function useDocumentOpener(kind: DocumentKind): DocumentOpener | null {
  const params = useGlobalSearchParams<{ hostId?: string | string[] }>()
  const hostId = Array.isArray(params.hostId) ? params.hostId[0] : params.hostId
  const { client } = useHostClient(hostId)
  const executionHost = useWorkspaceExecutionHost()

  const clientRef = useRef(client)
  clientRef.current = client
  const executionHostRef = useRef(executionHost)
  executionHostRef.current = executionHost
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  const enabled = isRunningInHarmonyOS()

  return useMemo<DocumentOpener | null>(() => {
    if (!enabled) {
      return null
    }
    return {
      open: async (file) => {
        const currentClient = clientRef.current
        if (!currentClient) {
          throw new Error('No desktop connection to download this document from')
        }
        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller
        try {
          const downloaded = await downloadHostFileAsBase64({
            client: currentClient,
            executionHost: executionHostRef.current,
            target: file,
            signal: controller.signal,
            allowEmpty: false,
            kindHint: kind
          })
          if (controller.signal.aborted) {
            return
          }
          const result = await invokeHarmonyAsync(
            'media.openDocument',
            {
              base64: downloaded.base64,
              mimeType: downloaded.mimeType,
              fileName: downloaded.fileName
            },
            60_000
          )
          if (!result.ok) {
            throw new DocumentOpenRefusedError(
              kind === 'pdf'
                ? 'Unable to open this PDF on HarmonyOS'
                : 'Unable to open this document on HarmonyOS'
            )
          }
        } catch (error) {
          if (controller.signal.aborted) {
            throw new Error('Document open cancelled')
          }
          if (error instanceof HarmonyHandoffHostOutdatedError) {
            throw new DocumentHostOutdatedError()
          }
          if (error instanceof HarmonyHandoffTooLargeError) {
            throw new DocumentOpenRefusedError(error.message)
          }
          if (error instanceof DocumentOpenRefusedError) {
            throw error
          }
          throw error instanceof Error
            ? error
            : new Error(kind === 'pdf' ? 'Unable to open this PDF' : 'Unable to open this document')
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null
          }
        }
      },
      cancel: () => {
        abortRef.current?.abort()
        abortRef.current = null
      }
    }
  }, [enabled, kind])
}
