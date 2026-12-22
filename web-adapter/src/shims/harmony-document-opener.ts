export type DocumentKind = 'pdf' | 'office'

export type DocumentOpener = {
  open: (
    file: { worktreeId: string; relativePath: string } | { attachmentPath: string }
  ) => Promise<void>
  cancel: () => void
}

export class DocumentOpenRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DocumentOpenRefusedError'
  }
}

export class DocumentHostOutdatedError extends DocumentOpenRefusedError {
  constructor() {
    super('Update Orca where this workspace runs to open this file on mobile')
    this.name = 'DocumentHostOutdatedError'
  }
}

export function useDocumentOpener(_kind: DocumentKind): DocumentOpener | null {
  return null
}
