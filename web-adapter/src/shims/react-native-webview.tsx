import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

export interface WebViewMessageEvent {
  nativeEvent: {
    data: string
  }
}

export interface ShouldStartLoadRequest {
  url: string
  isTopFrame?: boolean
}

export interface WebViewProps {
  source?: { uri?: string; html?: string; baseUrl?: string }
  style?: StyleProp<ViewStyle>
  onLoad?: () => void
  onError?: () => void
  onHttpError?: (event: { nativeEvent: { url: string; statusCode: number } }) => void
  onMessage?: (event: WebViewMessageEvent) => void
  onShouldStartLoadWithRequest?: (request: ShouldStartLoadRequest) => boolean
  [key: string]: unknown
}

export interface WebViewHandle {
  injectJavaScript: (script: string) => void
  postMessage: (message: string) => void
  reload: () => void
}

export const WebView = forwardRef<WebViewHandle, WebViewProps>(function WebView(
  props: WebViewProps,
  ref
) {
  const { source, style, onLoad, onError, onMessage } = props
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  useImperativeHandle(
    ref,
    () => ({
      injectJavaScript: (script: string) => {
        try {
          const win = iframeRef.current?.contentWindow as (Window & { eval?: (code: string) => unknown }) | null
          win?.eval?.(script)
        } catch {
          // Cross-origin frames cannot be evaluated directly
        }
      },
      postMessage: (message: string) => {
        try {
          iframeRef.current?.contentWindow?.postMessage(message, '*')
        } catch {
          // Ignore
        }
      },
      reload: () => {
        try {
          iframeRef.current?.contentWindow?.location.reload()
        } catch {
          if (iframeRef.current && source?.uri) {
            iframeRef.current.src = source.uri
          }
        }
      }
    }),
    [source?.uri]
  )

  useEffect(() => {
    if (!onMessage || typeof window === 'undefined') {
      return
    }
    const handler = (event: MessageEvent) => {
      if (iframeRef.current && event.source === iframeRef.current.contentWindow) {
        onMessage({
          nativeEvent: {
            data: typeof event.data === 'string' ? event.data : JSON.stringify(event.data)
          }
        })
      }
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [onMessage])

  return (
    <View style={[{ flex: 1, overflow: 'hidden' }, style]}>
      <iframe
        ref={iframeRef}
        src={source?.uri}
        srcDoc={source?.html}
        onLoad={() => onLoad?.()}
        onError={() => onError?.()}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          backgroundColor: 'transparent'
        }}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        title="Orca Embedded View"
      />
    </View>
  )
})

export default WebView
