import React, { useContext, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context'

const ZERO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 })
const ZERO_FRAME = Object.freeze({ x: 0, y: 0, width: 0, height: 0 })

export interface HarmonyExpoSafeAreaProviderProps {
  children?: ReactNode
  style?: unknown
  [key: string]: unknown
}

/**
 * Replaces `expo-router/build/SafeAreaProvider.js` (which hardcodes `ZERO_INSETS` & `ZERO_FRAME`
 * when `EXPO_OS === 'web'`) so `HarmonySafeAreaWrapper`'s live native insets and window frame
 * propagate unobstructed to every `useSafeAreaInsets()`, `SafeAreaView`, `BottomDrawer`, and
 * `HomeMoreSheet` inside the app.
 */
export function SafeAreaProvider({
  children,
  initialMetrics: _initialMetrics,
  initialSafeAreaInsets: _initialSafeAreaInsets,
  style,
  ...rest
}: HarmonyExpoSafeAreaProviderProps) {
  const parentInsets = useContext(SafeAreaInsetsContext)
  const parentFrame = useContext(SafeAreaFrameContext)

  let content: ReactNode = children
  if (parentInsets === null) {
    content = React.createElement(
      SafeAreaInsetsContext.Provider,
      { value: ZERO_INSETS },
      content
    )
  }
  if (parentFrame === null) {
    content = React.createElement(
      SafeAreaFrameContext.Provider,
      { value: ZERO_FRAME },
      content
    )
  }

  return React.createElement(
    View,
    {
      ...rest,
      style: [styles.container, style as never]
    },
    content
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1
  }
})
