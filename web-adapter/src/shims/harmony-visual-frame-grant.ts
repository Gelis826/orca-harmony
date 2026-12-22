/**
 * HarmonyOS override for `src/session/native-chat/visual/use-mobile-native-chat-visual-frame-grant`.
 *
 * `Index.ets` serves `/chat-visual-frame` (`rawfile/web/chat-visual-frame.html`) with the exact
 * upstream opaque-origin `sandbox allow-scripts` CSP so interactive `::orca-visual` HTML charts
 * and widgets execute safely in isolation without access to `https://orca.harmony.local/` or
 * `window.OrcaHarmonyBridge`.
 */
export function useMobileNativeChatVisualFrameGrant(): boolean {
  return true
}
