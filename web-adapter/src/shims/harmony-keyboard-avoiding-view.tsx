import React, { forwardRef } from 'react'
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'
import { useKeyboardOcclusion } from './harmony-keyboard-occlusion'

export interface HarmonyKeyboardAvoidingViewProps extends ViewProps {
  behavior?: 'height' | 'position' | 'padding'
  contentContainerStyle?: StyleProp<ViewStyle>
  enabled?: boolean
  keyboardVerticalOffset?: number
}

/**
 * HarmonyOS shim for React Native's `KeyboardAvoidingView` (`react-native-web/dist/exports/KeyboardAvoidingView`).
 *
 * HarmonyOS NEXT sets `KeyboardAvoidMode.NONE` + `WebKeyboardAvoidMode.OVERLAYS_CONTENT` so
 * sheets and screens manage IME clearance uniformly via `keyboardHeightChange`. Upstream screens
 * like `app/h/[hostId]/edit.tsx`, `MobileDiffReviewDrawers.tsx`, and `MobileDiffReviewRangeSheet.tsx`
 * pass `behavior={hostOs() === 'ios' ? 'padding' : undefined}` expecting Android `adjustResize`
 * when `behavior` is omitted. Applying bottom padding whenever `enabled !== false` and the soft
 * keyboard is open ensures inputs and actions are never covered by the IME.
 */
export const KeyboardAvoidingView = forwardRef<unknown, HarmonyKeyboardAvoidingViewProps>(
  function HarmonyKeyboardAvoidingView(props, ref) {
    const {
      behavior,
      contentContainerStyle: _contentContainerStyle,
      enabled = true,
      keyboardVerticalOffset = 0,
      style,
      children,
      ...rest
    } = props

    const keyboardHeight = useKeyboardOcclusion()
    const avoidHeight = enabled ? Math.max(0, keyboardHeight - keyboardVerticalOffset) : 0

    let dynamicStyle: ViewStyle | undefined
    if (avoidHeight > 0) {
      if (behavior === 'position') {
        dynamicStyle = { bottom: avoidHeight }
      } else {
        dynamicStyle = { paddingBottom: avoidHeight }
      }
    }

    return (
      <View
        {...rest}
        ref={ref as never}
        {...({ dataSet: { harmonyKav: 'true' } } as Record<string, unknown>)}
        style={dynamicStyle ? [style, dynamicStyle] : style}
      >
        {children}
      </View>
    )
  }
)

export default KeyboardAvoidingView
