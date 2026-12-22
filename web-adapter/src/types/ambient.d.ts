declare module 'react-dom/client' {
  import type { ReactNode } from 'react'
  export interface Root {
    render(children: ReactNode): void
    unmount(): void
  }
  export function createRoot(container: Element | DocumentFragment): Root
}

declare var Buffer: {
  from(input: string, encoding?: string): Uint8Array & { toString(encoding?: string): string }
  from(
    input: ArrayBufferLike,
    byteOffset?: number,
    length?: number
  ): Uint8Array & { toString(encoding?: string): string }
  from(input: ArrayLike<number>): Uint8Array & { toString(encoding?: string): string }
  byteLength(input: string | ArrayBufferView | ArrayBuffer, encoding?: string): number
}

declare module '@orca-upstream-bottom-search-bar' {
  import type { ComponentType } from 'react'
  export const BottomSearchBar: ComponentType<
    Record<string, unknown> & { inSheet?: boolean; grouped?: boolean; prominent?: boolean }
  >
}

declare module '@rnw-modal-original' {
  import type { ForwardRefExoticComponent, RefAttributes } from 'react'
  const OriginalModal: ForwardRefExoticComponent<Record<string, unknown> & RefAttributes<unknown>>
  export default OriginalModal
}

declare module 'react-native-web' {
  export * from 'react-native'
}

declare module '@orca-test/host-logical-client' {
  export function openHostLogicalClient(
    host: Record<string, unknown>,
    onLog: (entry: unknown) => void,
    options?: { previouslyConnected?: boolean }
  ): {
    close(): void
    setHeld?: (held: boolean) => void
    notifyDemand?: () => void
    getState(): string
  }
}

declare module '@orca-test/pre-profile-pairing-coordinator' {
  export function startPreProfilePairing(args: {
    offer: Record<string, unknown>
    timeoutMs: number
    dependencies?: Record<string, unknown>
  }): {
    readonly result: Promise<{ hostId: string }>
    readonly timedOut: boolean
    dispose(): void
  }
}

declare module '@orca-test/host-store' {
  export function loadHosts(): Promise<
    Array<{
      id: string
      relay?: {
        directorUrl: string
        cellUrl: string
        relayHostId: string
        assignmentEpoch: number
      }
    }>
  >
}
