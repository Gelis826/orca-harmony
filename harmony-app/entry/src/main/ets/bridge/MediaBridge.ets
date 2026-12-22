import { common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { filePreview } from '@kit.PreviewKit';
import { systemShare } from '@kit.ShareKit';
import { uniformTypeDescriptor } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  ClipboardImagePayload,
  HasImagePayload,
  HasTextPayload,
  OkPayload,
  PastePromptStatePayload,
  PickedMediaAssetPayload,
  PickMediaResultPayload,
  TextPayload
} from './BridgeTypes';

const TAG = 'OrcaMediaBridge';
const DOMAIN = 0x0000;
const MAX_READ_BYTES = 24 * 1024 * 1024;
const STALE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const STORAGE_KEY_PASTE_PROMPT = 'orca_paste_prompt_json';

interface ReadBytesResult {
  base64: string;
  size: number;
}

/**
 * Handles Pasteboard, PhotoViewPicker, DocumentViewPicker, Save to Gallery,
 * System Share, and System Document Preview using HarmonyOS NEXT API 12+ Kits.
 */
export class MediaBridge {
  private context: common.UIAbilityContext;
  private base64Helper: util.Base64Helper = new util.Base64Helper();
  private pendingPasteResolver: ((authorized: boolean) => void) | null = null;

  constructor(context: common.UIAbilityContext) {
    this.context = context;
  }

  // ---- Pasteboard (zero restricted ACL via HarmonyOS PasteButton security component) ----

  resolvePasteAuthorization(authorized: boolean): void {
    const hidden: PastePromptStatePayload = { visible: false, kind: 'text' };
    AppStorage.setOrCreate(STORAGE_KEY_PASTE_PROMPT, JSON.stringify(hidden));
    const resolver = this.pendingPasteResolver;
    this.pendingPasteResolver = null;
    if (resolver) {
      resolver(authorized);
    }
  }

  private requestTemporaryPasteAuthorization(kind: string): Promise<boolean> {
    if (this.pendingPasteResolver) {
      this.pendingPasteResolver(false);
      this.pendingPasteResolver = null;
    }
    return new Promise<boolean>((resolve) => {
      this.pendingPasteResolver = resolve;
      const shown: PastePromptStatePayload = { visible: true, kind: kind };
      AppStorage.setOrCreate(STORAGE_KEY_PASTE_PROMPT, JSON.stringify(shown));
    });
  }

  private async tryReadClipboardTextDirect(): Promise<string> {
    const sysPasteboard = pasteboard.getSystemPasteboard();
    const data = await sysPasteboard.getData();
    return data.getPrimaryText() ?? '';
  }

  async readClipboardText(): Promise<TextPayload> {
    try {
      const text = await this.tryReadClipboardTextDirect();
      return { text: text };
    } catch {
      const authorized = await this.requestTemporaryPasteAuthorization('text');
      if (!authorized) {
        return { text: '' };
      }
      try {
        const text = await this.tryReadClipboardTextDirect();
        return { text: text };
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'readClipboardText after PasteButton failed: %{public}s', JSON.stringify(err));
        return { text: '' };
      }
    }
  }

  async writeClipboardText(text: string): Promise<OkPayload> {
    const sysPasteboard = pasteboard.getSystemPasteboard();
    const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
    await sysPasteboard.setData(data);
    return { ok: true };
  }

  async hasClipboardText(): Promise<HasTextPayload> {
    try {
      const sysPasteboard = pasteboard.getSystemPasteboard();
      const has = sysPasteboard.hasDataType(pasteboard.MIMETYPE_TEXT_PLAIN);
      return { hasText: has };
    } catch {
      try {
        const sysPasteboard = pasteboard.getSystemPasteboard();
        return { hasText: await sysPasteboard.hasData() };
      } catch {
        return { hasText: false };
      }
    }
  }

  async hasClipboardImage(): Promise<HasImagePayload> {
    try {
      const sysPasteboard = pasteboard.getSystemPasteboard();
      const has = sysPasteboard.hasDataType(pasteboard.MIMETYPE_PIXELMAP);
      return { hasImage: has };
    } catch {
      return { hasImage: false };
    }
  }

  private async tryReadClipboardImageDirect(): Promise<ClipboardImagePayload | null> {
    const sysPasteboard = pasteboard.getSystemPasteboard();
    const hasData = await sysPasteboard.hasData();
    if (!hasData) {
      return null;
    }
    const data = await sysPasteboard.getData();
    if (!data.hasType(pasteboard.MIMETYPE_PIXELMAP)) {
      return null;
    }
    const pixelMap = data.getPrimaryPixelMap();
    if (!pixelMap) {
      return null;
    }
    try {
      const info = await pixelMap.getImageInfo();
      const packer = image.createImagePacker();
      try {
        const packed = await packer.packToData(pixelMap, { format: 'image/png', quality: 100 });
        const base64 = this.base64Helper.encodeToStringSync(new Uint8Array(packed));
        return {
          base64: base64,
          width: info.size.width,
          height: info.size.height
        };
      } finally {
        packer.release();
      }
    } finally {
      pixelMap.release();
    }
  }

  async readClipboardImage(): Promise<ClipboardImagePayload | null> {
    try {
      return await this.tryReadClipboardImageDirect();
    } catch {
      const hasImg = await this.hasClipboardImage();
      if (!hasImg.hasImage) {
        return null;
      }
      const authorized = await this.requestTemporaryPasteAuthorization('image');
      if (!authorized) {
        return null;
      }
      try {
        return await this.tryReadClipboardImageDirect();
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'readClipboardImage after PasteButton failed: %{public}s', JSON.stringify(err));
        return null;
      }
    }
  }

  async writeClipboardImage(base64: string): Promise<OkPayload> {
    if (!base64 || base64.length === 0) {
      return { ok: false, reason: 'empty-image' };
    }
    try {
      const bytes = this.base64Helper.decodeSync(base64);
      const source = image.createImageSource(bytes.buffer);
      try {
        const pixelMap = await source.createPixelMap();
        try {
          const sysPasteboard = pasteboard.getSystemPasteboard();
          const data = pasteboard.createData(pasteboard.MIMETYPE_PIXELMAP, pixelMap);
          await sysPasteboard.setData(data);
          return { ok: true };
        } finally {
          pixelMap.release();
        }
      } finally {
        source.release();
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'writeClipboardImage failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'clipboard-image-failed' };
    }
  }

  cleanupStaleCacheFiles(): void {
    try {
      const cacheDir = this.context.cacheDir;
      const nowMs = Date.now();
      const names = fileIo.listFileSync(cacheDir);
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (!name.startsWith('share_') && !name.startsWith('orca_')) {
          continue;
        }
        const fullPath = `${cacheDir}/${name}`;
        try {
          const stat = fileIo.statSync(fullPath);
          if (!stat.isDirectory() && nowMs - stat.mtime * 1000 > STALE_CACHE_MAX_AGE_MS) {
            fileIo.unlinkSync(fullPath);
          }
        } catch {
          // Skip transient entry
        }
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'cleanupStaleCacheFiles skipped: %{public}s', JSON.stringify(err));
    }
  }

  // ---- Photo & Document Pickers ----

  private readUriAsBase64AndSize(uri: string): ReadBytesResult {
    const file = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
    try {
      const stat = fileIo.statSync(file.fd);
      const size = Math.min(stat.size, MAX_READ_BYTES);
      const buffer = new ArrayBuffer(size);
      fileIo.readSync(file.fd, buffer);
      return {
        base64: this.base64Helper.encodeToStringSync(new Uint8Array(buffer)),
        size: size
      };
    } finally {
      fileIo.closeSync(file);
    }
  }

  private extractFileName(uri: string, fallback: string): string {
    const decoded = decodeURIComponent(uri);
    const idx = decoded.lastIndexOf('/');
    const name = idx >= 0 ? decoded.substring(idx + 1) : decoded;
    return name.length > 0 ? name : fallback;
  }

  private guessMimeType(fileName: string, fallback: string): string {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.png')) {
      return 'image/png';
    }
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
      return 'image/jpeg';
    }
    if (lower.endsWith('.webp')) {
      return 'image/webp';
    }
    if (lower.endsWith('.gif')) {
      return 'image/gif';
    }
    if (lower.endsWith('.pdf')) {
      return 'application/pdf';
    }
    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      return 'text/plain';
    }
    return fallback;
  }

  async pickImages(multiple: boolean, maxSelectNumber: number): Promise<PickMediaResultPayload> {
    const photoPicker = new photoAccessHelper.PhotoViewPicker();
    const selectOptions = new photoAccessHelper.PhotoSelectOptions();
    selectOptions.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE;
    selectOptions.maxSelectNumber = multiple ? Math.max(1, Math.min(maxSelectNumber, 10)) : 1;

    try {
      const selectResult = await photoPicker.select(selectOptions);
      if (!selectResult || !selectResult.photoUris || selectResult.photoUris.length === 0) {
        return { canceled: true, assets: [] };
      }
      const assets: PickedMediaAssetPayload[] = [];
      for (let i = 0; i < selectResult.photoUris.length; i++) {
        const uri = selectResult.photoUris[i];
        try {
          const read = this.readUriAsBase64AndSize(uri);
          const name = this.extractFileName(uri, `image_${i}.jpg`);
          assets.push({
            uri: uri,
            name: name,
            mimeType: this.guessMimeType(name, 'image/jpeg'),
            size: read.size,
            width: 0,
            height: 0,
            base64: read.base64
          });
        } catch (readErr) {
          hilog.warn(DOMAIN, TAG, 'Failed reading picked photo %{public}s: %{public}s', uri, JSON.stringify(readErr));
        }
      }
      return { canceled: assets.length === 0, assets: assets };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'PhotoViewPicker canceled or failed: %{public}s', JSON.stringify(err));
      return { canceled: true, assets: [] };
    }
  }

  async pickDocuments(multiple: boolean): Promise<PickMediaResultPayload> {
    const docPicker = new picker.DocumentViewPicker(this.context);
    const selectOptions = new picker.DocumentSelectOptions();
    selectOptions.maxSelectNumber = multiple ? 10 : 1;

    try {
      const uris = await docPicker.select(selectOptions);
      if (!uris || uris.length === 0) {
        return { canceled: true, assets: [] };
      }
      const assets: PickedMediaAssetPayload[] = [];
      for (let i = 0; i < uris.length; i++) {
        const uri = uris[i];
        try {
          const read = this.readUriAsBase64AndSize(uri);
          const name = this.extractFileName(uri, `file_${i}`);
          assets.push({
            uri: uri,
            name: name,
            mimeType: this.guessMimeType(name, 'application/octet-stream'),
            size: read.size,
            width: 0,
            height: 0,
            base64: read.base64
          });
        } catch (readErr) {
          hilog.warn(DOMAIN, TAG, 'Failed reading picked doc %{public}s: %{public}s', uri, JSON.stringify(readErr));
        }
      }
      return { canceled: assets.length === 0, assets: assets };
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'DocumentViewPicker canceled or failed: %{public}s', JSON.stringify(err));
      return { canceled: true, assets: [] };
    }
  }

  // ---- Save Image to Gallery (zero restricted ACL via showAssetsCreationDialog) ----

  async saveImageToGallery(base64: string, mimeType: string, fileName: string): Promise<OkPayload> {
    try {
      const ext = mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png';
      const safeName = fileName && fileName.length > 0 ? fileName : `orca_${Date.now()}.${ext}`;
      const tempPath = `${this.context.cacheDir}/${safeName}`;
      const bytes = this.base64Helper.decodeSync(base64);

      const tempFile = fileIo.openSync(
        tempPath,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
      );
      try {
        fileIo.writeSync(tempFile.fd, bytes.buffer);
      } finally {
        fileIo.closeSync(tempFile);
      }

      const phAccessHelper = photoAccessHelper.getPhotoAccessHelper(this.context);
      const srcUri = fileUri.getUriFromPath(tempPath);
      const creationConfigs: Array<photoAccessHelper.PhotoCreationConfig> = [
        {
          title: safeName.replace(/\.[^.]+$/, ''),
          fileNameExtension: ext,
          photoType: photoAccessHelper.PhotoType.IMAGE,
          subtype: photoAccessHelper.PhotoSubtype.DEFAULT
        }
      ];
      const desUris = await phAccessHelper.showAssetsCreationDialog([srcUri], creationConfigs);
      if (!desUris || desUris.length === 0) {
        return { ok: false, reason: 'photos-access-denied' };
      }

      const dstFile = fileIo.openSync(desUris[0], fileIo.OpenMode.WRITE_ONLY);
      try {
        fileIo.writeSync(dstFile.fd, bytes.buffer);
      } finally {
        fileIo.closeSync(dstFile);
      }
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'saveImageToGallery failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }

  // ---- System Share & File Preview ----

  private stageBase64ToCache(base64: string, fileName: string): string {
    const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '_');
    const path = `${this.context.cacheDir}/share_${Date.now()}_${safeName}`;
    const bytes = this.base64Helper.decodeSync(base64);
    const file = fileIo.openSync(
      path,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
    );
    try {
      fileIo.writeSync(file.fd, bytes.buffer);
    } finally {
      fileIo.closeSync(file);
    }
    return path;
  }

  private resolveUtdFromMime(mimeType: string): string {
    try {
      const utd = uniformTypeDescriptor.getUniformDataTypeByMIMEType(mimeType);
      if (utd) {
        return utd;
      }
    } catch {
      // Fall back to coarse MIME matching below
    }
    const lower = mimeType.toLowerCase();
    if (lower === 'application/pdf') {
      return uniformTypeDescriptor.UniformDataType.PDF;
    }
    if (lower.startsWith('image/')) {
      return uniformTypeDescriptor.UniformDataType.IMAGE;
    }
    if (lower.startsWith('text/')) {
      return uniformTypeDescriptor.UniformDataType.PLAIN_TEXT;
    }
    return uniformTypeDescriptor.UniformDataType.FILE;
  }

  async shareFile(base64: string, mimeType: string, fileName: string): Promise<OkPayload> {
    try {
      const cachedPath = this.stageBase64ToCache(base64, fileName);
      const utd = this.resolveUtdFromMime(mimeType);
      const sharedData = new systemShare.SharedData({
        utd: utd,
        uri: fileUri.getUriFromPath(cachedPath),
        title: fileName,
        label: 'FILE',
        description: fileName
      });
      const controller = new systemShare.ShareController(sharedData);
      await controller.show(this.context, {
        selectionMode: systemShare.SelectionMode.SINGLE,
        previewMode: systemShare.SharePreviewMode.DETAIL
      });
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'shareFile failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }

  async openDocument(base64: string, mimeType: string, fileName: string): Promise<OkPayload> {
    try {
      const cachedPath = this.stageBase64ToCache(base64, fileName);
      const info: filePreview.PreviewInfo = {
        title: fileName,
        uri: fileUri.getUriFromPath(cachedPath),
        mimeType: mimeType
      };
      await filePreview.openPreview(this.context, info);
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'openDocument failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }
}
