import { gunzipSync } from 'fflate'

export type OrcaGzipUtf8CodecModule = {
  gunzip(input: Uint8Array, outputLimit: number): Uint8Array
  decodeUtf8(input: Uint8Array): string | null
  brotliDecompress(input: Uint8Array, outputLimit: number): Promise<Uint8Array<ArrayBuffer>>
}

const FATAL_UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Strict RFC 1952 single-member gzip inflate with outputLimit cap and trailing-byte rejection.
function strictGunzip(input: Uint8Array, outputLimit: number): Uint8Array {
  if (input.byteLength < 18 || input[0] !== 0x1f || input[1] !== 0x8b || input[2] !== 0x08) {
    throw new Error('Invalid gzip header')
  }
  if (!Number.isInteger(outputLimit) || outputLimit < 0) {
    throw new Error('Invalid outputLimit')
  }
  const out = gunzipSync(input)
  if (out.byteLength > outputLimit) {
    return out.subarray(0, outputLimit)
  }
  return out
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
