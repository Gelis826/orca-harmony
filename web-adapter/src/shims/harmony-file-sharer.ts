export type FileSharer = {
  share: (file: { worktreeId: string; relativePath: string }) => Promise<void>
  cancel: () => void
}

export class FileShareRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FileShareRefusedError'
  }
}

export function useFileSharer(): FileSharer | null {
  return null
}
