export function defineTask(_taskName: string, _taskExecutor: (...args: unknown[]) => unknown): void {}

export async function isAvailableAsync(): Promise<boolean> {
  return false
}

export async function isTaskRegisteredAsync(_taskName: string): Promise<boolean> {
  return false
}

export async function unregisterTaskAsync(_taskName: string): Promise<void> {}
