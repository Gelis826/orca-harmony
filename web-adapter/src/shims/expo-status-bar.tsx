export type StatusBarStyle = 'auto' | 'inverted' | 'light' | 'dark'
export type StatusBarAnimation = 'none' | 'fade' | 'slide'
export type VerticalBarEdgeIOS = 'leading' | 'trailing'
export type VerticalBarBehaviorIOS = 'automatic' | 'disabled'

export interface StatusBarProps {
  style?: StatusBarStyle
  animated?: boolean
  hidden?: boolean
  hideTransitionAnimation?: StatusBarAnimation
  verticalBarBehaviorIOS?: VerticalBarBehaviorIOS
  backgroundColor?: string
  translucent?: boolean
}

export function StatusBar(_props: StatusBarProps): null {
  return null
}

StatusBar.setStyle = (_style?: StatusBarStyle, _animated?: boolean): void => {}
StatusBar.setHidden = (_hidden?: boolean, _animation?: StatusBarAnimation): void => {}
StatusBar.getVerticalBarEdgeIOS = (): VerticalBarEdgeIOS | null => null
StatusBar.setVerticalBarBehaviorIOS = (_behavior?: VerticalBarBehaviorIOS): void => {}

export function setStatusBarStyle(_style?: StatusBarStyle, _animated?: boolean): void {}
export function setStatusBarHidden(_hidden?: boolean, _animation?: StatusBarAnimation): void {}
export function useVerticalBarEdgeIOS(): VerticalBarEdgeIOS | null {
  return null
}
