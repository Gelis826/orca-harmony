import { useEffect, useMemo, useRef } from 'react'
import { useGlobalSearchParams } from 'expo-router'
import { useHostClient } from '@orca-upstream-host-client-hooks'
import { useWorkspaceExecutionHost } from '@orca-upstream-workspace-execution-host'
import {
  FileShareRefusedError,
  type FileSharer
} from '../../../orca-upstream/mobile/src/platform/file-sharing/file-sharer-contract'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import {
  downloadHostFileAsBase64,
  HarmonyHandoffHostOutdatedError,
  HarmonyHandoffTooLargeError
} from './harmony-host-file-handoff'

export { FileShareRefusedError }
export type { FileSharer }

export function useFileSharer(): FileSharer | null {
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

  return useMemo<FileSharer | null>(() => {
    if (!enabled) {
      return null
    }
    return {
      share: async ({ worktreeId, relativePath }) => {
        const currentClient = clientRef.current
        if (!currentClient) {
          throw new Error('No desktop connection to download this file from')
        }
        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller
        try {
          const downloaded = await downloadHostFileAsBase64({
            client: currentClient,
            executionHost: executionHostRef.current,
            target: { worktreeId, relativePath },
            signal: controller.signal,
            allowEmpty: true
          })
          if (controller.signal.aborted) {
            return
          }
          const result = await invokeHarmonyAsync(
            'media.shareFile',
            {
              base64: downloaded.base64,
              mimeType: downloaded.mimeType,
              fileName: downloaded.fileName
            },
            60_000
          )
          if (!result.ok) {
            throw new FileShareRefusedError('Unable to share this file on HarmonyOS')
          }
        } catch (error) {
          if (controller.signal.aborted) {
            throw new Error('File share cancelled')
          }
          if (error instanceof HarmonyHandoffHostOutdatedError) {
            throw new FileShareRefusedError(
              'Update Orca where this workspace runs to share files'
            )
          }
          if (error instanceof HarmonyHandoffTooLargeError) {
            throw new FileShareRefusedError(error.message)
          }
          if (error instanceof FileShareRefusedError) {
            throw error
          }
          throw error instanceof Error ? error : new Error('Unable to share this file')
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
  }, [enabled])
}
