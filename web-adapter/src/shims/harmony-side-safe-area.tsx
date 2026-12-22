import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaFrame,
  useSafeAreaInsets,
  type EdgeInsets
} from 'react-native-safe-area-context'

const WindowSafeAreaInsetsContext = createContext<EdgeInsets | null>(null)

/**
 * HarmonyOS thin override of `orca-upstream/mobile/src/layout/side-safe-area.tsx`.
 *
 * Preserves upstream side cutout insetting while allowing Modal-local `SafeAreaInsetsContext`
 * bottom-inset overrides (provided by `HarmonyModal` without re-rendering the root tree) to
 * take effect inside `useWindowSafeAreaInsets()` (used by `BottomDrawer`, `Sheet`, `ActionSheet`,
 * `PickerModal`, `ConfirmModal`, etc.).
 */
export function SideSafeArea({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const frame = useSafeAreaFrame()
  const areaInsets = useMemo(() => ({ ...insets, left: 0, right: 0 }), [insets])
  const areaFrame = useMemo(
    () => ({
      ...frame,
      x: frame.x + insets.left,
      width: Math.max(0, frame.width - insets.left - insets.right)
    }),
    [frame, insets.left, insets.right]
  )
  const area = (
    <WindowSafeAreaInsetsContext.Provider value={insets}>
      <SafeAreaFrameContext.Provider value={areaFrame}>
        <SafeAreaInsetsContext.Provider value={areaInsets}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </SafeAreaFrameContext.Provider>
    </WindowSafeAreaInsetsContext.Provider>
  )
  return (
    <View style={[styles.area, { marginLeft: insets.left, marginRight: insets.right }]}>
      {Platform.OS === 'web' ? area : <SafeAreaProvider>{area}</SafeAreaProvider>}
    </View>
  )
}

export function useWindowSafeAreaInsets(): EdgeInsets {
  const insets = useSafeAreaInsets()
  const windowInsets = useContext(WindowSafeAreaInsetsContext)
  return useMemo(() => {
    if (!windowInsets) {
      return insets
    }
    if (insets.bottom !== windowInsets.bottom) {
      return { ...windowInsets, bottom: insets.bottom }
    }
    return windowInsets
  }, [insets, windowInsets])
}

const styles = StyleSheet.create({
  area: { flex: 1, overflow: 'hidden' }
})
