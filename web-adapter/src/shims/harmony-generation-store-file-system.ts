import { File } from './expo-file-system'
import {
  createExpoGenerationFileSystem as upstreamCreateExpoGenerationFileSystem,
  generationDirectoryPath,
  type GenerationDirectoryEntry,
  type GenerationFileListing,
  type GenerationFileSystem
} from '../../../orca-upstream/mobile/src/mobile-web-shell/generations/generation-store-file-system'

export { generationDirectoryPath }
export type { GenerationDirectoryEntry, GenerationFileListing, GenerationFileSystem }

/**
 * HarmonyOS wrapper over upstream `createExpoGenerationFileSystem` that avoids calling
 * `file.create({ intermediates: true, overwrite: true })` immediately before `file.write(...)`.
 *
 * HarmonyOS `StorageBridge.fileWriteSync` already creates missing parent directories and opens
 * targets with `CREATE | TRUNC | WRITE_ONLY`, so skipping the pre-create removes 1 `fileStatJson`,
 * 1 `fileMkdirSync`, and 1 empty `fileWriteSync` IPC on every cache/draft write while keeping
 * standalone `File.create()` semantics untouched.
 */
export function createExpoGenerationFileSystem(rootUri: string): GenerationFileSystem {
  const base = upstreamCreateExpoGenerationFileSystem(rootUri)
  return {
    ...base,
    async writeBytes(uri, bytes) {
      await new File(uri).write(bytes)
    },
    async writeText(uri, text) {
      await new File(uri).write(text)
    }
  }
}
