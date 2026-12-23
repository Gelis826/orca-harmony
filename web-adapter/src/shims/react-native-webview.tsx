import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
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
  javaScriptCanOpenWindowsAutomatically?: boolean
  thirdPartyCookiesEnabled?: boolean
  onLoadStart?: () => void
  onLoad?: () => void
  onLoadEnd?: () => void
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

const DESKTOP_VIEWPORT_WIDTH = 1280
let nextWebViewChannelSeq = 1

export function parseViewportModeFromScript(script: string): 'wide' | 'phone' | null {
  if (/width\s*=\s*1280\b/.test(script)) {
    return 'wide'
  }
  if (/width\s*=\s*device-width\b/.test(script)) {
    return 'phone'
  }
  return null
}

export function buildWebViewSandboxAttr(
  javaScriptCanOpenWindowsAutomatically?: boolean,
  isSrcDoc = false
): string {
  // Never grant allow-top-navigation so embedded pages cannot navigate the main ArkWeb frame.
  // For inline srcDoc documents, omit allow-same-origin so the document runs under an opaque
  // origin and can never access `window.parent.OrcaHarmonyBridge`.
  const tokens = isSrcDoc
    ? ['allow-scripts', 'allow-forms']
    : ['allow-scripts', 'allow-same-origin', 'allow-forms']
  if (javaScriptCanOpenWindowsAutomatically !== false) {
    tokens.push('allow-popups')
  }
  return tokens.join(' ')
}

export function instrumentSrcDocHtml(html: string, channelToken: string): string {
  const tokenJson = JSON.stringify(channelToken)
  const bridgeScript =
    `<script>(function(){` +
    `'use strict';` +
    `var t=${tokenJson};` +
    `window.ReactNativeWebView={postMessage:function(d){try{window.parent.postMessage({__orcaWvChannel:t,data:typeof d==='string'?d:JSON.stringify(d)},'*');}catch(_){}}};` +
    `window.addEventListener('message',function(e){` +
    `if(e.source!==window.parent||!e.data||e.data.__orcaWvEval!==t||typeof e.data.script!=='string')return;` +
    `try{(0,eval)(e.data.script);}catch(_){}` +
    `});` +
    `})();</script>`
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${bridgeScript}`)
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (match) => `${match}<head>${bridgeScript}</head>`)
  }
  return `${bridgeScript}${html}`
}

export const WebView = forwardRef<WebViewHandle, WebViewProps>(function WebView(
  props: WebViewProps,
  ref
) {
  const {
    source,
    style,
    javaScriptCanOpenWindowsAutomatically,
    thirdPartyCookiesEnabled,
    onLoadStart,
    onLoad,
    onLoadEnd,
    onError,
    onHttpError,
    onMessage,
    onShouldStartLoadWithRequest
  } = props
  const containerRef = useRef<HTMLDivElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const channelTokenRef = useRef<string>(`wv_${nextWebViewChannelSeq++}`)
  const [viewportMode, setViewportMode] = useState<'wide' | 'phone'>('phone')
  const [containerWidth, setContainerWidth] = useState<number>(0)
  const isSrcDoc = typeof source?.html === 'string' && !source?.uri
  const instrumentedSrcDoc = useMemo(
    () => (isSrcDoc && source?.html ? instrumentSrcDocHtml(source.html, channelTokenRef.current) : undefined),
    [isSrcDoc, source?.html]
  )

  const allowedUri = useMemo(() => {
    const uri = source?.uri
    if (!uri) {
      return undefined
    }
    if (onShouldStartLoadWithRequest) {
      const allowed = onShouldStartLoadWithRequest({ url: uri, isTopFrame: true })
      if (!allowed) {
        return undefined
      }
    }
    return uri
  }, [source?.uri, onShouldStartLoadWithRequest])

  useEffect(() => {
    if (allowedUri || instrumentedSrcDoc) {
      onLoadStart?.()
    }
  }, [allowedUri, instrumentedSrcDoc, onLoadStart])

  useEffect(() => {
    if (source?.uri && !allowedUri) {
      onError?.()
      onLoadEnd?.()
    }
  }, [source?.uri, allowedUri, onError, onLoadEnd])

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof window === 'undefined') {
      return
    }
    const measure = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) {
        setContainerWidth(width)
      }
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure)
      observer.observe(el)
      return () => observer.disconnect()
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      injectJavaScript: (script: string) => {
        const parsedMode = parseViewportModeFromScript(script)
        if (parsedMode) {
          setViewportMode(parsedMode)
        }
        if (isSrcDoc) {
          try {
            iframeRef.current?.contentWindow?.postMessage(
              { __orcaWvEval: channelTokenRef.current, script },
              '*'
            )
          } catch {
            // Ignore postMessage failures when frame is detached
          }
          return
        }
        try {
          const win = iframeRef.current?.contentWindow as
            | (Window & { eval?: (code: string) => unknown })
            | null
          win?.eval?.(script)
        } catch {
          // Cross-origin frames cannot be evaluated directly; desktop/phone viewport toggle
          // is applied via responsive CSS scaling on the iframe container.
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
          if (iframeRef.current && allowedUri) {
            iframeRef.current.src = allowedUri
          }
        }
      }
    }),
    [allowedUri, isSrcDoc]
  )

  useEffect(() => {
    if (!onMessage || typeof window === 'undefined') {
      return
    }
    const token = channelTokenRef.current
    const handler = (event: MessageEvent) => {
      if (iframeRef.current && event.source === iframeRef.current.contentWindow) {
        const raw = event.data
        if (
          raw &&
          typeof raw === 'object' &&
          '__orcaWvChannel' in raw &&
          (raw as { __orcaWvChannel?: unknown }).__orcaWvChannel === token
        ) {
          const payload = (raw as { data?: unknown }).data
          onMessage({
            nativeEvent: {
              data: typeof payload === 'string' ? payload : JSON.stringify(payload)
            }
          })
          return
        }
        onMessage({
          nativeEvent: {
            data: typeof raw === 'string' ? raw : JSON.stringify(raw)
          }
        })
      }
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [onMessage])

  const useDesktopScale =
    viewportMode === 'wide' && containerWidth > 0 && containerWidth < DESKTOP_VIEWPORT_WIDTH
  const scale = useDesktopScale ? containerWidth / DESKTOP_VIEWPORT_WIDTH : 1
  const iframeStyle: React.CSSProperties = useDesktopScale
    ? {
        width: `${DESKTOP_VIEWPORT_WIDTH}px`,
        height: `${(100 / scale).toFixed(4)}%`,
        transform: `scale(${scale.toFixed(6)})`,
        transformOrigin: 'top left',
        border: 'none',
        backgroundColor: 'transparent',
        display: 'block'
      }
    : {
        width: '100%',
        height: '100%',
        border: 'none',
        backgroundColor: 'transparent',
        display: 'block'
      }

  const sandboxAttr = buildWebViewSandboxAttr(javaScriptCanOpenWindowsAutomatically, isSrcDoc)

  const handleFrameLoad = () => {
    // Detect blocked/empty error frames when same-origin inspection is allowed
    try {
      const doc = iframeRef.current?.contentDocument
      if (doc && allowedUri && doc.URL === 'about:blank') {
        onHttpError?.({ nativeEvent: { url: allowedUri, statusCode: 403 } })
        onLoadEnd?.()
        return
      }
    } catch {
      // Cross-origin frame loaded normally
    }
    onLoad?.()
    onLoadEnd?.()
  }

  return (
    <View style={[{ flex: 1, overflow: 'hidden' }, style]}>
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          position: 'relative'
        }}
      >
        <iframe
          ref={iframeRef}
          src={allowedUri}
          srcDoc={instrumentedSrcDoc}
          onLoad={handleFrameLoad}
          onError={() => {
            onError?.()
            onLoadEnd?.()
          }}
          style={iframeStyle}
          sandbox={sandboxAttr}
          referrerPolicy={thirdPartyCookiesEnabled === false ? 'no-referrer' : undefined}
          title="Orcea Embedded View"
        />
      </div>
    </View>
  )
})

export default WebView
