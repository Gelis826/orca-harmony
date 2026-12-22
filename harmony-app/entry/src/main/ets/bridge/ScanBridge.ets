import { common } from '@kit.AbilityKit';
import { scanBarcode, scanCore } from '@kit.ScanKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { ScanQrResultPayload } from './BridgeTypes';

const TAG = 'OrcaScanBridge';
const DOMAIN = 0x0000;

/**
 * Launches HarmonyOS NEXT system ScanKit default QR scanner (`scanBarcode.startScanForResult`)
 * to scan desktop Orca pairing QR codes.
 */
export class ScanBridge {
  private context: common.UIAbilityContext;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  async scanQrCode(): Promise<ScanQrResultPayload> {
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
      return { canceled: true };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'ScanKit canceled or failed: %{public}s', JSON.stringify(err));
      return { canceled: true };
    }
  }
}
