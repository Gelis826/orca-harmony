// Standalone HarmonyOS app owns the entire viewport, including tablet/foldable split sidebar.
export function usePageOwnsHostArea(): boolean {
  return true
}
