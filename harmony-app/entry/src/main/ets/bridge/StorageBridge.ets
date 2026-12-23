import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { asset } from '@kit.AssetStoreKit';
import { fileIo } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { huks } from '@kit.UniversalKeystoreKit';
import { FileListItemPayload, FileStatPayload } from './BridgeTypes';

const TAG = 'OrcaStorageBridge';
const DOMAIN = 0x0000;
const KV_PREF_NAME = 'orca_harmony_kv_store';
const SECURE_PREF_FALLBACK_NAME = 'orca_harmony_secure_fallback';
const HUKS_KEK_ALIAS = 'orca_harmony_fallback_huks_kek_v1';
const HUKS_WRAPPED_DEK_KEY = '__orca_huks_wrapped_dek_v1';
const ASSET_DEK_ALIAS = '__orca_huks_dek_v1';
const ENC_FALLBACK_PREFIX = 'enc_v1:';
const GCM_IV_LEN = 12;
const GCM_TAG_LEN = 16;
const DEK_LEN = 32;

interface ErrorDetails {
  code?: number | string;
  message?: string;
}

/**
 * Provides persistent KV storage (HarmonyOS Preferences), hardware-backed secret storage
 * (HarmonyOS AssetStoreKit with encrypted Preferences fallback), and sandbox File I/O (CoreFileKit).
 */
export class StorageBridge {
  private context: common.UIAbilityContext;
  private kvStore: preferences.Preferences | null = null;
  private secureFallbackStore: preferences.Preferences | null = null;
  private fallbackDek: Uint8Array | null = null;
  private huksInitPromise: Promise<void> = Promise.resolve();
  private huksInitInFlight: boolean = false;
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
    this.fallbackDek = this.loadDekFromAssetStoreSync();
    this.huksInitPromise = this.initHuksEnvelopeKey().catch((err: Object) => {
      hilog.warn(DOMAIN, TAG, 'HUKS envelope key init warning: %{public}s', JSON.stringify(err));
    });
  }

  /**
   * Returns true ONLY when the AssetStore DEK is not yet cached synchronously AND a persisted
   * HUKS-wrapped DEK exists in the fallback Preferences store. In all normal launches (fresh
   * install or AssetStore DEK already present), ArkWeb can mount immediately without waiting.
   */
  needsHuksStartupWait(): boolean {
    if (this.fallbackDek !== null || !this.secureFallbackStore) {
      return false;
    }
    try {
      return this.secureFallbackStore.hasSync(HUKS_WRAPPED_DEK_KEY);
    } catch {
      return false;
    }
  }

  /**
   * Returns true once fallback decryption cannot race with cold-start HUKS DEK unwrapping.
   * When true, the Web shim can safely cache missing-key `null` lookups without poisoning reads.
   */
  isSecureStoreReady(): boolean {
    if (this.fallbackDek !== null || !this.secureFallbackStore) {
      return true;
    }
    if (this.huksInitInFlight) {
      return false;
    }
    try {
      return !this.secureFallbackStore.hasSync(HUKS_WRAPPED_DEK_KEY);
    } catch {
      return false;
    }
  }

  async waitUntilReady(timeoutMs: number = 1500): Promise<void> {
    const safeTimeout = Math.max(100, timeoutMs);
    let timerId: number = -1;
    const timeoutPromise = new Promise<void>((resolve) => {
      timerId = setTimeout(() => {
        timerId = -1;
        resolve();
      }, safeTimeout);
    });
    try {
      await Promise.race([this.huksInitPromise, timeoutPromise]);
    } finally {
      if (timerId !== -1) {
        clearTimeout(timerId);
        timerId = -1;
      }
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

  // ---- Secure Storage (AssetStoreKit + HUKS-wrapped AES-256-GCM fallback) ----

  private stringToBytes(text: string): Uint8Array {
    return this.textEncoder.encodeInto(text);
  }

  private bytesToString(bytes: Uint8Array): string {
    return this.textDecoder.decodeToString(bytes);
  }

  private randomBytesSync(len: number): Uint8Array {
    const rand = cryptoFramework.createRandom();
    return rand.generateRandomSync(len).data;
  }

  private loadDekFromAssetStoreSync(): Uint8Array | null {
    try {
      const query: asset.AssetMap = new Map();
      query.set(asset.Tag.ALIAS, this.stringToBytes(ASSET_DEK_ALIAS));
      query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
      const results: Array<asset.AssetMap> = asset.querySync(query);
      if (results.length > 0) {
        const secretBytes = results[0].get(asset.Tag.SECRET) as Uint8Array;
        if (secretBytes && secretBytes.byteLength === DEK_LEN) {
          return secretBytes;
        }
      }
    } catch {
      // AssetStore DEK absent or unavailable
    }
    return null;
  }

  private saveDekToAssetStoreSync(dek: Uint8Array): boolean {
    try {
      const attr: asset.AssetMap = new Map();
      attr.set(asset.Tag.ALIAS, this.stringToBytes(ASSET_DEK_ALIAS));
      attr.set(asset.Tag.SECRET, dek);
      attr.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED);
      attr.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
      asset.addSync(attr);
      return true;
    } catch {
      return false;
    }
  }

  private buildHuksKeyProperties(): Array<huks.HuksParam> {
    return [
      { tag: huks.HuksTag.HUKS_TAG_ALGORITHM, value: huks.HuksKeyAlg.HUKS_ALG_AES },
      { tag: huks.HuksTag.HUKS_TAG_KEY_SIZE, value: huks.HuksKeySize.HUKS_AES_KEY_SIZE_256 },
      {
        tag: huks.HuksTag.HUKS_TAG_PURPOSE,
        value:
          huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_ENCRYPT |
          huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_DECRYPT
      },
      { tag: huks.HuksTag.HUKS_TAG_BLOCK_MODE, value: huks.HuksCipherMode.HUKS_MODE_GCM },
      { tag: huks.HuksTag.HUKS_TAG_PADDING, value: huks.HuksKeyPadding.HUKS_PADDING_NONE }
    ];
  }

  private async ensureHuksKek(): Promise<void> {
    const emptyOpts: huks.HuksOptions = { properties: [] };
    let exists = false;
    try {
      exists = await huks.isKeyItemExist(HUKS_KEK_ALIAS, emptyOpts);
    } catch {
      exists = false;
    }
    if (!exists) {
      const genOpts: huks.HuksOptions = { properties: this.buildHuksKeyProperties() };
      await huks.generateKeyItem(HUKS_KEK_ALIAS, genOpts);
    }
  }

  private async huksWrapDek(dek: Uint8Array): Promise<string> {
    const nonce = this.randomBytesSync(GCM_IV_LEN);
    const aad = this.stringToBytes(HUKS_WRAPPED_DEK_KEY);
    const props: Array<huks.HuksParam> = [
      { tag: huks.HuksTag.HUKS_TAG_ALGORITHM, value: huks.HuksKeyAlg.HUKS_ALG_AES },
      { tag: huks.HuksTag.HUKS_TAG_KEY_SIZE, value: huks.HuksKeySize.HUKS_AES_KEY_SIZE_256 },
      { tag: huks.HuksTag.HUKS_TAG_PURPOSE, value: huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_ENCRYPT },
      { tag: huks.HuksTag.HUKS_TAG_BLOCK_MODE, value: huks.HuksCipherMode.HUKS_MODE_GCM },
      { tag: huks.HuksTag.HUKS_TAG_PADDING, value: huks.HuksKeyPadding.HUKS_PADDING_NONE },
      { tag: huks.HuksTag.HUKS_TAG_NONCE, value: nonce },
      { tag: huks.HuksTag.HUKS_TAG_ASSOCIATED_DATA, value: aad }
    ];
    const initOpts: huks.HuksOptions = { properties: props };
    const session = await huks.initSession(HUKS_KEK_ALIAS, initOpts);
    let result: huks.HuksReturnResult;
    try {
      const finishOpts: huks.HuksOptions = { properties: props, inData: dek };
      result = await huks.finishSession(session.handle, finishOpts);
    } catch (finishErr) {
      await huks.abortSession(session.handle, { properties: [] }).catch(() => {});
      throw finishErr instanceof Error ? finishErr : new Error(JSON.stringify(finishErr));
    }
    if (!result.outData || result.outData.byteLength <= GCM_TAG_LEN) {
      throw new Error('HUKS wrap produced invalid ciphertext');
    }
    const ivB64 = this.base64Helper.encodeToStringSync(nonce);
    const ctB64 = this.base64Helper.encodeToStringSync(result.outData);
    return `${ivB64}:${ctB64}`;
  }

  private async huksUnwrapDek(wrapped: string): Promise<Uint8Array> {
    const sep = wrapped.indexOf(':');
    if (sep <= 0) {
      throw new Error('Malformed wrapped DEK');
    }
    const nonce = this.base64Helper.decodeSync(wrapped.substring(0, sep));
    const combined = this.base64Helper.decodeSync(wrapped.substring(sep + 1));
    if (combined.byteLength <= GCM_TAG_LEN) {
      throw new Error('Wrapped DEK ciphertext too short');
    }
    const ciphertext = combined.slice(0, combined.byteLength - GCM_TAG_LEN);
    const aeTag = combined.slice(combined.byteLength - GCM_TAG_LEN);
    const aad = this.stringToBytes(HUKS_WRAPPED_DEK_KEY);
    const props: Array<huks.HuksParam> = [
      { tag: huks.HuksTag.HUKS_TAG_ALGORITHM, value: huks.HuksKeyAlg.HUKS_ALG_AES },
      { tag: huks.HuksTag.HUKS_TAG_KEY_SIZE, value: huks.HuksKeySize.HUKS_AES_KEY_SIZE_256 },
      { tag: huks.HuksTag.HUKS_TAG_PURPOSE, value: huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_DECRYPT },
      { tag: huks.HuksTag.HUKS_TAG_BLOCK_MODE, value: huks.HuksCipherMode.HUKS_MODE_GCM },
      { tag: huks.HuksTag.HUKS_TAG_PADDING, value: huks.HuksKeyPadding.HUKS_PADDING_NONE },
      { tag: huks.HuksTag.HUKS_TAG_NONCE, value: nonce },
      { tag: huks.HuksTag.HUKS_TAG_ASSOCIATED_DATA, value: aad },
      { tag: huks.HuksTag.HUKS_TAG_AE_TAG, value: aeTag }
    ];
    const initOpts: huks.HuksOptions = { properties: props };
    const session = await huks.initSession(HUKS_KEK_ALIAS, initOpts);
    let result: huks.HuksReturnResult;
    try {
      const finishOpts: huks.HuksOptions = { properties: props, inData: ciphertext };
      result = await huks.finishSession(session.handle, finishOpts);
    } catch (finishErr) {
      await huks.abortSession(session.handle, { properties: [] }).catch(() => {});
      throw finishErr instanceof Error ? finishErr : new Error(JSON.stringify(finishErr));
    }
    if (!result.outData || result.outData.byteLength !== DEK_LEN) {
      throw new Error('HUKS unwrap produced invalid DEK');
    }
    return result.outData;
  }

  private hasEncryptedFallbackEntries(): boolean {
    if (!this.secureFallbackStore) {
      return false;
    }
    try {
      const allObj = this.secureFallbackStore.getAllSync() as Record<string, Object>;
      const keys = Object.keys(allObj);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === HUKS_WRAPPED_DEK_KEY) {
          continue;
        }
        const raw = allObj[k];
        if (typeof raw === 'string' && raw.startsWith(ENC_FALLBACK_PREFIX)) {
          return true;
        }
      }
    } catch {
      // Assume encrypted entries might exist when enumeration fails to stay safe
      return true;
    }
    return false;
  }

  retryHuksEnvelopeInitIfNeeded(): void {
    if (this.fallbackDek !== null || this.huksInitInFlight || !this.secureFallbackStore) {
      return;
    }
    this.huksInitPromise = this.initHuksEnvelopeKey().catch((err: Object) => {
      hilog.warn(DOMAIN, TAG, 'HUKS envelope key retry warning: %{public}s', JSON.stringify(err));
    });
  }

  private async initHuksEnvelopeKey(): Promise<void> {
    if (!this.secureFallbackStore) {
      return;
    }
    this.huksInitInFlight = true;
    try {
      await this.ensureHuksKek();
      const existingWrapped = this.secureFallbackStore.hasSync(HUKS_WRAPPED_DEK_KEY)
        ? String(this.secureFallbackStore.getSync(HUKS_WRAPPED_DEK_KEY, ''))
        : '';
      if (existingWrapped.length > 0) {
        try {
          const unwrapped = await this.huksUnwrapDek(existingWrapped);
          this.fallbackDek = unwrapped;
          this.saveDekToAssetStoreSync(unwrapped);
          this.migrateLegacyPlaintextFallbackEntries();
          return;
        } catch (err) {
          hilog.warn(DOMAIN, TAG, 'Unwrap HUKS DEK failed: %{public}s', JSON.stringify(err));
          if (this.hasEncryptedFallbackEntries()) {
            hilog.error(
              DOMAIN,
              TAG,
              'Preserving existing HUKS wrapped DEK because encrypted fallback entries exist; will retry unwrap later'
            );
            return;
          }
        }
      }
      const dek = this.fallbackDek ?? this.randomBytesSync(DEK_LEN);
      const wrapped = await this.huksWrapDek(dek);
      this.fallbackDek = dek;
      this.saveDekToAssetStoreSync(dek);
      this.secureFallbackStore.putSync(HUKS_WRAPPED_DEK_KEY, wrapped);
      await this.secureFallbackStore.flush();
      this.migrateLegacyPlaintextFallbackEntries();
    } finally {
      this.huksInitInFlight = false;
    }
  }

  private ensureSyncDekAvailable(): Uint8Array | null {
    if (this.fallbackDek && this.fallbackDek.byteLength === DEK_LEN) {
      return this.fallbackDek;
    }
    const fromAsset = this.loadDekFromAssetStoreSync();
    if (fromAsset) {
      this.fallbackDek = fromAsset;
      return fromAsset;
    }
    // Never fabricate a brand-new DEK while an existing HUKS-wrapped DEK is persisted;
    // wait for initHuksEnvelopeKey() to unwrap the authoritative DEK instead of overwriting it.
    if (this.secureFallbackStore && this.secureFallbackStore.hasSync(HUKS_WRAPPED_DEK_KEY)) {
      const existingWrapped = String(this.secureFallbackStore.getSync(HUKS_WRAPPED_DEK_KEY, ''));
      if (existingWrapped.length > 0) {
        return null;
      }
    }
    const fresh = this.randomBytesSync(DEK_LEN);
    if (this.saveDekToAssetStoreSync(fresh)) {
      this.fallbackDek = fresh;
      this.initHuksEnvelopeKey().catch(() => {});
      return fresh;
    }
    return null;
  }

  private encryptFallbackValue(key: string, plaintext: string, dek: Uint8Array): string {
    const symKeyGen = cryptoFramework.createSymKeyGenerator('AES256');
    const symKey = symKeyGen.convertKeySync({ data: dek });
    const iv = this.randomBytesSync(GCM_IV_LEN);
    const aad = this.stringToBytes(key);
    const gcmSpec: cryptoFramework.GcmParamsSpec = {
      algName: 'GcmParamsSpec',
      iv: { data: iv },
      aad: { data: aad },
      authTag: { data: new Uint8Array(GCM_TAG_LEN) }
    };
    const cipher = cryptoFramework.createCipher('AES256|GCM|NoPadding');
    cipher.initSync(cryptoFramework.CryptoMode.ENCRYPT_MODE, symKey, gcmSpec);
    const plainBytes = this.stringToBytes(plaintext);
    let cipherBytes = new Uint8Array(0);
    if (plainBytes.byteLength > 0) {
      const updated = cipher.updateSync({ data: plainBytes });
      if (updated && updated.data) {
        cipherBytes = updated.data;
      }
    }
    const tagBlob = cipher.doFinalSync(null);
    const tagBytes = tagBlob && tagBlob.data ? tagBlob.data : new Uint8Array(0);
    if (tagBytes.byteLength !== GCM_TAG_LEN) {
      throw new Error('Unexpected AES-GCM auth tag length');
    }
    const ivB64 = this.base64Helper.encodeToStringSync(iv);
    const ctB64 = this.base64Helper.encodeToStringSync(cipherBytes);
    const tagB64 = this.base64Helper.encodeToStringSync(tagBytes);
    return `${ENC_FALLBACK_PREFIX}${ivB64}:${ctB64}:${tagB64}`;
  }

  private decryptFallbackValue(key: string, encoded: string, dek: Uint8Array): string {
    const payload = encoded.substring(ENC_FALLBACK_PREFIX.length);
    const parts = payload.split(':');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted fallback record');
    }
    const iv = this.base64Helper.decodeSync(parts[0]);
    const cipherBytes = parts[1].length > 0 ? this.base64Helper.decodeSync(parts[1]) : new Uint8Array(0);
    const tagBytes = this.base64Helper.decodeSync(parts[2]);
    const symKeyGen = cryptoFramework.createSymKeyGenerator('AES256');
    const symKey = symKeyGen.convertKeySync({ data: dek });
    const aad = this.stringToBytes(key);
    const gcmSpec: cryptoFramework.GcmParamsSpec = {
      algName: 'GcmParamsSpec',
      iv: { data: iv },
      aad: { data: aad },
      authTag: { data: tagBytes }
    };
    const cipher = cryptoFramework.createCipher('AES256|GCM|NoPadding');
    cipher.initSync(cryptoFramework.CryptoMode.DECRYPT_MODE, symKey, gcmSpec);
    let plainPart1 = new Uint8Array(0);
    if (cipherBytes.byteLength > 0) {
      const updated = cipher.updateSync({ data: cipherBytes });
      if (updated && updated.data) {
        plainPart1 = updated.data;
      }
    }
    const finalBlob = cipher.doFinalSync(null);
    const plainPart2 = finalBlob && finalBlob.data ? finalBlob.data : new Uint8Array(0);
    if (plainPart2.byteLength === 0) {
      return this.bytesToString(plainPart1);
    }
    const merged = new Uint8Array(plainPart1.byteLength + plainPart2.byteLength);
    merged.set(plainPart1, 0);
    merged.set(plainPart2, plainPart1.byteLength);
    return this.bytesToString(merged);
  }

  private migrateLegacyPlaintextFallbackEntries(): void {
    if (!this.secureFallbackStore || !this.fallbackDek) {
      return;
    }
    try {
      const allObj = this.secureFallbackStore.getAllSync() as Record<string, Object>;
      const keys = Object.keys(allObj);
      let migrated = false;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === HUKS_WRAPPED_DEK_KEY) {
          continue;
        }
        const raw = allObj[k];
        if (typeof raw === 'string' && !raw.startsWith(ENC_FALLBACK_PREFIX)) {
          try {
            const encrypted = this.encryptFallbackValue(k, raw, this.fallbackDek);
            this.secureFallbackStore.putSync(k, encrypted);
            migrated = true;
          } catch {
            // Skip failed migration entry
          }
        }
      }
      if (migrated) {
        this.secureFallbackStore.flush().catch(() => {});
      }
    } catch {
      // Best-effort startup migration
    }
  }

  secureGetSync(key: string): string | null {
    if (key === HUKS_WRAPPED_DEK_KEY) {
      return null;
    }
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
      // Asset not found or AssetStore unavailable; check HUKS-encrypted fallback store below.
    }
    if (this.secureFallbackStore && this.secureFallbackStore.hasSync(key)) {
      const rawVal = this.secureFallbackStore.getSync(key, '');
      const rawStr = typeof rawVal === 'string' ? rawVal : String(rawVal);
      if (rawStr.startsWith(ENC_FALLBACK_PREFIX)) {
        const dek = this.ensureSyncDekAvailable();
        if (!dek) {
          this.retryHuksEnvelopeInitIfNeeded();
          hilog.error(DOMAIN, TAG, 'Cannot decrypt fallback secret without hardware DEK');
          return null;
        }
        try {
          return this.decryptFallbackValue(key, rawStr, dek);
        } catch (err) {
          hilog.error(DOMAIN, TAG, 'Decrypt fallback secret failed: %{public}s', JSON.stringify(err));
          return null;
        }
      }
      // Legacy plaintext fallback entry: migrate in-place to encrypted form on read.
      const dek = this.ensureSyncDekAvailable();
      if (dek) {
        try {
          const encrypted = this.encryptFallbackValue(key, rawStr, dek);
          this.secureFallbackStore.putSync(key, encrypted);
          this.secureFallbackStore.flush().catch(() => {});
        } catch {
          // Return legacy value even if migration flush fails
        }
      }
      return rawStr;
    }
    return null;
  }

  secureSetSync(key: string, value: string): boolean {
    if (key === HUKS_WRAPPED_DEK_KEY) {
      return false;
    }
    try {
      const attr: asset.AssetMap = new Map();
      attr.set(asset.Tag.ALIAS, this.stringToBytes(key));
      attr.set(asset.Tag.SECRET, this.stringToBytes(value));
      attr.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED);
      attr.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
      asset.addSync(attr);
      // Remove any stale fallback copy so AssetStore remains single source of truth.
      if (this.secureFallbackStore && this.secureFallbackStore.hasSync(key)) {
        try {
          this.secureFallbackStore.deleteSync(key);
          this.secureFallbackStore.flush().catch(() => {});
        } catch {
          // Ignore stale fallback cleanup error
        }
      }
      return true;
    } catch (err) {
      hilog.warn(
        DOMAIN,
        TAG,
        'AssetStore write failed, using HUKS-encrypted fallback store: %{public}s',
        JSON.stringify(err)
      );
      if (!this.secureFallbackStore) {
        return false;
      }
      const dek = this.ensureSyncDekAvailable();
      if (!dek) {
        hilog.error(DOMAIN, TAG, 'Refusing plaintext secret write: hardware DEK unavailable');
        return false;
      }
      try {
        const encrypted = this.encryptFallbackValue(key, value, dek);
        this.secureFallbackStore.putSync(key, encrypted);
        this.secureFallbackStore.flush().catch(() => {});
        return true;
      } catch (encErr) {
        hilog.error(DOMAIN, TAG, 'Encrypted fallback write failed: %{public}s', JSON.stringify(encErr));
        return false;
      }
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
        this.secureFallbackStore.flush().catch(() => {});
      } catch {
        return false;
      }
    }
    return true;
  }

  // ---- Sandbox File I/O ----

  private formatError(err: Object): string {
    const parts: string[] = [];
    const details = err as ErrorDetails;
    if (details.code !== undefined && details.code !== null) {
      parts.push(`code=${String(details.code)}`);
    }
    if (typeof details.message === 'string' && details.message.length > 0) {
      parts.push(`message=${details.message}`);
    } else if (err instanceof Error && err.message.length > 0) {
      parts.push(`message=${err.message}`);
    }
    if (parts.length > 0) {
      return parts.join(' ');
    }
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }

  private isAlreadyExistsError(err: Object): boolean {
    const details = err as ErrorDetails;
    const code = details.code;
    if (code === 13900015 || code === '13900015' || code === -17 || code === '-17') {
      return true;
    }
    const msg =
      typeof details.message === 'string'
        ? details.message
        : err instanceof Error
          ? err.message
          : '';
    return msg.includes('File exists') || msg.includes('EEXIST');
  }

  private pathExistsSync(targetPath: string): boolean {
    try {
      return fileIo.accessSync(targetPath);
    } catch {
      return false;
    }
  }

  private decodeBase64Safe(base64: string): Uint8Array {
    // OpenHarmony util.Base64Helper.decodeSync throws {"code":"-2"} on empty string "".
    if (!base64 || base64.length === 0) {
      return new Uint8Array(0);
    }
    return this.base64Helper.decodeSync(base64);
  }

  private resolveSandboxPath(uri: string): string {
    let raw = uri;
    if (raw.startsWith('file://')) {
      raw = decodeURIComponent(raw.substring('file://'.length));
    }
    raw = raw.replace(/\/{2,}/g, '/');
    const filesRoot = this.context.filesDir.replace(/\/+$/, '');
    const cacheRoot = this.context.cacheDir.replace(/\/+$/, '');
    if (
      raw === filesRoot ||
      raw.startsWith(`${filesRoot}/`) ||
      raw === cacheRoot ||
      raw.startsWith(`${cacheRoot}/`)
    ) {
      return raw;
    }
    // Confine arbitrary virtual paths inside app sandbox filesDir
    const sanitized = raw.replace(/^\/+/, '').replace(/\.\./g, '_');
    return `${filesRoot}/${sanitized}`;
  }

  private ensureDirRecursiveSync(rawDirPath: string): void {
    const dirPath = rawDirPath.replace(/\/+$/, '');
    if (dirPath.length === 0 || dirPath === '/') {
      return;
    }
    if (this.pathExistsSync(dirPath)) {
      return;
    }
    const filesRoot = this.context.filesDir.replace(/\/+$/, '');
    const cacheRoot = this.context.cacheDir.replace(/\/+$/, '');
    const pending: string[] = [];
    let current = dirPath;
    while (current.length > 0 && current !== '/' && !this.pathExistsSync(current)) {
      pending.push(current);
      if (current === filesRoot || current === cacheRoot) {
        break;
      }
      const slash = current.lastIndexOf('/');
      if (slash <= 0) {
        break;
      }
      current = current.substring(0, slash);
    }
    for (let i = pending.length - 1; i >= 0; i--) {
      const segment = pending[i];
      try {
        fileIo.mkdirSync(segment);
      } catch (err) {
        if (!this.isAlreadyExistsError(err) || !this.pathExistsSync(segment)) {
          throw new Error(`mkdirSync failed for ${segment}: ${this.formatError(err)}`);
        }
        const stat = fileIo.statSync(segment);
        if (!stat.isDirectory()) {
          throw new Error(`Path exists and is not a directory: ${segment}`);
        }
      }
    }
  }

  private ensureParentDir(filePath: string): void {
    const idx = filePath.lastIndexOf('/');
    if (idx <= 0) {
      return;
    }
    this.ensureDirRecursiveSync(filePath.substring(0, idx));
  }

  fileReadSync(uri: string): string | null {
    const filePath = this.resolveSandboxPath(uri);
    let stage = 'accessSync';
    let file: fileIo.File | null = null;
    try {
      if (!this.pathExistsSync(filePath)) {
        return null;
      }
      stage = 'statSync';
      const stat = fileIo.statSync(filePath);
      if (stat.isDirectory()) {
        return null;
      }
      if (stat.size <= 0) {
        return '';
      }
      stage = 'openSync';
      file = fileIo.openSync(filePath, fileIo.OpenMode.READ_ONLY);
      stage = 'readSync';
      const buffer = new ArrayBuffer(stat.size);
      const bytesRead = fileIo.readSync(file.fd, buffer);
      stage = 'encodeBase64';
      const slice =
        bytesRead === stat.size
          ? new Uint8Array(buffer)
          : new Uint8Array(buffer, 0, Math.max(0, bytesRead));
      const encoded = slice.byteLength > 0 ? this.base64Helper.encodeToStringSync(slice) : '';
      stage = 'closeSync';
      fileIo.closeSync(file);
      file = null;
      return encoded;
    } catch (err) {
      if (file !== null) {
        try {
          fileIo.closeSync(file);
        } catch {
          // Ignore secondary close error
        }
      }
      hilog.warn(
        DOMAIN,
        TAG,
        'fileReadSync failed at stage=%{public}s for %{public}s: %{public}s',
        stage,
        filePath,
        this.formatError(err)
      );
      return null;
    }
  }

  fileWriteSync(uri: string, base64: string): boolean {
    const filePath = this.resolveSandboxPath(uri);
    const b64Len = base64 ? base64.length : 0;
    let stage = 'ensureParentDir';
    let file: fileIo.File | null = null;
    try {
      this.ensureParentDir(filePath);
      stage = 'decodeBase64';
      const bytes = this.decodeBase64Safe(base64);
      stage = 'openSync';
      file = fileIo.openSync(
        filePath,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY
      );
      if (bytes.byteLength > 0) {
        stage = 'writeSync';
        const exactBuffer =
          bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
            ? bytes.buffer
            : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        fileIo.writeSync(file.fd, exactBuffer);
      }
      stage = 'closeSync';
      fileIo.closeSync(file);
      file = null;
      return true;
    } catch (err) {
      if (file !== null) {
        try {
          fileIo.closeSync(file);
        } catch {
          // Ignore secondary close error
        }
      }
      hilog.error(
        DOMAIN,
        TAG,
        'fileWriteSync failed at stage=%{public}s for %{public}s (b64Len=%{public}d): %{public}s',
        stage,
        filePath,
        b64Len,
        this.formatError(err)
      );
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
      this.ensureDirRecursiveSync(dirPath);
      return true;
    } catch (err) {
      hilog.error(
        DOMAIN,
        TAG,
        'fileMkdirSync failed for %{public}s: %{public}s',
        dirPath,
        this.formatError(err)
      );
      return false;
    }
  }

  fileDeleteSync(uri: string): boolean {
    const targetPath = this.resolveSandboxPath(uri);
    let stage = 'accessSync';
    try {
      if (!this.pathExistsSync(targetPath)) {
        return true;
      }
      stage = 'statSync';
      const stat = fileIo.statSync(targetPath);
      if (stat.isDirectory()) {
        stage = 'rmdirSync';
        fileIo.rmdirSync(targetPath);
      } else {
        stage = 'unlinkSync';
        fileIo.unlinkSync(targetPath);
      }
      return true;
    } catch (err) {
      hilog.error(
        DOMAIN,
        TAG,
        'fileDeleteSync failed at stage=%{public}s for %{public}s: %{public}s',
        stage,
        targetPath,
        this.formatError(err)
      );
      return false;
    }
  }

  fileMoveSync(fromUri: string, toUri: string): boolean {
    const fromPath = this.resolveSandboxPath(fromUri);
    const toPath = this.resolveSandboxPath(toUri);
    let stage = 'ensureParentDir';
    try {
      this.ensureParentDir(toPath);
      stage = 'renameSync';
      fileIo.renameSync(fromPath, toPath);
      return true;
    } catch (err) {
      hilog.error(
        DOMAIN,
        TAG,
        'fileMoveSync failed at stage=%{public}s (%{public}s -> %{public}s): %{public}s',
        stage,
        fromPath,
        toPath,
        this.formatError(err)
      );
      return false;
    }
  }

  private copyDirRecursiveSync(fromDir: string, toDir: string): void {
    this.ensureDirRecursiveSync(toDir);
    const entries = fileIo.listFileSync(fromDir);
    for (let i = 0; i < entries.length; i++) {
      const name = entries[i];
      const srcChild = `${fromDir}/${name}`;
      const dstChild = `${toDir}/${name}`;
      const stat = fileIo.statSync(srcChild);
      if (stat.isDirectory()) {
        this.copyDirRecursiveSync(srcChild, dstChild);
      } else {
        fileIo.copyFileSync(srcChild, dstChild);
      }
    }
  }

  fileCopySync(fromUri: string, toUri: string): boolean {
    const fromPath = this.resolveSandboxPath(fromUri);
    const toPath = this.resolveSandboxPath(toUri);
    let stage = 'accessSync';
    try {
      if (!this.pathExistsSync(fromPath)) {
        return false;
      }
      stage = 'statSync';
      const stat = fileIo.statSync(fromPath);
      if (stat.isDirectory()) {
        stage = 'copyDirRecursiveSync';
        this.copyDirRecursiveSync(fromPath, toPath);
        return true;
      }
      stage = 'ensureParentDir';
      this.ensureParentDir(toPath);
      stage = 'copyFileSync';
      fileIo.copyFileSync(fromPath, toPath);
      return true;
    } catch (err) {
      hilog.error(
        DOMAIN,
        TAG,
        'fileCopySync failed at stage=%{public}s (%{public}s -> %{public}s): %{public}s',
        stage,
        fromPath,
        toPath,
        this.formatError(err)
      );
      return false;
    }
  }
}
