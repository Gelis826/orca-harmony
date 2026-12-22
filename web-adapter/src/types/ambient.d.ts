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
