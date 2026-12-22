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
      enableAlbum: true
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
