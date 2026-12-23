import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type ViewProps } from 'react-native'
import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export type PermissionResponse = {
  granted: boolean
  canAskAgain: boolean
  status: 'granted' | 'denied' | 'undetermined'
  expires: 'never'
}

export function useCameraPermissions(): [
  PermissionResponse | null,
  () => Promise<PermissionResponse>,
  () => Promise<PermissionResponse>
] {
  const [permission, setPermission] = useState<PermissionResponse>(() => ({
    granted: true,
    canAskAgain: true,
    status: 'granted',
    expires: 'never'
  }))

  const refresh = useCallback(async (): Promise<PermissionResponse> => {
    const next: PermissionResponse = {
      granted: true,
      canAskAgain: true,
      status: 'granted',
      expires: 'never'
    }
    setPermission(next)
    return next
  }, [])

  return [permission, refresh, refresh]
}

export interface BarcodeScanningResult {
  type: string
  data: string
}

export interface CameraViewProps extends ViewProps {
  facing?: 'front' | 'back'
  barcodeScannerSettings?: { barcodeTypes?: string[] }
  onBarcodeScanned?: (result: BarcodeScanningResult) => void
}

// Track whether ScanKit was already auto-launched for the current route visit so closing a sibling
// Paste modal (which unmounts/remounts CameraView inside pair-scan.tsx) never force-reopens ScanKit.
let autoLaunchedRouteKey: string | null = null

function currentCameraRouteKey(): string {
  if (typeof window !== 'undefined' && window.location) {
    return `${window.location.pathname}${window.location.search}`
  }
  return '/pair-scan'
}

export function __resetCameraAutoLaunchForTests(): void {
  autoLaunchedRouteKey = null
}

/**
 * On HarmonyOS NEXT, triggers the system ScanKit QR scanner (`scanBarcode.startScanForResult`)
 * and forwards the decoded QR string to `onBarcodeScanned`.
 * In desktop browser preview, displays a trigger button and supports manual paste.
 */
export function CameraView({ onBarcodeScanned, style, children }: CameraViewProps) {
  const scanningRef = useRef(false)
  const routeKey = currentCameraRouteKey()
  const alreadyAutoLaunched = autoLaunchedRouteKey === routeKey
  const [scanMessage, setScanMessage] = useState<string>(() => {
    if (!isRunningInHarmonyOS()) {
      return '浏览器预览模式：请点击下方“粘贴配对码”'
    }
    return alreadyAutoLaunched ? '点击下方按钮重新打开华为扫一扫' : '正在启动华为扫一扫…'
  })

  const launchHarmonyScan = useCallback(async () => {
    if (scanningRef.current || !onBarcodeScanned) {
      return
    }
    if (!isRunningInHarmonyOS()) {
      setScanMessage('桌面浏览器不支持原生扫码，请使用下方“粘贴配对码”')
      return
    }
    scanningRef.current = true
    setScanMessage('正在启动扫码相机…')
    try {
      const result = await invokeHarmonyAsync('scan.qrCode', {}, 120_000)
      if (!result.canceled && result.data) {
        autoLaunchedRouteKey = null
        onBarcodeScanned({ type: 'qr', data: result.data })
      } else if (result.reason === 'no-camera') {
        setScanMessage('当前设备未检测到可用摄像头，请点击下方“粘贴配对码”或手动输入配对码')
      } else if (result.reason === 'unsupported') {
        setScanMessage('当前设备不支持系统扫码，请点击下方“粘贴配对码”或手动输入配对码')
      } else if (result.reason === 'failed') {
        setScanMessage(
          `扫码启动失败：${result.errorMessage || '无法启动扫码相机'}，请点击下方“粘贴配对码”或手动输入配对码`
        )
      } else {
        setScanMessage('已取消扫码，点击重新打开扫一扫')
      }
    } catch (error) {
      setScanMessage(
        `扫码启动失败：${error instanceof Error ? error.message : String(error)}，请点击下方“粘贴配对码”或手动输入配对码`
      )
    } finally {
      scanningRef.current = false
    }
  }, [onBarcodeScanned])

  useEffect(() => {
    if (!isRunningInHarmonyOS() || !onBarcodeScanned) {
      return
    }
    const key = currentCameraRouteKey()
    if (autoLaunchedRouteKey === key) {
      return
    }
    autoLaunchedRouteKey = key
    void launchHarmonyScan()
  }, [launchHarmonyScan, onBarcodeScanned])

  useEffect(() => {
    const key = currentCameraRouteKey()
    return () => {
      // Clear auto-launch guard once navigation leaves this route so a future visit auto-launches.
      setTimeout(() => {
        if (currentCameraRouteKey() !== key && autoLaunchedRouteKey === key) {
          autoLaunchedRouteKey = null
        }
      }, 0)
    }
  }, [])

  return (
    <View style={[styles.container, style]}>
      <View style={styles.center}>
        <Text style={styles.hint}>{scanMessage}</Text>
        {isRunningInHarmonyOS() ? (
          <Pressable
            style={styles.button}
            onPress={() => void launchHarmonyScan()}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>打开扫一扫</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0c0c0d',
    alignItems: 'center',
    justifyContent: 'center'
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 14
  },
  hint: {
    color: '#d4d4d8',
    fontSize: 14,
    textAlign: 'center'
  },
  button: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#27272a',
    borderWidth: 1,
    borderColor: '#3f3f46'
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600'
  }
})
