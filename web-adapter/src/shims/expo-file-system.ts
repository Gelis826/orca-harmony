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
const virtualUriBytes = new Map<string, Uint8Array>()

export function registerVirtualFileBytes(uri: string, bytes: Uint8Array): void {
  virtualUriBytes.set(uri, bytes)
}

export function clearVirtualFileBytes(uri?: string): void {
  if (uri) {
    virtualUriBytes.delete(uri)
  } else {
    virtualUriBytes.clear()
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

function bytesToBase64(bytes: Uint8Array): string {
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

function base64ToBytes(b64: string): Uint8Array {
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

function statUri(uri: string): HarmonyFileStat {
  const virtual = virtualUriBytes.get(uri)
  if (virtual) {
    return { exists: true, isDirectory: false, size: virtual.byteLength, modificationTime: Date.now() }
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

function readUriBytesSync(uri: string): Uint8Array {
  const virtual = virtualUriBytes.get(uri)
  if (virtual) {
    return new Uint8Array(virtual)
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
  private readonly bytes: Uint8Array
  private offset = 0
  private closed = false

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }

  get size(): number | null {
    return this.bytes.byteLength
  }

  readBytes(length: number): Promise<Uint8Array> {
    if (this.closed) {
      return Promise.reject(new Error('FileHandle is closed'))
    }
    if (this.offset >= this.bytes.byteLength || length <= 0) {
      return Promise.resolve(new Uint8Array(0))
    }
    const end = Math.min(this.bytes.byteLength, this.offset + length)
    const slice = this.bytes.slice(this.offset, end)
    this.offset = end
    return Promise.resolve(slice)
  }

  readBytesSync(length: number): Uint8Array {
    if (this.closed || this.offset >= this.bytes.byteLength || length <= 0) {
      return new Uint8Array(0)
    }
    const end = Math.min(this.bytes.byteLength, this.offset + length)
    const slice = this.bytes.slice(this.offset, end)
    this.offset = end
    return slice
  }

  close(): void {
    this.closed = true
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
      bridge.fileMkdirSync(this.uri)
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
            : new File(this.uri, item.name)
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
      out.push(node.isDirectory ? new Directory(key) : new File(key))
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
      bridge.fileCopySync(this.uri, destination.uri)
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
      bridge.fileMoveSync(this.uri, destination.uri)
      return
    }
    await this.copy(destination)
    this.delete()
  }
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
    const s = statUri(this.uri)
    return s.exists && !s.isDirectory
  }

  get size(): number {
    return statUri(this.uri).size
  }

  get modificationTime(): number | null {
    return statUri(this.uri).modificationTime
  }

  get parentDirectory(): Directory {
    return new Directory(parentOf(this.uri))
  }

  create(options?: { intermediates?: boolean; overwrite?: boolean }): void {
    if (this.exists && !options?.overwrite) {
      throw new Error(`File already exists: ${this.uri}`)
    }
    if (options?.intermediates) {
      this.parentDirectory.create({ intermediates: true, idempotent: true })
    }
    writeUriBytesSync(this.uri, new Uint8Array(0))
  }

  async write(content: string | Uint8Array): Promise<void> {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    writeUriBytesSync(this.uri, bytes)
  }

  writeSync(content: string | Uint8Array): void {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    writeUriBytesSync(this.uri, bytes)
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(readUriBytesSync(this.uri))
  }

  textSync(): string {
    return new TextDecoder().decode(readUriBytesSync(this.uri))
  }

  async bytes(): Promise<Uint8Array> {
    return readUriBytesSync(this.uri)
  }

  bytesSync(): Uint8Array {
    return readUriBytesSync(this.uri)
  }

  open(_mode?: FileMode): FileHandle {
    return new FileHandle(readUriBytesSync(this.uri))
  }

  delete(): void {
    virtualUriBytes.delete(this.uri)
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      bridge.fileDeleteSync(this.uri)
      return
    }
    memFs.delete(this.uri)
  }

  async copy(destination: File): Promise<void> {
    const bridge = getNativeHarmonyBridge()
    if (bridge && !virtualUriBytes.has(this.uri)) {
      bridge.fileCopySync(this.uri, destination.uri)
      return
    }
    destination.parentDirectory.create({ intermediates: true, idempotent: true })
    writeUriBytesSync(destination.uri, readUriBytesSync(this.uri))
  }

  async move(destination: File): Promise<void> {
    const bridge = getNativeHarmonyBridge()
    if (bridge && !virtualUriBytes.has(this.uri)) {
      bridge.fileMoveSync(this.uri, destination.uri)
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
  virtualUriBytes.clear()
}
