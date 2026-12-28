import { describe, expect, it, vi } from 'vitest'
import type { HarmonyStreamCommitAction } from '../bridge/harmony-bridge-protocol'
import { inferMimeTypeFromFileName } from '../shims/harmony-host-file-handoff'

vi.mock('expo-router', () => ({
  useGlobalSearchParams: () => ({ hostId: 'host-1' })
}))
vi.mock('@orca-upstream-host-client-hooks', () => ({
  useHostClient: () => ({ client: null })
}))
vi.mock('@orca-upstream-workspace-execution-host', () => ({
  useWorkspaceExecutionHost: () => undefined
}))

import {
  FileShareRefusedError,
  useFileSharer,
  type FileSharer
} from '../shims/harmony-file-sharer'

describe('Upstream v0.0.85 compatibility: FileSharer video save contract', () => {
  it('infers video MIME types for upstream playable video extensions', () => {
    expect(inferMimeTypeFromFileName('demo.mp4')).toBe('video/mp4')
    expect(inferMimeTypeFromFileName('clip.m4v')).toBe('video/mp4')
    expect(inferMimeTypeFromFileName('screen.MOV')).toBe('video/quicktime')
    expect(inferMimeTypeFromFileName('capture.webm')).toBe('video/webm')
  })

  it('exports FileSharer hook, refusal error, and saveVideoToGallery stream action', () => {
    const commitAction: HarmonyStreamCommitAction = 'saveVideoToGallery'
    const sharerHook: () => FileSharer | null = useFileSharer
    expect(commitAction).toBe('saveVideoToGallery')
    expect(typeof sharerHook).toBe('function')
    expect(new FileShareRefusedError('refused').name).toBe('FileShareRefusedError')
  })
})
