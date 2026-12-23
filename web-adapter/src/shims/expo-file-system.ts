import { getHarmonyInitialState, getNativeHarmonyBridge } from '../bridge/harmony-bridge-client'
import type { HarmonyFileListItem, HarmonyFileStat } from '../bridge/harmony-bridge-protocol'

export enum FileMode {
  ReadOnly = 'r',
  WriteOnly = 'w',
  ReadWrite = 'rw',
  Append = 'a',
  Truncate = 't'
}

// In-memory virtual filesystem for browser preview & unit tests when HarmonyOS bridge is absent
interface MemNode {
  isDirectory: boolean
  bytes?: Uint8Array
  mtime: number
}
const memFs = new Map<string, MemNode>()

// Ephemeral picked-file registry so blob/base64 assets returned by browser <input type="file">
// or HarmonyOS PhotoViewPicker/DocumentViewPicker can be read via `new File(uri)`.
// Bounded LRU cache prevents unbounded JS heap growth across repeated media/document picks.
const VIRTUAL_URI_MAX_ENTRIES = 20
const VIRTUAL_URI_MAX_TOTAL_BYTES = 48 * 1024 * 1024
const virtualUriBytes = new Map<string, Uint8Array>()
let virtualUriTotalBytes = 0

// Metadata-only registry for HarmonyOS sandbox streaming URLs (`https://orca.harmony.local/__sandbox-media/<token>`).
// Avoids copying multi-megabyte file bytes over JSBridge or holding them permanently in JS heap.
const REMOTE_VIRTUAL_URI_MAX_ENTRIES = 64
interface RemoteVirtualFileMeta {
  size: number
  mimeType?: string
}
const remoteVirtualFiles = new Map<string, RemoteVirtualFileMeta>()

function deleteVirtualEntry(uri: string): void {
  const existing = virtualUriBytes.get(uri)
  if (existing) {
    virtualUriBytes.delete(uri)
    virtualUriTotalBytes = Math.max(0, virtualUriTotalBytes - existing.byteLength)
  }
  remoteVirtualFiles.delete(uri)
}

function readVirtualEntry(uri: string): Uint8Array | undefined {
  const existing = virtualUriBytes.get(uri)
  if (!existing) {
    return undefined
  }
  // Refresh LRU recency on access
  virtualUriBytes.delete(uri)
  virtualUriBytes.set(uri, existing)
  return existing
}

export function registerRemoteVirtualFile(
  uri: string,
  meta: { size: number; mimeType?: string }
): void {
  deleteVirtualEntry(uri)
  remoteVirtualFiles.set(uri, {
    size: Math.max(0, meta.size),
    mimeType: meta.mimeType
  })
  while (remoteVirtualFiles.size > REMOTE_VIRTUAL_URI_MAX_ENTRIES) {
    const oldestKey = remoteVirtualFiles.keys().next().value
    if (oldestKey === undefined) {
      break
    }
    remoteVirtualFiles.delete(oldestKey)
  }
}

export function registerVirtualFileBytes(uri: string, bytes: Uint8Array): void {
  deleteVirtualEntry(uri)
  virtualUriBytes.set(uri, bytes)
  virtualUriTotalBytes += bytes.byteLength
  while (
    virtualUriBytes.size > VIRTUAL_URI_MAX_ENTRIES ||
    (virtualUriBytes.size > 1 && virtualUriTotalBytes > VIRTUAL_URI_MAX_TOTAL_BYTES)
  ) {
    const oldestKey = virtualUriBytes.keys().next().value
    if (oldestKey === undefined) {
      break
    }
    deleteVirtualEntry(oldestKey)
  }
}

export function clearVirtualFileBytes(uri?: string): void {
  if (uri) {
    deleteVirtualEntry(uri)
  } else {
    virtualUriBytes.clear()
    remoteVirtualFiles.clear()
    virtualUriTotalBytes = 0
  }
}

export function __getVirtualFileCacheStatsForTests(): {
  count: number
  totalBytes: number
  remoteCount: number
} {
  return {
    count: virtualUriBytes.size,
    totalBytes: virtualUriTotalBytes,
    remoteCount: remoteVirtualFiles.size
  }
}

function normalizeUri(parts: (string | { uri: string })[]): string {
  const flat = parts
    .map((p) => (typeof p === 'string' ? p : p.uri))
    .filter((p) => p.length > 0)
  if (flat.length === 0) {
    return 'file:///'
  }
  const first = flat[0]!
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(first)
  if (flat.length === 1) {
    return hasScheme ? first : `file://${first.startsWith('/') ? first : `/${first}`}`
  }
  let base = first.replace(/\/+$/, '')
  if (!hasScheme) {
    base = `file://${base.startsWith('/') ? base : `/${base}`}`
  }
  const rest = flat
    .slice(1)
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''))
    .filter((segment) => segment.length > 0)
  return rest.length > 0 ? `${base}/${rest.join('/')}` : base
}

function parentOf(uri: string): string {
  const trimmed = uri.replace(/\/+$/, '')
  const lastSlash = trimmed.lastIndexOf('/')
  if (lastSlash <= 'file://'.length) {
    return 'file:///'
  }
  return trimmed.slice(0, lastSlash)
}

function basenameOf(uri: string): string {
  const trimmed = uri.replace(/\/+$/, '')
  const lastSlash = trimmed.lastIndexOf('/')
  return lastSlash === -1 ? trimmed : trimmed.slice(lastSlash + 1)
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

async function fetchRemoteVirtualBytes(uri: string): Promise<Uint8Array> {
  const response = await fetch(uri)
  if (!response.ok) {
    throw new Error(`Failed to stream file (${response.status}): ${uri}`)
  }
  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const meta = remoteVirtualFiles.get(uri)
  if (meta && meta.size !== bytes.byteLength) {
    meta.size = bytes.byteLength
  }
  return bytes
}

function statUri(uri: string): HarmonyFileStat {
  const virtual = readVirtualEntry(uri)
  if (virtual) {
    return { exists: true, isDirectory: false, size: virtual.byteLength, modificationTime: Date.now() }
  }
  const remote = remoteVirtualFiles.get(uri)
  if (remote) {
    return { exists: true, isDirectory: false, size: remote.size, modificationTime: Date.now() }
  }
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    try {
      const raw = bridge.fileStatJson(uri)
      return JSON.parse(raw) as HarmonyFileStat
    } catch {
      return { exists: false, isDirectory: false, size: 0, modificationTime: null }
    }
  }
  const node = memFs.get(uri)
  if (!node) {
    return { exists: false, isDirectory: false, size: 0, modificationTime: null }
  }
  return {
    exists: true,
    isDirectory: node.isDirectory,
    size: node.bytes?.byteLength ?? 0,
    modificationTime: node.mtime
  }
}

interface ListedFileMeta {
  readonly bridge: object | null
  readonly epoch: number
  readonly size: number
  readonly modificationTime: number | null
}

const URI_META_VERSION_MAX = 2048
let globalMetaEpoch = 0
const uriMetaEpochs = new Map<string, number>()
const dirMetaEpochs = new Map<string, number>()

function nextMetaEpoch(): number {
  globalMetaEpoch += 1
  return globalMetaEpoch
}

function setBoundedEpoch(map: Map<string, number>, key: string, epoch: number): void {
  if (map.has(key)) {
    map.delete(key)
  }
  map.set(key, epoch)
  while (map.size > URI_META_VERSION_MAX) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

function clearFileMetaForUri(uri: string): void {
  setBoundedEpoch(uriMetaEpochs, uri, nextMetaEpoch())
}

function clearFileMetaForDirectory(dirUri: string): void {
  const normalized = dirUri.replace(/\/+$/, '')
  const epoch = nextMetaEpoch()
  setBoundedEpoch(dirMetaEpochs, normalized, epoch)
  setBoundedEpoch(uriMetaEpochs, normalized, epoch)
}

function isListedMetaInvalidated(uri: string, listedEpoch: number): boolean {
  const fileEpoch = uriMetaEpochs.get(uri)
  if (fileEpoch !== undefined && fileEpoch > listedEpoch) {
    return true
  }
  if (dirMetaEpochs.size === 0) {
    return false
  }
  let cur = parentOf(uri).replace(/\/+$/, '')
  while (cur.length > 0 && cur !== 'file://') {
    const dirEpoch = dirMetaEpochs.get(cur)
    if (dirEpoch !== undefined && dirEpoch > listedEpoch) {
      return true
    }
    const next = parentOf(cur).replace(/\/+$/, '')
    if (next === cur) {
      break
    }
    cur = next
  }
  return false
}

function readUriBytesSync(uri: string): Uint8Array {
  const virtual = readVirtualEntry(uri)
  if (virtual) {
    return new Uint8Array(virtual)
  }
  if (remoteVirtualFiles.has(uri)) {
    throw new Error(
      `Cannot synchronously read streaming sandbox URI (${uri}); use async bytes()/text()/readBytes() instead`
    )
  }
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    const b64 = bridge.fileReadSync(uri)
    if (b64 === null || b64 === undefined) {
      throw new Error(`File not found: ${uri}`)
    }
    return base64ToBytes(b64)
  }
  const node = memFs.get(uri)
  if (!node || node.isDirectory || !node.bytes) {
    throw new Error(`File not found: ${uri}`)
  }
  return new Uint8Array(node.bytes)
}

function writeUriBytesSync(uri: string, bytes: Uint8Array): void {
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    const ok = bridge.fileWriteSync(uri, bytesToBase64(bytes))
    if (!ok) {
      throw new Error(`Failed to write file: ${uri}`)
    }
    return
  }
  ensureMemParents(uri)
  memFs.set(uri, { isDirectory: false, bytes: new Uint8Array(bytes), mtime: Date.now() })
}

function ensureMemParents(uri: string): void {
  let cur = parentOf(uri)
  const chain: string[] = []
  while (cur && cur !== 'file:///' && !memFs.has(cur)) {
    chain.push(cur)
    const next = parentOf(cur)
    if (next === cur) break
    cur = next
  }
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    memFs.set(chain[i]!, { isDirectory: true, mtime: Date.now() })
  }
}

export class FileHandle {
  private bytes: Uint8Array | null
  private readonly remoteUri: string | null
  private readonly knownSize: number
  private readonly writeUri: string | null
  private readonly mode: FileMode
  private dirty = false
  private loadPromise: Promise<Uint8Array> | null = null
  private _offset = 0
  private closed = false

  constructor(
    bytes: Uint8Array | null,
    options?: { remoteUri?: string; knownSize?: number; writeUri?: string; mode?: FileMode }
  ) {
    this.bytes = bytes
    this.remoteUri = options?.remoteUri ?? null
    this.knownSize = bytes ? bytes.byteLength : (options?.knownSize ?? 0)
    this.writeUri = options?.writeUri ?? null
    this.mode = options?.mode ?? FileMode.ReadOnly
    if (this.mode === FileMode.Append && bytes) {
      this._offset = bytes.byteLength
    }
  }

  get size(): number | null {
    return this.bytes ? this.bytes.byteLength : this.knownSize
  }

  get offset(): number {
    return this._offset
  }

  set offset(value: number) {
    if (this.closed) {
      throw new Error('FileHandle is closed')
    }
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`Invalid FileHandle offset: ${value}`)
    }
    this._offset = Math.floor(value)
  }

  private async ensureLoaded(): Promise<Uint8Array> {
    if (this.bytes) {
      return this.bytes
    }
    if (!this.remoteUri) {
      return new Uint8Array(0)
    }
    if (!this.loadPromise) {
      this.loadPromise = fetchRemoteVirtualBytes(this.remoteUri).then((loaded) => {
        if (!this.closed) {
          this.bytes = loaded
        }
        return loaded
      })
    }
    return this.loadPromise
  }

  async readBytes(length: number): Promise<Uint8Array> {
    if (this.closed) {
      throw new Error('FileHandle is closed')
    }
    if (length <= 0) {
      return new Uint8Array(0)
    }
    const buf = await this.ensureLoaded()
    if (this.closed) {
      throw new Error('FileHandle is closed')
    }
    if (this._offset >= buf.byteLength) {
      return new Uint8Array(0)
    }
    const end = Math.min(buf.byteLength, this._offset + length)
    const slice = buf.slice(this._offset, end)
    this._offset = end
    return slice
  }

  readBytesSync(length: number): Uint8Array {
    if (this.closed) {
      throw new Error('FileHandle is closed')
    }
    if (this.remoteUri && !this.bytes) {
      throw new Error(
        `Cannot synchronously read streaming sandbox URI (${this.remoteUri}); use async readBytes() instead`
      )
    }
    if (!this.bytes || this._offset >= this.bytes.byteLength || length <= 0) {
      return new Uint8Array(0)
    }
    const end = Math.min(this.bytes.byteLength, this._offset + length)
    const slice = this.bytes.slice(this._offset, end)
    this._offset = end
    return slice
  }

  writeBytes(chunk: Uint8Array): void {
    if (this.closed) {
      throw new Error('FileHandle is closed')
    }
    if (this.mode === FileMode.Append) {
      const current = this.bytes ?? new Uint8Array(0)
      const next = new Uint8Array(current.byteLength + chunk.byteLength)
      next.set(current, 0)
      next.set(chunk, current.byteLength)
      this.bytes = next
      this._offset = next.byteLength
      this.dirty = true
      return
    }
    const current = this.bytes ?? new Uint8Array(0)
    const writeStart = this._offset
    const requiredLength = Math.max(current.byteLength, writeStart + chunk.byteLength)
    const next =
      requiredLength === current.byteLength ? new Uint8Array(current) : new Uint8Array(requiredLength)
    if (requiredLength !== current.byteLength && current.byteLength > 0) {
      next.set(current, 0)
    }
    next.set(chunk, writeStart)
    this.bytes = next
    this._offset = writeStart + chunk.byteLength
    this.dirty = true
  }

  close(): void {
    if (this.closed) {
      return
    }
    if (this.writeUri && this.dirty) {
      writeUriBytesSync(this.writeUri, this.bytes ?? new Uint8Array(0))
      clearFileMetaForUri(this.writeUri)
    }
    this.closed = true
    this.bytes = null
    this.loadPromise = null
    this.dirty = false
  }
}

export class Directory {
  readonly uri: string

  constructor(...uris: (string | Directory | File)[]) {
    this.uri = normalizeUri(uris)
  }

  get name(): string {
    return basenameOf(this.uri)
  }

  get exists(): boolean {
    const s = statUri(this.uri)
    return s.exists && s.isDirectory
  }

  get parentDirectory(): Directory {
    return new Directory(parentOf(this.uri))
  }

  create(options?: { intermediates?: boolean; idempotent?: boolean }): void {
    if (this.exists) {
      if (options?.idempotent) {
        return
      }
      throw new Error(`Directory already exists: ${this.uri}`)
    }
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      if (!bridge.fileMkdirSync(this.uri)) {
        throw new Error(`Failed to create directory: ${this.uri}`)
      }
      return
    }
    ensureMemParents(this.uri)
    memFs.set(this.uri, { isDirectory: true, mtime: Date.now() })
  }

  list(): (Directory | File)[] {
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      try {
        const items = JSON.parse(bridge.fileListJson(this.uri)) as HarmonyFileListItem[]
        return items.map((item) =>
          item.isDirectory
            ? new Directory(this.uri, item.name)
            : createListedFile(this.uri, item.name, {
                bridge,
                epoch: globalMetaEpoch,
                size: item.size,
                modificationTime: item.modificationTime
              })
        )
      } catch {
        return []
      }
    }
    const prefix = `${this.uri.replace(/\/+$/, '')}/`
    const out: (Directory | File)[] = []
    for (const [key, node] of memFs) {
      if (!key.startsWith(prefix)) continue
      const rest = key.slice(prefix.length)
      if (!rest || rest.includes('/')) continue
      out.push(
        node.isDirectory
          ? new Directory(key)
          : createListedFile(key, undefined, {
              bridge: null,
              epoch: globalMetaEpoch,
              size: node.bytes?.byteLength ?? 0,
              modificationTime: node.mtime
            })
      )
    }
    return out
  }

  info(): { exists: boolean; size?: number; files?: string[] } {
    if (!this.exists) {
      return { exists: false, size: 0, files: [] }
    }
    const entries = this.list()
    let totalSize = 0
    const files: string[] = []
    for (const entry of entries) {
      if (entry instanceof File) {
        totalSize += entry.size
        files.push(entry.name)
      }
    }
    return { exists: true, size: totalSize, files }
  }

  delete(): void {
    clearFileMetaForDirectory(this.uri)
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      bridge.fileDeleteSync(this.uri)
      return
    }
    const prefix = `${this.uri.replace(/\/+$/, '')}/`
    memFs.delete(this.uri)
    for (const key of [...memFs.keys()]) {
      if (key.startsWith(prefix)) {
        memFs.delete(key)
      }
    }
  }

  async copy(destination: Directory): Promise<void> {
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      if (!bridge.fileCopySync(this.uri, destination.uri)) {
        throw new Error(`Failed to copy directory: ${this.uri} -> ${destination.uri}`)
      }
      return
    }
    destination.create({ intermediates: true, idempotent: true })
    for (const entry of this.list()) {
      if (entry instanceof Directory) {
        await entry.copy(new Directory(destination.uri, entry.name))
      } else {
        await entry.copy(new File(destination.uri, entry.name))
      }
    }
  }

  async move(destination: Directory): Promise<void> {
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      if (!bridge.fileMoveSync(this.uri, destination.uri)) {
        throw new Error(`Failed to move directory: ${this.uri} -> ${destination.uri}`)
      }
      return
    }
    await this.copy(destination)
    this.delete()
  }
}

const listedFileMetaMap = new WeakMap<File, ListedFileMeta>()

function createListedFile(
  parentOrUri: string,
  name: string | undefined,
  meta: ListedFileMeta
): File {
  const file = name === undefined ? new File(parentOrUri) : new File(parentOrUri, name)
  listedFileMetaMap.set(file, meta)
  return file
}

function getValidListedMeta(file: File): ListedFileMeta | null {
  if (virtualUriBytes.has(file.uri) || remoteVirtualFiles.has(file.uri)) {
    return null
  }
  const meta = listedFileMetaMap.get(file)
  if (!meta) {
    return null
  }
  if (meta.bridge !== getNativeHarmonyBridge() || isListedMetaInvalidated(file.uri, meta.epoch)) {
    listedFileMetaMap.delete(file)
    return null
  }
  return meta
}

export class File {
  readonly uri: string

  constructor(...uris: (string | Directory | File)[]) {
    this.uri = normalizeUri(uris)
  }

  get name(): string {
    return basenameOf(this.uri)
  }

  get exists(): boolean {
    if (getValidListedMeta(this) !== null) {
      return true
    }
    const s = statUri(this.uri)
    return s.exists && !s.isDirectory
  }

  get size(): number {
    const meta = getValidListedMeta(this)
    if (meta !== null) {
      return meta.size
    }
    return statUri(this.uri).size
  }

  get modificationTime(): number | null {
    const meta = getValidListedMeta(this)
    if (meta !== null) {
      return meta.modificationTime
    }
    return statUri(this.uri).modificationTime
  }

  get parentDirectory(): Directory {
    return new Directory(parentOf(this.uri))
  }

  create(options?: { intermediates?: boolean; overwrite?: boolean }): void {
    listedFileMetaMap.delete(this)
    if (this.exists && !options?.overwrite) {
      throw new Error(`File already exists: ${this.uri}`)
    }
    if (options?.intermediates) {
      this.parentDirectory.create({ intermediates: true, idempotent: true })
    }
    writeUriBytesSync(this.uri, new Uint8Array(0))
    clearFileMetaForUri(this.uri)
  }

  async write(
    content: string | Uint8Array,
    options?: { encoding?: 'utf8' | 'base64' }
  ): Promise<void> {
    this.writeSync(content, options)
  }

  writeSync(
    content: string | Uint8Array,
    options?: { encoding?: 'utf8' | 'base64' }
  ): void {
    listedFileMetaMap.delete(this)
    const bytes =
      typeof content === 'string'
        ? options?.encoding === 'base64'
          ? base64ToBytes(content)
          : new TextEncoder().encode(content)
        : content
    writeUriBytesSync(this.uri, bytes)
    clearFileMetaForUri(this.uri)
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(await this.bytes())
  }

  textSync(): string {
    return new TextDecoder().decode(readUriBytesSync(this.uri))
  }

  async bytes(): Promise<Uint8Array> {
    if (remoteVirtualFiles.has(this.uri) && !virtualUriBytes.has(this.uri)) {
      return fetchRemoteVirtualBytes(this.uri)
    }
    return readUriBytesSync(this.uri)
  }

  bytesSync(): Uint8Array {
    return readUriBytesSync(this.uri)
  }

  async base64(): Promise<string> {
    return bytesToBase64(await this.bytes())
  }

  open(mode: FileMode = FileMode.ReadOnly): FileHandle {
    const remote = remoteVirtualFiles.get(this.uri)
    if (remote && !virtualUriBytes.has(this.uri)) {
      return new FileHandle(null, { remoteUri: this.uri, knownSize: remote.size, mode })
    }
    if (mode === FileMode.WriteOnly || mode === FileMode.Truncate) {
      return new FileHandle(new Uint8Array(0), { writeUri: this.uri, mode })
    }
    if (mode === FileMode.ReadWrite || mode === FileMode.Append) {
      let existing: Uint8Array | null = null
      try {
        existing = readUriBytesSync(this.uri)
      } catch {
        existing = new Uint8Array(0)
      }
      return new FileHandle(existing, { writeUri: this.uri, mode })
    }
    return new FileHandle(readUriBytesSync(this.uri), { writeUri: this.uri, mode })
  }

  delete(): void {
    listedFileMetaMap.delete(this)
    clearFileMetaForUri(this.uri)
    deleteVirtualEntry(this.uri)
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      bridge.fileDeleteSync(this.uri)
      return
    }
    memFs.delete(this.uri)
  }

  async copy(destination: File): Promise<void> {
    listedFileMetaMap.delete(destination)
    clearFileMetaForUri(destination.uri)
    const bridge = getNativeHarmonyBridge()
    if (bridge && !virtualUriBytes.has(this.uri) && !remoteVirtualFiles.has(this.uri)) {
      if (!bridge.fileCopySync(this.uri, destination.uri)) {
        throw new Error(`Failed to copy file: ${this.uri} -> ${destination.uri}`)
      }
      return
    }
    destination.parentDirectory.create({ intermediates: true, idempotent: true })
    writeUriBytesSync(destination.uri, await this.bytes())
  }

  async move(destination: File): Promise<void> {
    listedFileMetaMap.delete(this)
    listedFileMetaMap.delete(destination)
    clearFileMetaForUri(this.uri)
    clearFileMetaForUri(destination.uri)
    const bridge = getNativeHarmonyBridge()
    if (bridge && !virtualUriBytes.has(this.uri) && !remoteVirtualFiles.has(this.uri)) {
      if (!bridge.fileMoveSync(this.uri, destination.uri)) {
        throw new Error(`Failed to move file: ${this.uri} -> ${destination.uri}`)
      }
      return
    }
    await this.copy(destination)
    this.delete()
  }
}

export const Paths = {
  get document(): Directory {
    return new Directory(getHarmonyInitialState().filesDir)
  },
  get cache(): Directory {
    return new Directory(getHarmonyInitialState().cacheDir)
  },
  get bundle(): Directory {
    return new Directory(getHarmonyInitialState().filesDir, 'bundle')
  }
}

export function __resetMemFsForTests(): void {
  memFs.clear()
  uriMetaEpochs.clear()
  dirMetaEpochs.clear()
  globalMetaEpoch = 0
  clearVirtualFileBytes()
}
