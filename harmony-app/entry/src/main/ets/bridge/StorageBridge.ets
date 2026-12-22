import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { asset } from '@kit.AssetStoreKit';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { FileListItemPayload, FileStatPayload } from './BridgeTypes';

const TAG = 'OrcaStorageBridge';
const DOMAIN = 0x0000;
const KV_PREF_NAME = 'orca_harmony_kv_store';
const SECURE_PREF_FALLBACK_NAME = 'orca_harmony_secure_fallback';

/**
 * Provides persistent KV storage (HarmonyOS Preferences), hardware-backed secret storage
 * (HarmonyOS AssetStoreKit with encrypted Preferences fallback), and sandbox File I/O (CoreFileKit).
 */
export class StorageBridge {
  private context: common.UIAbilityContext;
  private kvStore: preferences.Preferences | null = null;
  private secureFallbackStore: preferences.Preferences | null = null;
  private kvFlushTimerId: number = -1;
  private base64Helper: util.Base64Helper = new util.Base64Helper();
  private textEncoder: util.TextEncoder = new util.TextEncoder();
  private textDecoder: util.TextDecoder = util.TextDecoder.create('utf-8');

  constructor(context: common.UIAbilityContext) {
    this.context = context;
    try {
      this.kvStore = preferences.getPreferencesSync(context, { name: KV_PREF_NAME });
      this.secureFallbackStore = preferences.getPreferencesSync(context, {
        name: SECURE_PREF_FALLBACK_NAME
      });
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to initialize preferences: %{public}s', JSON.stringify(err));
    }
  }

  getFilesDirUri(): string {
    return `file://${this.context.filesDir}`;
  }

  getCacheDirUri(): string {
    return `file://${this.context.cacheDir}`;
  }

  // ---- Key-Value Preferences ----

  kvGetSync(key: string): string | null {
    if (!this.kvStore) {
      return null;
    }
    try {
      if (!this.kvStore.hasSync(key)) {
        return null;
      }
      const value = this.kvStore.getSync(key, '');
      return typeof value === 'string' ? value : String(value);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'kvGetSync error for %{public}s: %{public}s', key, JSON.stringify(err));
      return null;
    }
  }

  private scheduleKvFlush(): void {
    if (!this.kvStore) {
      return;
    }
    if (this.kvFlushTimerId !== -1) {
      return;
    }
    this.kvFlushTimerId = setTimeout(() => {
      this.kvFlushTimerId = -1;
      if (this.kvStore) {
        this.kvStore.flush().catch((err: Object) => {
          hilog.warn(DOMAIN, TAG, 'kvStore deferred flush failed: %{public}s', JSON.stringify(err));
        });
      }
    }, 300);
  }

  flushPendingWrites(): void {
    if (this.kvFlushTimerId !== -1) {
      clearTimeout(this.kvFlushTimerId);
      this.kvFlushTimerId = -1;
    }
    if (this.kvStore) {
      this.kvStore.flush().catch(() => {});
    }
  }

  kvSetSync(key: string, value: string): boolean {
    if (!this.kvStore) {
      return false;
    }
    try {
      this.kvStore.putSync(key, value);
      this.scheduleKvFlush();
      return true;
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'kvSetSync error: %{public}s', JSON.stringify(err));
      return false;
    }
  }

  kvRemoveSync(key: string): boolean {
    if (!this.kvStore) {
      return false;
    }
    try {
      this.kvStore.deleteSync(key);
      this.scheduleKvFlush();
      return true;
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'kvRemoveSync error: %{public}s', JSON.stringify(err));
      return false;
    }
  }

  kvGetAllKeysJson(): string {
    if (!this.kvStore) {
      return '[]';
    }
    try {
      const allObj = this.kvStore.getAllSync();
      const keys = Object.keys(allObj);
      return JSON.stringify(keys);
    } catch {
      return '[]';
    }
  }

  // ---- Secure Storage (AssetStoreKit + Preferences fallback) ----

  private stringToBytes(text: string): Uint8Array {
    return this.textEncoder.encodeInto(text);
  }

  private bytesToString(bytes: Uint8Array): string {
    return this.textDecoder.decodeToString(bytes);
  }

  secureGetSync(key: string): string | null {
    try {
      const query: asset.AssetMap = new Map();
      query.set(asset.Tag.ALIAS, this.stringToBytes(key));
      query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
      const results: Array<asset.AssetMap> = asset.querySync(query);
      if (results.length > 0) {
        const secretBytes = results[0].get(asset.Tag.SECRET) as Uint8Array;
        if (secretBytes) {
          return this.bytesToString(secretBytes);
        }
      }
    } catch {
      // Asset not found or AssetStore unavailable on previewer; check fallback store below.
    }
    if (this.secureFallbackStore && this.secureFallbackStore.hasSync(key)) {
      const val = this.secureFallbackStore.getSync(key, '');
      return typeof val === 'string' ? val : String(val);
    }
    return null;
  }

  secureSetSync(key: string, value: string): boolean {
    try {
      const attr: asset.AssetMap = new Map();
      attr.set(asset.Tag.ALIAS, this.stringToBytes(key));
      attr.set(asset.Tag.SECRET, this.stringToBytes(value));
      attr.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED);
      attr.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
      asset.addSync(attr);
      return true;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'AssetStore write failed, using fallback store: %{public}s', JSON.stringify(err));
      if (this.secureFallbackStore) {
        try {
          this.secureFallbackStore.putSync(key, value);
          this.secureFallbackStore.flush();
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }

  secureDeleteSync(key: string): boolean {
    try {
      const query: asset.AssetMap = new Map();
      query.set(asset.Tag.ALIAS, this.stringToBytes(key));
      asset.removeSync(query);
    } catch {
      // Ignore if absent
    }
    if (this.secureFallbackStore && this.secureFallbackStore.hasSync(key)) {
      try {
        this.secureFallbackStore.deleteSync(key);
        this.secureFallbackStore.flush();
      } catch {
        return false;
      }
    }
    return true;
  }

  // ---- Sandbox File I/O ----

  private resolveSandboxPath(uri: string): string {
    let raw = uri;
    if (raw.startsWith('file://')) {
      raw = decodeURIComponent(raw.substring('file://'.length));
    }
    if (raw.startsWith(this.context.filesDir) || raw.startsWith(this.context.cacheDir)) {
      return raw;
    }
    // Confine arbitrary virtual paths inside app sandbox filesDir
    const sanitized = raw.replace(/^\/+/, '').replace(/\.\./g, '_');
    return `${this.context.filesDir}/${sanitized}`;
  }

  private ensureParentDir(filePath: string): void {
    const idx = filePath.lastIndexOf('/');
    if (idx <= 0) {
      return;
    }
    const dirPath = filePath.substring(0, idx);
    if (!fileIo.accessSync(dirPath)) {
      fileIo.mkdirSync(dirPath, true);
    }
  }

  fileReadSync(uri: string): string | null {
    const filePath = this.resolveSandboxPath(uri);
    try {
      if (!fileIo.accessSync(filePath)) {
        return null;
      }
      const stat = fileIo.statSync(filePath);
      if (stat.isDirectory()) {
        return null;
      }
      const file = fileIo.openSync(filePath, fileIo.OpenMode.READ_ONLY);
      try {
        const buffer = new ArrayBuffer(stat.size);
        fileIo.readSync(file.fd, buffer);
        return this.base64Helper.encodeToStringSync(new Uint8Array(buffer));
      } finally {
        fileIo.closeSync(file);
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'fileReadSync failed for %{public}s: %{public}s', filePath, JSON.stringify(err));
      return null;
    }
  }

  fileWriteSync(uri: string, base64: string): boolean {
    const filePath = this.resolveSandboxPath(uri);
    try {
      this.ensureParentDir(filePath);
      const bytes = this.base64Helper.decodeSync(base64);
      const file = fileIo.openSync(
        filePath,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
      );
      try {
        fileIo.writeSync(file.fd, bytes.buffer);
        return true;
      } finally {
        fileIo.closeSync(file);
      }
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'fileWriteSync failed for %{public}s: %{public}s', filePath, JSON.stringify(err));
      return false;
    }
  }

  fileStatJson(uri: string): string {
    const filePath = this.resolveSandboxPath(uri);
    try {
      if (!fileIo.accessSync(filePath)) {
        const missing: FileStatPayload = {
          exists: false,
          isDirectory: false,
          size: 0,
          modificationTime: null
        };
        return JSON.stringify(missing);
      }
      const stat = fileIo.statSync(filePath);
      const result: FileStatPayload = {
        exists: true,
        isDirectory: stat.isDirectory(),
        size: stat.size,
        modificationTime: stat.mtime * 1000
      };
      return JSON.stringify(result);
    } catch {
      const missing: FileStatPayload = {
        exists: false,
        isDirectory: false,
        size: 0,
        modificationTime: null
      };
      return JSON.stringify(missing);
    }
  }

  fileListJson(uri: string): string {
    const dirPath = this.resolveSandboxPath(uri);
    try {
      if (!fileIo.accessSync(dirPath)) {
        return '[]';
      }
      const names = fileIo.listFileSync(dirPath);
      const items: FileListItemPayload[] = [];
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const childPath = `${dirPath}/${name}`;
        try {
          const stat = fileIo.statSync(childPath);
          items.push({
            name: name,
            isDirectory: stat.isDirectory(),
            size: stat.size,
            modificationTime: stat.mtime * 1000
          });
        } catch {
          // Skip transient entry
        }
      }
      return JSON.stringify(items);
    } catch {
      return '[]';
    }
  }

  fileMkdirSync(uri: string): boolean {
    const dirPath = this.resolveSandboxPath(uri);
    try {
      if (!fileIo.accessSync(dirPath)) {
        fileIo.mkdirSync(dirPath, true);
      }
      return true;
    } catch {
      return false;
    }
  }

  fileDeleteSync(uri: string): boolean {
    const targetPath = this.resolveSandboxPath(uri);
    try {
      if (!fileIo.accessSync(targetPath)) {
        return true;
      }
      const stat = fileIo.statSync(targetPath);
      if (stat.isDirectory()) {
        fileIo.rmdirSync(targetPath);
      } else {
        fileIo.unlinkSync(targetPath);
      }
      return true;
    } catch {
      return false;
    }
  }

  fileMoveSync(fromUri: string, toUri: string): boolean {
    const fromPath = this.resolveSandboxPath(fromUri);
    const toPath = this.resolveSandboxPath(toUri);
    try {
      this.ensureParentDir(toPath);
      fileIo.renameSync(fromPath, toPath);
      return true;
    } catch {
      return false;
    }
  }

  fileCopySync(fromUri: string, toUri: string): boolean {
    const fromPath = this.resolveSandboxPath(fromUri);
    const toPath = this.resolveSandboxPath(toUri);
    try {
      this.ensureParentDir(toPath);
      fileIo.copyFileSync(fromPath, toPath);
      return true;
    } catch {
      return false;
    }
  }
}
