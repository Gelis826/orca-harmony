// Safe standalone stub for modules that explicitly import `client-context.web` to inspect
// nested-shell route updates. In standalone HarmonyOS mode there is no nested shell, so
// route params come directly from Expo Router URL search params.

const STANDALONE_NOOP_BRIDGE_CLIENT = {
  getShellSession: () => null,
  clearRouteParam: () => {},
  onRouteUpdate: () => () => {},
  notifyNavigate: () => false,
  notifyNavigateBack: () => false,
  notifyExternalLink: () => false,
  notifyHaptics: () => {},
  notifyStorageWrite: () => {},
  notifyPagePainted: () => {},
  notifyPageFault: () => {},
  onColorSchemeUpdate: () => () => {},
  onUiLocaleUpdate: () => () => {},
  onKeyboardInsetUpdate: () => () => {},
  onStorageUpdate: () => () => {},
  callNativeVerb: () => Promise.reject(new Error('No nested web shell in standalone HarmonyOS app')),
  subscribe: () => () => {}
}

export function usePageBridgeClient() {
  return STANDALONE_NOOP_BRIDGE_CLIENT
}

export function usePageBridgeClientIfPresent() {
  return null
}

export function usePageBackClaim() {}
