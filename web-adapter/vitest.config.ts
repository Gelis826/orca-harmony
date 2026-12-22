import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '../orca-upstream/mobile/node_modules/vitest/dist/config.js'

const adapterDir = fileURLToPath(new URL('.', import.meta.url))
const mobileDir = resolve(adapterDir, '../orca-upstream/mobile')

export default defineConfig({
  root: adapterDir,
  oxc: {
    tsconfig: {
      compilerOptions: {
        target: 'ES2022',
        jsx: 'react-jsx'
      }
    }
  },
  resolve: {
    alias: {
      react: resolve(mobileDir, 'node_modules/react'),
      'react-dom': resolve(mobileDir, 'node_modules/react-dom'),
      'react-native': resolve(mobileDir, 'node_modules/react-native-web'),
      'expo-router': resolve(mobileDir, 'node_modules/expo-router'),
      'expo-crypto': resolve(adapterDir, 'src/shims/expo-crypto.ts'),
      'expo-secure-store': resolve(adapterDir, 'src/shims/expo-secure-store.ts'),
      'expo-clipboard': resolve(adapterDir, 'src/shims/expo-clipboard.ts'),
      'expo-haptics': resolve(adapterDir, 'src/shims/expo-haptics.ts'),
      'expo-keep-awake': resolve(adapterDir, 'src/shims/expo-keep-awake.ts'),
      'expo-linking': resolve(adapterDir, 'src/shims/expo-linking.ts'),
      'expo-localization': resolve(adapterDir, 'src/shims/expo-localization.ts'),
      'expo-network': resolve(adapterDir, 'src/shims/expo-network.ts'),
      'expo-notifications': resolve(adapterDir, 'src/shims/expo-notifications.ts'),
      'expo-file-system': resolve(adapterDir, 'src/shims/expo-file-system.ts'),
      'expo-image-picker': resolve(adapterDir, 'src/shims/expo-image-picker.ts'),
      'expo-document-picker': resolve(adapterDir, 'src/shims/expo-document-picker.ts'),
      '@orca/expo-two-way-audio': resolve(adapterDir, 'src/shims/expo-two-way-audio.ts'),
      '@react-native-async-storage/async-storage': resolve(adapterDir, 'src/shims/async-storage.ts'),
      tweetnacl: resolve(mobileDir, 'node_modules/tweetnacl'),
      fflate: resolve(mobileDir, 'node_modules/fflate'),
      '@noble/hashes': resolve(mobileDir, 'node_modules/@noble/hashes')
    }
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx']
  }
})
