// Thin HarmonyOS shim for upstream's optional `expo-web-browser` dependency
// (imported dynamically only by `mobile/src/account/sign-in-sheet.ts`).

export type WebBrowserResultType = 'cancel' | 'dismiss' | 'opened' | 'locked'

export type WebBrowserResult = {
  type: WebBrowserResultType
}

export type WebBrowserAuthSessionResult =
  | { type: 'cancel' }
  | { type: 'dismiss' }
  | { type: 'locked' }
  | { type: 'success'; url: string }

export type WebBrowserOpenOptions = Record<string, unknown>

export async function openAuthSessionAsync(
  _url: string,
  _redirectUrl?: string | null,
  _options?: WebBrowserOpenOptions
): Promise<WebBrowserAuthSessionResult> {
  return { type: 'cancel' }
}

export async function openBrowserAsync(
  _url: string,
  _options?: WebBrowserOpenOptions
): Promise<WebBrowserResult> {
  return { type: 'cancel' }
}

export function dismissAuthSession(): void {}

export async function dismissBrowser(): Promise<{ type: 'dismiss' }> {
  return { type: 'dismiss' }
}

export function maybeCompleteAuthSession(): { type: 'success' | 'failed'; message: string } {
  return { type: 'failed', message: 'Not supported on HarmonyOS Web shell' }
}
