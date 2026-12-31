import { common, Want, wantConstant } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { camera, cameraPicker } from '@kit.CameraKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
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
  SandboxMediaEntry,
  StreamOpenPayload,
  StreamWritePayload,
  TextPayload
} from './BridgeTypes';

const TAG = 'OrcaMediaBridge';
const DOMAIN = 0x0000;
const VIRTUAL_ORIGIN = 'https://orca.harmony.local';
const SANDBOX_MEDIA_ROUTE_PREFIX = '__sandbox-media/';
const MAX_SANDBOX_MEDIA_FILE_BYTES = 64 * 1024 * 1024;
const MAX_SANDBOX_MEDIA_ENTRIES = 64;
const SANDBOX_MEDIA_TTL_MS = 30 * 60 * 1000;
const MAX_OPEN_WRITE_STREAMS = 8;
const WRITE_STREAM_TTL_MS = 5 * 60 * 1000;
const MAX_STREAM_CHUNK_BYTES = 4 * 1024 * 1024;
const COPY_CHUNK_BYTES = 256 * 1024;
const STALE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const STORAGE_KEY_PASTE_PROMPT = 'orca_paste_prompt_json';

interface ActiveWriteStream {
  fd: number;
  path: string;
  fileName: string;
  mimeType: string;
  bytesWritten: number;
  createdAt: number;
}

interface StagedImageInfo {
  path: string;
  name: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
}

interface CopiedFileResult {
  path: string;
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
  private sandboxMediaRegistry: Map<string, SandboxMediaEntry> = new Map();
  private activeWriteStreams: Map<string, ActiveWriteStream> = new Map();
  private sandboxFileSeq: number = 1;
  private cacheCleanupRunning: boolean = false;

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
    try {
      const plain = data.getPrimaryText() ?? '';
      if (plain.length > 0) {
        return plain;
      }
    } catch {
      // Fall through to URI/HTML extraction
    }
    try {
      const uri = data.getPrimaryUri() ?? '';
      if (uri.length > 0) {
        return uri;
      }
    } catch {
      // Fall through to HTML extraction
    }
    try {
      const html = data.getPrimaryHtml() ?? '';
      if (html.length > 0) {
        return html.replace(/<[^>]+>/g, '').trim();
      }
    } catch {
      // No readable text representation
    }
    return '';
  }

  async readClipboardText(): Promise<TextPayload> {
    try {
      const text = await this.tryReadClipboardTextDirect();
      return { text: text };
    } catch {
      const hasTxt = await this.hasClipboardText();
      if (!hasTxt.hasText) {
        return { text: '' };
      }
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
      const has =
        sysPasteboard.hasDataType(pasteboard.MIMETYPE_TEXT_PLAIN) ||
        sysPasteboard.hasDataType(pasteboard.MIMETYPE_TEXT_URI) ||
        sysPasteboard.hasDataType(pasteboard.MIMETYPE_TEXT_HTML);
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

  async cleanupStaleCacheFiles(): Promise<void> {
    if (this.cacheCleanupRunning) {
      return;
    }
    this.cacheCleanupRunning = true;
    try {
      const cacheDir: string = this.context.cacheDir;
      const nowMs: number = Date.now();
      const names: string[] = await fileIo.listFile(cacheDir);
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (
          !name.startsWith('share_') &&
          !name.startsWith('orca_') &&
          !name.startsWith('orca-')
        ) {
          continue;
        }
        const fullPath = `${cacheDir}/${name}`;
        try {
          const stat: fileIo.Stat = await fileIo.stat(fullPath);
          if (!stat.isDirectory() && nowMs - stat.mtime * 1000 > STALE_CACHE_MAX_AGE_MS) {
            await fileIo.unlink(fullPath);
          }
        } catch {
          // Skip transient entry
        }
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'cleanupStaleCacheFiles skipped: %{public}s', JSON.stringify(err));
    } finally {
      this.cacheCleanupRunning = false;
    }
  }

  // ---- Sandbox Binary Streaming Registry (`https://orca.harmony.local/__sandbox-media/<token>`) ----

  private generateSandboxToken(): string {
    try {
      const rand = cryptoFramework.createRandom();
      const bytes = rand.generateRandomSync(16).data;
      let hex = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      return hex;
    } catch {
      const seq = (this.sandboxFileSeq++).toString(16).padStart(8, '0');
      const ts = Date.now().toString(16).padStart(12, '0');
      const rnd = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
      return `${ts}${seq}${rnd}0000`.substring(0, 32);
    }
  }

  private evictStaleSandboxMedia(): void {
    const now = Date.now();
    const expiredTokens: Array<string> = [];
    this.sandboxMediaRegistry.forEach((entry: SandboxMediaEntry, token: string) => {
      if (now - entry.createdAt > SANDBOX_MEDIA_TTL_MS) {
        expiredTokens.push(token);
      }
    });
    for (let i = 0; i < expiredTokens.length; i++) {
      const token = expiredTokens[i];
      const entry = this.sandboxMediaRegistry.get(token);
      this.sandboxMediaRegistry.delete(token);
      if (entry) {
        try {
          fileIo.unlinkSync(entry.path);
        } catch {
          // Ignore already removed file
        }
      }
    }
    while (this.sandboxMediaRegistry.size >= MAX_SANDBOX_MEDIA_ENTRIES) {
      const firstKey = this.sandboxMediaRegistry.keys().next().value as string | undefined;
      if (!firstKey) {
        break;
      }
      const oldest = this.sandboxMediaRegistry.get(firstKey);
      this.sandboxMediaRegistry.delete(firstKey);
      if (oldest) {
        try {
          fileIo.unlinkSync(oldest.path);
        } catch {
          // Ignore already removed file
        }
      }
    }
  }

  private registerSandboxMedia(path: string, mimeType: string, name: string, size: number): string {
    this.evictStaleSandboxMedia();
    const token = this.generateSandboxToken();
    const entry: SandboxMediaEntry = {
      path: path,
      mimeType: mimeType,
      name: name,
      size: size,
      createdAt: Date.now()
    };
    this.sandboxMediaRegistry.set(token, entry);
    return `${VIRTUAL_ORIGIN}/${SANDBOX_MEDIA_ROUTE_PREFIX}${token}`;
  }

  resolveSandboxMedia(token: string): SandboxMediaEntry | null {
    if (!/^[0-9a-f]{32}$/.test(token)) {
      return null;
    }
    const entry = this.sandboxMediaRegistry.get(token);
    if (!entry) {
      return null;
    }
    if (Date.now() - entry.createdAt > SANDBOX_MEDIA_TTL_MS) {
      this.sandboxMediaRegistry.delete(token);
      try {
        fileIo.unlinkSync(entry.path);
      } catch {
        // Ignore
      }
      return null;
    }
    try {
      if (!fileIo.accessSync(entry.path)) {
        this.sandboxMediaRegistry.delete(token);
        return null;
      }
    } catch {
      return null;
    }
    return entry;
  }

  evictStaleMediaOnMemoryPressure(critical: boolean): void {
    this.evictStaleWriteStreams();
    if (critical) {
      this.cleanupAllSandboxMedia();
      this.cleanupStaleCacheFiles();
    } else {
      this.evictStaleSandboxMedia();
    }
  }

  cleanupAllSandboxMedia(): void {
    this.sandboxMediaRegistry.forEach((entry: SandboxMediaEntry) => {
      try {
        fileIo.unlinkSync(entry.path);
      } catch {
        // Ignore
      }
    });
    this.sandboxMediaRegistry.clear();
  }

  // ---- Chunked Sandbox Stream Writer (avoids whole-file base64 JSBridge copies) ----

  private closeAndUnlinkStream(stream: ActiveWriteStream): void {
    if (stream.fd >= 0) {
      try {
        fileIo.closeSync(stream.fd);
      } catch {
        // Ignore close error
      }
      stream.fd = -1;
    }
    try {
      fileIo.unlinkSync(stream.path);
    } catch {
      // Ignore missing temp file
    }
  }

  private evictStaleWriteStreams(): void {
    const now = Date.now();
    const expired: Array<string> = [];
    this.activeWriteStreams.forEach((stream: ActiveWriteStream, streamId: string) => {
      if (now - stream.createdAt > WRITE_STREAM_TTL_MS) {
        expired.push(streamId);
      }
    });
    for (let i = 0; i < expired.length; i++) {
      const id = expired[i];
      const stream = this.activeWriteStreams.get(id);
      this.activeWriteStreams.delete(id);
      if (stream) {
        this.closeAndUnlinkStream(stream);
      }
    }
  }

  cleanupAllWriteStreams(): void {
    this.activeWriteStreams.forEach((stream: ActiveWriteStream) => {
      this.closeAndUnlinkStream(stream);
    });
    this.activeWriteStreams.clear();
  }

  streamOpen(fileName: string, mimeType: string, expectedSize?: number): StreamOpenPayload {
    this.evictStaleWriteStreams();
    if (
      typeof expectedSize === 'number' &&
      Number.isFinite(expectedSize) &&
      expectedSize > MAX_SANDBOX_MEDIA_FILE_BYTES
    ) {
      throw new Error(
        `File size (${expectedSize} bytes) exceeds maximum supported limit (${MAX_SANDBOX_MEDIA_FILE_BYTES} bytes)`
      );
    }
    if (this.activeWriteStreams.size >= MAX_OPEN_WRITE_STREAMS) {
      const oldestKey = this.activeWriteStreams.keys().next().value as string | undefined;
      if (oldestKey) {
        const oldest = this.activeWriteStreams.get(oldestKey);
        this.activeWriteStreams.delete(oldestKey);
        if (oldest) {
          this.closeAndUnlinkStream(oldest);
        }
      }
    }
    const safeName = this.sanitizeCacheFileName(fileName, 'document');
    const safeMime = mimeType && mimeType.length > 0 ? mimeType : this.guessMimeType(safeName, 'application/octet-stream');
    const path = `${this.context.cacheDir}/orca_stream_${Date.now()}_${this.sandboxFileSeq++}_${safeName}`;
    const opened = fileIo.openSync(
      path,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
    );
    const streamId = this.generateSandboxToken();
    const stream: ActiveWriteStream = {
      fd: opened.fd,
      path: path,
      fileName: safeName,
      mimeType: safeMime,
      bytesWritten: 0,
      createdAt: Date.now()
    };
    this.activeWriteStreams.set(streamId, stream);
    return { streamId: streamId };
  }

  streamWrite(streamId: string, chunkBase64: string): StreamWritePayload {
    if (!/^[0-9a-f]{32}$/.test(streamId)) {
      throw new Error('Invalid streamId');
    }
    const stream = this.activeWriteStreams.get(streamId);
    if (!stream || stream.fd < 0) {
      throw new Error('Stream handle not found or closed');
    }
    if (!chunkBase64 || chunkBase64.length === 0) {
      return { ok: true, bytesWritten: stream.bytesWritten };
    }
    let bytes: Uint8Array;
    try {
      bytes = this.base64Helper.decodeSync(chunkBase64);
    } catch (err) {
      this.activeWriteStreams.delete(streamId);
      this.closeAndUnlinkStream(stream);
      throw err instanceof Error ? err : new Error('Invalid base64 stream chunk');
    }
    if (bytes.byteLength > MAX_STREAM_CHUNK_BYTES) {
      this.activeWriteStreams.delete(streamId);
      this.closeAndUnlinkStream(stream);
      throw new Error('Stream chunk exceeds maximum allowed size');
    }
    if (stream.bytesWritten + bytes.byteLength > MAX_SANDBOX_MEDIA_FILE_BYTES) {
      this.activeWriteStreams.delete(streamId);
      this.closeAndUnlinkStream(stream);
      throw new Error(
        `Stream exceeds maximum supported limit (${MAX_SANDBOX_MEDIA_FILE_BYTES} bytes)`
      );
    }
    try {
      const exactBuffer =
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer
          : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      fileIo.writeSync(stream.fd, exactBuffer);
      stream.bytesWritten += bytes.byteLength;
      return { ok: true, bytesWritten: stream.bytesWritten };
    } catch (writeErr) {
      this.activeWriteStreams.delete(streamId);
      this.closeAndUnlinkStream(stream);
      throw writeErr instanceof Error ? writeErr : new Error(JSON.stringify(writeErr));
    }
  }

  streamAbort(streamId: string): OkPayload {
    if (!/^[0-9a-f]{32}$/.test(streamId)) {
      return { ok: false, reason: 'invalid-stream-id' };
    }
    const stream = this.activeWriteStreams.get(streamId);
    if (!stream) {
      return { ok: true };
    }
    this.activeWriteStreams.delete(streamId);
    this.closeAndUnlinkStream(stream);
    return { ok: true };
  }

  async streamCommit(streamId: string, action: string): Promise<OkPayload> {
    if (!/^[0-9a-f]{32}$/.test(streamId)) {
      return { ok: false, reason: 'invalid-stream-id' };
    }
    const stream = this.activeWriteStreams.get(streamId);
    if (!stream) {
      return { ok: false, reason: 'stream-not-found' };
    }
    this.activeWriteStreams.delete(streamId);
    if (stream.fd >= 0) {
      try {
        fileIo.closeSync(stream.fd);
      } catch {
        // Ignore close error
      }
      stream.fd = -1;
    }
    if (action === 'openDocument') {
      return await this.openDocumentAtPath(stream.path, stream.mimeType, stream.fileName);
    }
    if (action === 'shareFile') {
      try {
        return await this.showSystemShareForPath(stream.path, stream.mimeType, stream.fileName);
      } catch (err) {
        hilog.error(DOMAIN, TAG, 'streamCommit shareFile failed: %{public}s', JSON.stringify(err));
        try {
          fileIo.unlinkSync(stream.path);
        } catch {
          // Ignore cleanup failure
        }
        return { ok: false, reason: 'failed' };
      }
    }
    if (action === 'saveImageToGallery') {
      return await this.saveImageFileToGallery(stream.path, stream.mimeType, stream.fileName, true);
    }
    if (action === 'saveVideoToGallery') {
      return await this.saveVideoFileToGallery(stream.path, stream.mimeType, stream.fileName, true);
    }
    try {
      fileIo.unlinkSync(stream.path);
    } catch {
      // Ignore cleanup failure
    }
    return { ok: false, reason: 'unsupported-action' };
  }

  private sanitizeCacheFileName(rawName: string, fallback: string): string {
    const cleaned = rawName
      .replace(/[\/\\:*?"<>|\x00-\x1f]/g, '_')
      .replace(/^\.+/, '_')
      .trim();
    return cleaned.length > 0 ? cleaned : fallback;
  }

  private async copyUriToCacheFile(sourceUri: string, targetName: string): Promise<CopiedFileResult> {
    const srcFile = await fileIo.open(sourceUri, fileIo.OpenMode.READ_ONLY);
    let dstFile: fileIo.File | null = null;
    let dstPath = '';
    try {
      const stat = await fileIo.stat(srcFile.fd);
      if (stat.size > MAX_SANDBOX_MEDIA_FILE_BYTES) {
        throw new Error(
          `File size (${stat.size} bytes) exceeds maximum supported limit (${MAX_SANDBOX_MEDIA_FILE_BYTES} bytes)`
        );
      }
      const safeName = this.sanitizeCacheFileName(targetName, 'media');
      dstPath = `${this.context.cacheDir}/orca_media_${Date.now()}_${this.sandboxFileSeq++}_${safeName}`;
      dstFile = await fileIo.open(
        dstPath,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
      );
      let totalWritten = 0;
      const chunkBuf = new ArrayBuffer(COPY_CHUNK_BYTES);
      while (true) {
        const n = await fileIo.read(srcFile.fd, chunkBuf);
        if (n <= 0) {
          break;
        }
        if (n === COPY_CHUNK_BYTES) {
          await fileIo.write(dstFile.fd, chunkBuf);
        } else {
          await fileIo.write(dstFile.fd, chunkBuf.slice(0, n));
        }
        totalWritten += n;
      }
      return { path: dstPath, size: totalWritten };
    } catch (err) {
      if (dstPath.length > 0) {
        try {
          await fileIo.unlink(dstPath);
        } catch {
          // Ignore cleanup error
        }
      }
      throw err instanceof Error ? err : new Error(JSON.stringify(err));
    } finally {
      if (dstFile !== null) {
        try {
          await fileIo.close(dstFile);
        } catch {
          // Ignore close cleanup error
        }
      }
      try {
        await fileIo.close(srcFile);
      } catch {
        // Ignore close cleanup error
      }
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
    if (lower.endsWith('.heic') || lower.endsWith('.heif')) {
      return 'image/heif';
    }
    if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) {
      return 'video/mp4';
    }
    if (lower.endsWith('.mov')) {
      return 'video/quicktime';
    }
    if (lower.endsWith('.webm')) {
      return 'video/webm';
    }
    if (lower.endsWith('.pdf')) {
      return 'application/pdf';
    }
    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      return 'text/plain';
    }
    return fallback;
  }

  private isWebSafeImageMime(mimeType: string): boolean {
    const lower = mimeType.toLowerCase();
    return (
      lower === 'image/jpeg' ||
      lower === 'image/jpg' ||
      lower === 'image/png' ||
      lower === 'image/webp' ||
      lower === 'image/gif'
    );
  }

  private replaceExtensionWithJpg(name: string): string {
    const dotIdx = name.lastIndexOf('.');
    if (dotIdx > 0) {
      return `${name.substring(0, dotIdx)}.jpg`;
    }
    return `${name}.jpg`;
  }

  private async stagePhotoToSandbox(sourceUri: string, fallbackName: string): Promise<StagedImageInfo> {
    const rawName = this.extractFileName(sourceUri, fallbackName);
    const copied = await this.copyUriToCacheFile(sourceUri, rawName);
    let finalPath = copied.path;
    let finalSize = copied.size;
    let finalName = rawName;
    let finalMime = this.guessMimeType(rawName, 'image/jpeg');
    let width = 0;
    let height = 0;

    let imgSource: image.ImageSource | null = null;
    try {
      imgSource = image.createImageSource(copied.path);
      const info = await imgSource.getImageInfo();
      if (info && info.size) {
        width = info.size.width;
        height = info.size.height;
      }
      if (info && info.mimeType && info.mimeType.length > 0) {
        finalMime = info.mimeType;
      }
      const lowerName = rawName.toLowerCase();
      const needsJpegTranscode =
        lowerName.endsWith('.heic') ||
        lowerName.endsWith('.heif') ||
        !this.isWebSafeImageMime(finalMime);
      if (needsJpegTranscode) {
        const packer = image.createImagePacker();
        try {
          const packed = await packer.packToData(imgSource, {
            format: 'image/jpeg',
            quality: 92
          });
          const jpgName = this.replaceExtensionWithJpg(rawName);
          const safeJpgName = this.sanitizeCacheFileName(jpgName, 'image.jpg');
          const jpgPath = `${this.context.cacheDir}/orca_media_${Date.now()}_${this.sandboxFileSeq++}_${safeJpgName}`;
          const dstFile = await fileIo.open(
            jpgPath,
            fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
          );
          try {
            await fileIo.write(dstFile.fd, packed);
          } finally {
            await fileIo.close(dstFile);
          }
          try {
            await fileIo.unlink(copied.path);
          } catch {
            // Ignore temp cleanup failure
          }
          finalPath = jpgPath;
          finalSize = packed.byteLength;
          finalName = jpgName;
          finalMime = 'image/jpeg';
        } finally {
          packer.release();
        }
      }
    } catch (inspectErr) {
      hilog.warn(
        DOMAIN,
        TAG,
        'ImageKit inspect/transcode skipped for %{public}s: %{public}s',
        rawName,
        JSON.stringify(inspectErr)
      );
    } finally {
      if (imgSource) {
        imgSource.release();
      }
    }

    return {
      path: finalPath,
      name: finalName,
      mimeType: finalMime,
      size: finalSize,
      width: width,
      height: height
    };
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
      let oversizeError: Error | null = null;
      for (let i = 0; i < selectResult.photoUris.length; i++) {
        const uri = selectResult.photoUris[i];
        try {
          const staged = await this.stagePhotoToSandbox(uri, `image_${i}.jpg`);
          const streamUrl = this.registerSandboxMedia(
            staged.path,
            staged.mimeType,
            staged.name,
            staged.size
          );
          assets.push({
            uri: streamUrl,
            name: staged.name,
            mimeType: staged.mimeType,
            size: staged.size,
            width: staged.width,
            height: staged.height,
            base64: ''
          });
        } catch (readErr) {
          if (readErr instanceof Error && readErr.message.includes('exceeds maximum supported limit')) {
            oversizeError = readErr;
          }
          hilog.warn(DOMAIN, TAG, 'Failed staging picked photo %{public}s: %{public}s', uri, JSON.stringify(readErr));
        }
      }
      if (oversizeError !== null && assets.length === 0) {
        throw oversizeError;
      }
      return { canceled: assets.length === 0, assets: assets };
    } catch (err) {
      if (err instanceof Error && err.message.includes('exceeds maximum supported limit')) {
        throw err;
      }
      hilog.warn(DOMAIN, TAG, 'PhotoViewPicker canceled or failed: %{public}s', JSON.stringify(err));
      return { canceled: true, assets: [] };
    }
  }

  private resolveCameraPositionsForCapture(): Array<camera.CameraPosition> | null {
    try {
      if (!canIUse('SystemCapability.Multimedia.Camera.Core')) {
        return [];
      }
      const manager = camera.getCameraManager(this.context);
      const cameras = manager.getSupportedCameras();
      if (!Array.isArray(cameras) || cameras.length === 0) {
        return [];
      }
      let hasBack = false;
      let hasFront = false;
      let hasUnspecified = false;
      for (let i = 0; i < cameras.length; i++) {
        const pos = cameras[i].cameraPosition;
        if (pos === camera.CameraPosition.CAMERA_POSITION_BACK) {
          hasBack = true;
        } else if (pos === camera.CameraPosition.CAMERA_POSITION_FRONT) {
          hasFront = true;
        } else if (pos === camera.CameraPosition.CAMERA_POSITION_UNSPECIFIED) {
          hasUnspecified = true;
        }
      }
      const ordered: Array<camera.CameraPosition> = [];
      if (hasBack) {
        ordered.push(camera.CameraPosition.CAMERA_POSITION_BACK);
      }
      if (hasFront) {
        ordered.push(camera.CameraPosition.CAMERA_POSITION_FRONT);
      }
      if (hasUnspecified) {
        ordered.push(camera.CameraPosition.CAMERA_POSITION_UNSPECIFIED);
      }
      if (ordered.length === 0) {
        ordered.push(cameras[0].cameraPosition);
      }
      return ordered;
    } catch (probeErr) {
      hilog.warn(DOMAIN, TAG, 'Camera list probe skipped: %{public}s', JSON.stringify(probeErr));
      return null;
    }
  }

  async takePhoto(): Promise<PickMediaResultPayload> {
    const probedPositions = this.resolveCameraPositionsForCapture();
    if (probedPositions !== null && probedPositions.length === 0) {
      return {
        canceled: true,
        assets: [],
        reason: 'no-camera',
        errorMessage: '当前设备未检测到可用摄像头'
      };
    }
    const candidatePositions: Array<camera.CameraPosition> =
      probedPositions !== null
        ? probedPositions
        : [
            camera.CameraPosition.CAMERA_POSITION_BACK,
            camera.CameraPosition.CAMERA_POSITION_FRONT,
            camera.CameraPosition.CAMERA_POSITION_UNSPECIFIED
          ];

    const captureName = `orca_cam_${Date.now()}_${this.sandboxFileSeq++}.jpg`;
    const capturePath = `${this.context.cacheDir}/${captureName}`;
    try {
      // Pre-create writable sandbox file as required by HarmonyOS cameraPicker.PickerProfile.saveUri.
      const placeholder = fileIo.openSync(
        capturePath,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
      );
      fileIo.closeSync(placeholder);

      const saveUri = fileUri.getUriFromPath(capturePath);
      let result: cameraPicker.PickerResult | null = null;
      let lastError: Object | null = null;
      for (let i = 0; i < candidatePositions.length; i++) {
        const position = candidatePositions[i];
        try {
          const profile: cameraPicker.PickerProfile = {
            cameraPosition: position,
            saveUri: saveUri
          };
          result = await cameraPicker.pick(
            this.context,
            [cameraPicker.PickerMediaType.PHOTO],
            profile
          );
          lastError = null;
          break;
        } catch (pickErr) {
          lastError = pickErr;
          hilog.warn(
            DOMAIN,
            TAG,
            'cameraPicker failed for position=%{public}d: %{public}s',
            Number(position),
            JSON.stringify(pickErr)
          );
        }
      }

      if (result === null) {
        try {
          fileIo.unlinkSync(capturePath);
        } catch {
          // Ignore cleanup
        }
        return {
          canceled: true,
          assets: [],
          reason: 'failed',
          errorMessage: '无法启动系统相机'
        };
      }
      if (lastError !== null || result.resultCode !== 0 || !result.resultUri || result.resultUri.length === 0) {
        try {
          fileIo.unlinkSync(capturePath);
        } catch {
          // Ignore cleanup
        }
        return { canceled: true, assets: [], reason: 'canceled' };
      }
      const staged = await this.stagePhotoToSandbox(result.resultUri, captureName);
      // Remove initial capture file if stagePhotoToSandbox produced a distinct path.
      if (staged.path !== capturePath) {
        try {
          fileIo.unlinkSync(capturePath);
        } catch {
          // Ignore cleanup
        }
      }
      const streamUrl = this.registerSandboxMedia(
        staged.path,
        staged.mimeType,
        staged.name,
        staged.size
      );
      return {
        canceled: false,
        assets: [
          {
            uri: streamUrl,
            name: staged.name,
            mimeType: staged.mimeType,
            size: staged.size,
            width: staged.width,
            height: staged.height,
            base64: ''
          }
        ]
      };
    } catch (err) {
      try {
        fileIo.unlinkSync(capturePath);
      } catch {
        // Ignore cleanup
      }
      hilog.warn(DOMAIN, TAG, 'cameraPicker failed unexpectedly: %{public}s', JSON.stringify(err));
      return {
        canceled: true,
        assets: [],
        reason: 'failed',
        errorMessage: '无法启动系统相机'
      };
    }
  }

  private mapMimeTypesToSuffixFilters(mimeTypes?: string[]): Array<string> {
    if (!mimeTypes || mimeTypes.length === 0) {
      return [];
    }
    const suffixes: Array<string> = [];
    for (let i = 0; i < mimeTypes.length; i++) {
      const raw = mimeTypes[i].trim().toLowerCase();
      if (raw.length === 0 || raw === '*/*' || raw === '*') {
        return [];
      }
      if (raw === 'image/*') {
        suffixes.push('.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic', '.heif', '.bmp', '.svg');
      } else if (raw === 'text/*') {
        suffixes.push('.txt', '.md', '.json', '.csv', '.xml', '.html', '.css', '.js', '.ts');
      } else if (raw === 'application/pdf') {
        suffixes.push('.pdf');
      } else if (raw === 'application/json') {
        suffixes.push('.json');
      } else if (raw === 'text/plain') {
        suffixes.push('.txt', '.md', '.log');
      } else if (raw === 'text/csv') {
        suffixes.push('.csv');
      } else if (raw === 'image/png') {
        suffixes.push('.png');
      } else if (raw === 'image/jpeg') {
        suffixes.push('.jpg', '.jpeg');
      } else if (raw === 'image/webp') {
        suffixes.push('.webp');
      } else if (raw === 'image/gif') {
        suffixes.push('.gif');
      } else if (raw.startsWith('.')) {
        suffixes.push(raw);
      } else {
        // Unknown specific MIME type: avoid over-filtering so user can still pick the file.
        return [];
      }
    }
    return suffixes;
  }

  async pickDocuments(multiple: boolean, mimeTypes?: string[]): Promise<PickMediaResultPayload> {
    const docPicker = new picker.DocumentViewPicker(this.context);
    const selectOptions = new picker.DocumentSelectOptions();
    selectOptions.maxSelectNumber = multiple ? 10 : 1;
    const suffixFilters = this.mapMimeTypesToSuffixFilters(mimeTypes);
    if (suffixFilters.length > 0) {
      selectOptions.fileSuffixFilters = suffixFilters;
    }

    try {
      const uris = await docPicker.select(selectOptions);
      if (!uris || uris.length === 0) {
        return { canceled: true, assets: [] };
      }
      const assets: PickedMediaAssetPayload[] = [];
      let oversizeError: Error | null = null;
      for (let i = 0; i < uris.length; i++) {
        const uri = uris[i];
        try {
          const name = this.extractFileName(uri, `file_${i}`);
          const copied = await this.copyUriToCacheFile(uri, name);
          const mimeType = this.guessMimeType(name, 'application/octet-stream');
          const streamUrl = this.registerSandboxMedia(copied.path, mimeType, name, copied.size);
          assets.push({
            uri: streamUrl,
            name: name,
            mimeType: mimeType,
            size: copied.size,
            width: 0,
            height: 0,
            base64: ''
          });
        } catch (readErr) {
          if (readErr instanceof Error && readErr.message.includes('exceeds maximum supported limit')) {
            oversizeError = readErr;
          }
          hilog.warn(DOMAIN, TAG, 'Failed staging picked doc %{public}s: %{public}s', uri, JSON.stringify(readErr));
        }
      }
      if (oversizeError !== null && assets.length === 0) {
        throw oversizeError;
      }
      return { canceled: assets.length === 0, assets: assets };
    } catch (err) {
      if (err instanceof Error && err.message.includes('exceeds maximum supported limit')) {
        throw err;
      }
      hilog.warn(DOMAIN, TAG, 'DocumentViewPicker canceled or failed: %{public}s', JSON.stringify(err));
      return { canceled: true, assets: [] };
    }
  }

  // ---- Save Image / Video to Gallery (zero restricted ACL via showAssetsCreationDialog) ----

  private sanitizeGalleryTitle(fileName: string, fallbackPrefix: string): string {
    const withoutExt = fileName.replace(/\.[^.]+$/, '');
    const cleaned = withoutExt
      .replace(/[\\/:*?"'`<>|{}\[\]\x00-\x1f]/g, '_')
      .trim();
    const base = cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
    return base.length > 200 ? base.substring(0, 200) : base;
  }

  private inferVideoExtension(fileName: string, mimeType: string): string {
    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith('.mov')) {
      return 'mov';
    }
    if (lowerName.endsWith('.webm')) {
      return 'webm';
    }
    if (lowerName.endsWith('.m4v')) {
      return 'm4v';
    }
    if (lowerName.endsWith('.mp4')) {
      return 'mp4';
    }
    const lowerMime = mimeType.toLowerCase();
    if (lowerMime.includes('quicktime')) {
      return 'mov';
    }
    if (lowerMime.includes('webm')) {
      return 'webm';
    }
    return 'mp4';
  }

  private async saveMediaFileToGallery(
    tempPath: string,
    photoType: photoAccessHelper.PhotoType,
    ext: string,
    fileName: string,
    unlinkAfter: boolean
  ): Promise<OkPayload> {
    try {
      const safeName = fileName && fileName.length > 0 ? fileName : `orca_${Date.now()}.${ext}`;
      const phAccessHelper = photoAccessHelper.getPhotoAccessHelper(this.context);
      const srcUri = fileUri.getUriFromPath(tempPath);
      const creationConfigs: Array<photoAccessHelper.PhotoCreationConfig> = [
        {
          title: this.sanitizeGalleryTitle(safeName, 'orca'),
          fileNameExtension: ext,
          photoType: photoType,
          subtype: photoAccessHelper.PhotoSubtype.DEFAULT
        }
      ];
      const desUris = await phAccessHelper.showAssetsCreationDialog([srcUri], creationConfigs);
      if (!desUris || desUris.length === 0) {
        return { ok: false, reason: 'photos-access-denied' };
      }

      const srcFile = await fileIo.open(tempPath, fileIo.OpenMode.READ_ONLY);
      let dstFile: fileIo.File | null = null;
      try {
        dstFile = await fileIo.open(desUris[0], fileIo.OpenMode.WRITE_ONLY);
        const chunkBuf = new ArrayBuffer(COPY_CHUNK_BYTES);
        while (true) {
          const n = await fileIo.read(srcFile.fd, chunkBuf);
          if (n <= 0) {
            break;
          }
          if (n === COPY_CHUNK_BYTES) {
            await fileIo.write(dstFile.fd, chunkBuf);
          } else {
            await fileIo.write(dstFile.fd, chunkBuf.slice(0, n));
          }
        }
      } finally {
        if (dstFile !== null) {
          try {
            await fileIo.close(dstFile);
          } catch {
            // Ignore close cleanup error
          }
        }
        try {
          await fileIo.close(srcFile);
        } catch {
          // Ignore close cleanup error
        }
      }
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'saveMediaFileToGallery failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    } finally {
      if (unlinkAfter && tempPath.length > 0) {
        try {
          await fileIo.unlink(tempPath);
        } catch {
          // Ignore best-effort temp cleanup error
        }
      }
    }
  }

  private async saveImageFileToGallery(
    tempPath: string,
    mimeType: string,
    fileName: string,
    unlinkAfter: boolean
  ): Promise<OkPayload> {
    const ext = mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png';
    return await this.saveMediaFileToGallery(
      tempPath,
      photoAccessHelper.PhotoType.IMAGE,
      ext,
      fileName,
      unlinkAfter
    );
  }

  private async saveVideoFileToGallery(
    tempPath: string,
    mimeType: string,
    fileName: string,
    unlinkAfter: boolean
  ): Promise<OkPayload> {
    const ext = this.inferVideoExtension(fileName, mimeType);
    return await this.saveMediaFileToGallery(
      tempPath,
      photoAccessHelper.PhotoType.VIDEO,
      ext,
      fileName,
      unlinkAfter
    );
  }

  async saveImageToGallery(base64: string, mimeType: string, fileName: string): Promise<OkPayload> {
    let tempPath = '';
    try {
      const ext = mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png';
      const safeName = fileName && fileName.length > 0 ? fileName : `orca_${Date.now()}.${ext}`;
      tempPath = `${this.context.cacheDir}/${this.sanitizeCacheFileName(safeName, `orca_${Date.now()}.${ext}`)}`;
      const bytes = this.base64Helper.decodeSync(base64);

      const exactBuffer =
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer
          : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const tempFile = await fileIo.open(
        tempPath,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
      );
      try {
        await fileIo.write(tempFile.fd, exactBuffer);
      } finally {
        await fileIo.close(tempFile);
      }
      return await this.saveImageFileToGallery(tempPath, mimeType, safeName, true);
    } catch (err) {
      if (tempPath.length > 0) {
        try {
          await fileIo.unlink(tempPath);
        } catch {
          // Ignore cleanup failure
        }
      }
      hilog.error(DOMAIN, TAG, 'saveImageToGallery failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }

  // ---- System Share & File Preview ----

  private async stageBase64ToCache(base64: string, fileName: string): Promise<string> {
    const safeName = this.sanitizeCacheFileName(fileName, 'file');
    const path = `${this.context.cacheDir}/share_${Date.now()}_${safeName}`;
    const bytes = this.base64Helper.decodeSync(base64);
    const exactBuffer =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const file = await fileIo.open(
      path,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
    );
    try {
      await fileIo.write(file.fd, exactBuffer);
    } finally {
      await fileIo.close(file);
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
    if (lower.startsWith('video/')) {
      return uniformTypeDescriptor.UniformDataType.VIDEO;
    }
    if (lower.startsWith('text/')) {
      return uniformTypeDescriptor.UniformDataType.PLAIN_TEXT;
    }
    return uniformTypeDescriptor.UniformDataType.FILE;
  }

  private async showSystemShareForPath(
    cachedPath: string,
    mimeType: string,
    fileName: string
  ): Promise<OkPayload> {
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
  }

  async shareFile(base64: string, mimeType: string, fileName: string): Promise<OkPayload> {
    try {
      const cachedPath = await this.stageBase64ToCache(base64, fileName);
      return await this.showSystemShareForPath(cachedPath, mimeType, fileName);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'shareFile failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }

  async shareText(title: string, text: string, shareUrl: string): Promise<OkPayload> {
    try {
      const content = text.length > 0 ? text : shareUrl;
      if (content.length === 0) {
        return { ok: false, reason: 'empty-content' };
      }
      const isUrlOnly = text.length === 0 && shareUrl.length > 0;
      const sharedData = new systemShare.SharedData({
        utd: isUrlOnly
          ? uniformTypeDescriptor.UniformDataType.HYPERLINK
          : uniformTypeDescriptor.UniformDataType.PLAIN_TEXT,
        content: content,
        title: title.length > 0 ? title : 'Orcea',
        description: content.length > 120 ? content.substring(0, 120) : content
      });
      const controller = new systemShare.ShareController(sharedData);
      await controller.show(this.context, {
        selectionMode: systemShare.SelectionMode.SINGLE,
        previewMode: systemShare.SharePreviewMode.DEFAULT
      });
      return { ok: true };
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'shareText failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }

  private async openDocumentAtPath(
    cachedPath: string,
    mimeType: string,
    fileName: string
  ): Promise<OkPayload> {
    try {
      const uri = fileUri.getUriFromPath(cachedPath);
      let canPreview = false;
      try {
        canPreview = await filePreview.canPreview(this.context, uri);
      } catch {
        canPreview = false;
      }
      if (canPreview) {
        try {
          const info: filePreview.PreviewInfo = {
            title: fileName,
            uri: uri,
            mimeType: mimeType
          };
          await filePreview.openPreview(this.context, info);
          return { ok: true };
        } catch (previewErr) {
          hilog.warn(
            DOMAIN,
            TAG,
            'filePreview.openPreview failed for %{public}s, falling back to external viewer/share: %{public}s',
            fileName,
            JSON.stringify(previewErr)
          );
        }
      }

      // Fallback 1: hand off to an installed viewer app (e.g. WPS / Office / Files) with read URI grant.
      try {
        const viewWant: Want = {
          action: 'ohos.want.action.viewData',
          uri: uri,
          type: mimeType,
          flags: wantConstant.Flags.FLAG_AUTH_READ_URI_PERMISSION
        };
        await this.context.startAbility(viewWant);
        return { ok: true };
      } catch (viewErr) {
        hilog.info(
          DOMAIN,
          TAG,
          'viewData handoff unavailable for %{public}s, falling back to system share: %{public}s',
          fileName,
          JSON.stringify(viewErr)
        );
      }

      // Fallback 2: present HarmonyOS system share sheet so user can open/save in any capable app.
      return await this.showSystemShareForPath(cachedPath, mimeType, fileName);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'openDocumentAtPath failed: %{public}s', JSON.stringify(err));
      try {
        fileIo.unlinkSync(cachedPath);
      } catch {
        // Ignore cleanup failure
      }
      return { ok: false, reason: 'failed' };
    }
  }

  async openDocument(base64: string, mimeType: string, fileName: string): Promise<OkPayload> {
    try {
      const cachedPath = await this.stageBase64ToCache(base64, fileName);
      return await this.openDocumentAtPath(cachedPath, mimeType, fileName);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'openDocument failed: %{public}s', JSON.stringify(err));
      return { ok: false, reason: 'failed' };
    }
  }
}
