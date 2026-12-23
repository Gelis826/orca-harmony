import { Gunzip, gunzipSync } from 'fflate'

export type OrcaGzipUtf8CodecModule = {
  gunzip(input: Uint8Array, outputLimit: number): Uint8Array
  decodeUtf8(input: Uint8Array): string | null
  brotliDecompress(input: Uint8Array, outputLimit: number): Promise<Uint8Array<ArrayBuffer>>
}

const FATAL_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const MAX_DIRECT_OUT_ALLOC_BYTES = 8 * 1024 * 1024

function readGzipIsizeHint(input: Uint8Array): number {
  if (input.byteLength < 18) {
    return 0
  }
  const view = new DataView(input.buffer, input.byteOffset + input.byteLength - 4, 4)
  return view.getUint32(0, true)
}

// Strict RFC 1952 single-member gzip inflate with bounded allocation and outputLimit cap.
function strictGunzip(input: Uint8Array, outputLimit: number): Uint8Array {
  if (input.byteLength < 18 || input[0] !== 0x1f || input[1] !== 0x8b || input[2] !== 0x08) {
    throw new Error('Invalid gzip header')
  }
  if (!Number.isInteger(outputLimit) || outputLimit < 0) {
    throw new Error('Invalid outputLimit')
  }
  if (outputLimit === 0) {
    return new Uint8Array(0)
  }

  // Hot path: pre-allocate a single exact buffer when outputLimit is tightly bounded (e.g.
  // paired-e2ee-compressed-frame passes inflatedByteLength + 1, or small explicit caps).
  const isizeHint = readGzipIsizeHint(input)
  if (
    outputLimit <= MAX_DIRECT_OUT_ALLOC_BYTES &&
    (outputLimit <= 4096 || (isizeHint > 0 && outputLimit <= isizeHint + 16))
  ) {
    const out = gunzipSync(input, { out: new Uint8Array(outputLimit) })
    // Avoid pinning a large oversized backing buffer if a member was much smaller than outputLimit.
    if (out.buffer.byteLength > 4096 && out.byteLength * 2 < out.buffer.byteLength) {
      return out.slice()
    }
    return out
  }

  // Streaming path: avoids allocating huge speculative buffers while aborting collection at outputLimit.
  const chunks: Uint8Array[] = []
  let total = 0
  let reachedLimit = false
  const stream = new Gunzip((chunk) => {
    if (reachedLimit || chunk.byteLength === 0) {
      return
    }
    const remaining = outputLimit - total
    if (chunk.byteLength >= remaining) {
      chunks.push(chunk.subarray(0, remaining))
      total = outputLimit
      reachedLimit = true
      return
    }
    chunks.push(chunk)
    total += chunk.byteLength
  })
  stream.push(input, true)

  if (chunks.length === 0) {
    return new Uint8Array(0)
  }
  if (chunks.length === 1) {
    return chunks[0]!
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

// Strict UTF-8 decoding: rejects leading UTF-8 BOM (EF BB BF) and ill-formed byte sequences.
function strictDecodeUtf8(input: Uint8Array): string | null {
  if (
    input.byteLength >= 3 &&
    input[0] === 0xef &&
    input[1] === 0xbb &&
    input[2] === 0xbf
  ) {
    return null
  }
  try {
    return FATAL_UTF8_DECODER.decode(input)
  } catch {
    return null
  }
}

async function brotliDecompress(
  input: Uint8Array,
  outputLimit: number
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('brotli' as CompressionFormat)
      const writer = ds.writable.getWriter()
      const copy = new Uint8Array(input.byteLength)
      copy.set(input)
      void writer.write(copy).then(() => writer.close())
      const reader = ds.readable.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > outputLimit) {
          throw new Error('Brotli stream exceeded outputLimit')
        }
        chunks.push(value)
      }
      const merged = new Uint8Array(new ArrayBuffer(total))
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }
      return merged
    } catch (error) {
      throw new Error(
        `Brotli decompression failed: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  throw new Error('Brotli decompression is not supported in this WebView runtime')
}

export const OrcaGzipUtf8Codec: OrcaGzipUtf8CodecModule = {
  gunzip: strictGunzip,
  decodeUtf8: strictDecodeUtf8,
  brotliDecompress
}
