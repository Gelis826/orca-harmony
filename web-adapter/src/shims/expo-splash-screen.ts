export async function preventAutoHideAsync(): Promise<boolean> {
  return true
}

export async function hideAsync(): Promise<boolean> {
  return true
}

export function setOptions(_options: { duration?: number; fade?: boolean }): void {}
