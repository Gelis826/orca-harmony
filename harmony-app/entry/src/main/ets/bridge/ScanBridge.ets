import { common } from '@kit.AbilityKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { camera } from '@kit.CameraKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { scanBarcode, scanCore } from '@kit.ScanKit';
import { ScanQrResultPayload } from './BridgeTypes';

const TAG = 'OrcaScanBridge';
const DOMAIN = 0x0000;

interface ScanErrorInfo {
  code?: number | string;
  message?: string;
}

/**
 * Launches HarmonyOS NEXT system ScanKit default QR scanner (`scanBarcode.startScanForResult`)
 * to scan desktop Orca pairing QR codes, distinguishing user cancellation from missing camera
 * or unsupported ScanKit capability (e.g. on 2in1 PC devices).
 */
export class ScanBridge {
  private context: common.UIAbilityContext;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  private hasAvailableCamera(): boolean | null {
    try {
      if (!canIUse('SystemCapability.Multimedia.Camera.Core')) {
        return false;
      }
      const manager = camera.getCameraManager(this.context);
      const cameras = manager.getSupportedCameras();
      return Array.isArray(cameras) && cameras.length > 0;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'Camera capability probe skipped: %{public}s', JSON.stringify(err));
      return null;
    }
  }

  private isScanKitSupported(): boolean {
    try {
      if (!canIUse('SystemCapability.Multimedia.Scan.ScanBarcode')) {
        return false;
      }
      if (deviceInfo.sdkApiVersion >= 26) {
        return scanCore.isDefaultScanSupported();
      }
      return true;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'ScanKit capability check failed: %{public}s', JSON.stringify(err));
      return false;
    }
  }

  async scanQrCode(): Promise<ScanQrResultPayload> {
    if (!this.isScanKitSupported()) {
      return {
        canceled: true,
        reason: 'unsupported',
        errorMessage: '当前设备不支持系统扫码'
      };
    }
    const cameraAvailable = this.hasAvailableCamera();
    if (cameraAvailable === false) {
      return {
        canceled: true,
        reason: 'no-camera',
        errorMessage: '当前设备未检测到可用摄像头'
      };
    }

    const options: scanBarcode.ScanOptions = {
      scanTypes: [scanCore.ScanType.QR_CODE],
      enableMultiMode: false,
      // Keep system album picker off in ScanKit UI to avoid AGC BPTA false-positive
      // video-codec power alerts on cloud test devices; users can still paste pairing codes.
      enableAlbum: false
    };
    try {
      const result: scanBarcode.ScanResult = await scanBarcode.startScanForResult(this.context, options);
      if (result && result.originalValue && result.originalValue.length > 0) {
        return {
          canceled: false,
          data: result.originalValue
        };
      }
      return { canceled: true, reason: 'canceled' };
    } catch (err) {
      const info = err as ScanErrorInfo;
      const numericCode =
        typeof info?.code === 'number'
          ? info.code
          : typeof info?.code === 'string'
            ? Number(info.code)
            : NaN;
      if (numericCode === scanCore.ScanErrorCode.SCAN_SERVICE_CANCELED) {
        return { canceled: true, reason: 'canceled' };
      }
      hilog.warn(DOMAIN, TAG, 'ScanKit failed (code=%{public}s): %{public}s', String(info?.code ?? ''), JSON.stringify(err));
      const detail =
        typeof info?.message === 'string' && info.message.length > 0
          ? info.message
          : '无法启动扫码相机';
      return {
        canceled: true,
        reason: 'failed',
        errorMessage: detail
      };
    }
  }
}
