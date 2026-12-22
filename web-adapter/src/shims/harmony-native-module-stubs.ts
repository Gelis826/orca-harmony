// Safe stubs for upstream's iOS/Android-specific local Expo native modules when running in HarmonyOS ArkWeb.
export const OrcaCrashCapture = null
export const OrcaPlayStorePresence = {
  isPlayStoreInstalled: () => false,
  isInstalledByPlayStore: () => false
}
export const OrcaReservedRegions = null
export const OrcaMobileWebShell = null
export const OrcaMobileWebShellView = () => null
export function warmUpWebShell(): void {}
export function currentWebViewProvider(): null {
  return null
}
export async function canPresentDocument(_mime: string): Promise<boolean> {
  return false
}
export async function presentPdf(_uri: string): Promise<void> {}
export async function presentDocument(_uri: string, _mime: string): Promise<void> {}
export async function shareFile(_uri: string, _mime: string): Promise<void> {}
export async function saveImageToPhotos(_uri: string, _mime: string): Promise<void> {}
export const MOBILE_WEB_SHELL_FAILURE_REASONS = [] as const
export function parseMobileWebShellLoadState(raw: unknown): unknown {
  return raw
}
