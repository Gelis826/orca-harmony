import React, { useEffect } from 'react'
import { useRouter } from 'expo-router'

/**
 * Replaces the native nested-WebView NewWorkspaceOverlay with an in-app navigation
 * directly to `/h/[hostId]/new-workspace` (`NewWorkspacePageScreen`).
 */
export function NewWorkspaceOverlay({ hostId }: { hostId: string }) {
  const router = useRouter()
  useEffect(() => {
    router.replace(`/h/${encodeURIComponent(hostId)}/new-workspace` as never)
  }, [hostId, router])
  return null
}
