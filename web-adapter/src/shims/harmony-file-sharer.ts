import { useEffect, useMemo, useRef } from 'react'
import { useGlobalSearchParams } from 'expo-router'
import { useHostClient } from '@orca-upstream-host-client-hooks'
import { useWorkspaceExecutionHost } from '@orca-upstream-workspace-execution-host'
import {
  FileShareRefusedError,
  type FileSharer
} from '../../../orca-upstream/mobile/src/platform/file-sharing/file-sharer-contract'
import { isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'
import {
  downloadAndHandoffHostFile,
  HarmonyHandoffHostOutdatedError,
  HarmonyHandoffTooLargeError
} from './harmony-host-file-handoff'

export { FileShareRefusedError }
export type { FileSharer }

// Held app-wide until a gallery video save settles so two writes never overlap.
let savingVideo = false

export function useFileSharer(): FileSharer | null {
  const params = useGlobalSearchParams<{ hostId?: string | string[] }>()
  const hostId = Array.isArray(params.hostId) ? params.hostId[0] : params.hostId
  const { client } = useHostClient(hostId)
  const executionHost = useWorkspaceExecutionHost()

  const clientRef = useRef(client)
  clientRef.current = client
  const executionHostRef = useRef(executionHost)
  executionHostRef.current = executionHost
  const shareAbortRef = useRef<AbortController | null>(null)
  const videoAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      shareAbortRef.current?.abort()
      shareAbortRef.current = null
      videoAbortRef.current?.abort()
      videoAbortRef.current = null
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
        shareAbortRef.current?.abort()
        const controller = new AbortController()
        shareAbortRef.current = controller
        try {
          const result = await downloadAndHandoffHostFile({
            client: currentClient,
            executionHost: executionHostRef.current,
            target: { worktreeId, relativePath },
            action: 'shareFile',
            signal: controller.signal,
            allowEmpty: true
          })
          if (controller.signal.aborted) {
            return
          }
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
          if (shareAbortRef.current === controller) {
            shareAbortRef.current = null
          }
        }
      },
      cancel: () => {
        shareAbortRef.current?.abort()
        shareAbortRef.current = null
      },
      saveVideo: async ({ worktreeId, relativePath }) => {
        const currentClient = clientRef.current
        if (!currentClient) {
          throw new Error('No desktop connection to download this video from')
        }
        if (savingVideo) {
          throw new Error('Another video is still being saved')
        }
        savingVideo = true
        videoAbortRef.current?.abort()
        const controller = new AbortController()
        videoAbortRef.current = controller
        try {
          const result = await downloadAndHandoffHostFile({
            client: currentClient,
            executionHost: executionHostRef.current,
            target: { worktreeId, relativePath },
            action: 'saveVideoToGallery',
            signal: controller.signal,
            allowEmpty: false
          })
          if (controller.signal.aborted) {
            throw new Error('Video save cancelled')
          }
          if (!result.ok) {
            if (result.reason === 'photos-access-denied') {
              throw new FileShareRefusedError('Allow photo library access to save videos')
            }
            throw new Error('Unable to save this video on HarmonyOS')
          }
        } catch (error) {
          if (controller.signal.aborted) {
            throw new Error('Video save cancelled')
          }
          if (error instanceof HarmonyHandoffHostOutdatedError) {
            throw new FileShareRefusedError(
              'Update Orca where this workspace runs to save videos'
            )
          }
          if (error instanceof HarmonyHandoffTooLargeError) {
            throw new FileShareRefusedError(error.message)
          }
          if (error instanceof FileShareRefusedError) {
            throw error
          }
          throw error instanceof Error ? error : new Error('Unable to save this video')
        } finally {
          savingVideo = false
          if (videoAbortRef.current === controller) {
            videoAbortRef.current = null
          }
        }
      },
      cancelVideoSave: () => {
        videoAbortRef.current?.abort()
        videoAbortRef.current = null
      }
    }
  }, [enabled])
}
