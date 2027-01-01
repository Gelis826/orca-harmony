import { existsSync, realpathSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '../orca-upstream/mobile/node_modules/vitest/dist/config.js'

const adapterDir = fileURLToPath(new URL('.', import.meta.url))
const upstreamRoot = resolve(adapterDir, '../orca-upstream')
const mobileDir = resolve(upstreamRoot, 'mobile')
const upstreamRealRoot = existsSync(upstreamRoot) ? realpathSync(upstreamRoot) : upstreamRoot
const mobileRealDir = existsSync(mobileDir) ? realpathSync(mobileDir) : mobileDir

const HARMONY_TRANSPORT_PLATFORM_MODULES = new Set([
  'src/transport/connection/host-logical-client',
  'src/pairing/pre-profile-pairing-coordinator',
  'src/pairing/mobile-relay-pairing-journal-store',
  'src/pairing/mobile-relay-pairing-recovery',
  'src/host-credentials/mobile-relay-credential-bundle',
  'src/transport/relay/mobile-relay-direct-upgrade-journal',
  'src/diagnostics/connection/connection-revival-triggers',
  'src/host-credentials/host-device-key-store',
  'src/pairing/mobile-device-key-registration',
  'src/pairing/mobile-host-device-key-migration',
  'src/host-credentials/reported-device-label-store',
  'src/diagnostics/native-diagnostics-operations',
  'src/diagnostics/use-troubleshoot-diagnostics',
  'src/host-credentials/host-device-token-store'
])

const HARMONY_TRANSPORT_RN_SHIM = resolve(adapterDir, 'src/shims/harmony-transport-react-native.ts')
const HARMONY_RELAY_RESOLVE_SHIM = resolve(
  adapterDir,
  'src/shims/harmony-relay-director-resolve.ts'
)
const HARMONY_RELAY_WS_PLATFORM_SHIM = resolve(
  adapterDir,
  'src/shims/harmony-mobile-relay-client-platform.ts'
)
const HARMONY_WS_PAYLOAD_BYTES_SHIM = resolve(
  adapterDir,
  'src/shims/harmony-websocket-payload-bytes.ts'
)
const HARMONY_GEN_STORE_FS_SHIM = resolve(
  adapterDir,
  'src/shims/harmony-generation-store-file-system.ts'
)
const HARMONY_GLASS_SURFACE_SHIM = resolve(adapterDir, 'src/shims/harmony-glass-surface.ts')

function relativeToRoot(root: string, realRoot: string, absPath: string): string | null {
  const rel = relative(root, absPath).replace(/\\/g, '/')
  if (!rel.startsWith('..')) {
    return rel
  }
  if (realRoot !== root) {
    const realRel = relative(realRoot, absPath).replace(/\\/g, '/')
    if (!realRel.startsWith('..')) {
      return realRel
    }
  }
  return null
}

function mobileStem(absPath: string): string | null {
  const rel = relativeToRoot(mobileDir, mobileRealDir, absPath)
  if (!rel) {
    return null
  }
  return rel.replace(/(\.web)?\.(tsx?|jsx?)$/, '')
}

function upstreamStem(absPath: string): string | null {
  const rel = relativeToRoot(upstreamRoot, upstreamRealRoot, absPath)
  if (!rel) {
    return null
  }
  return rel.replace(/(\.web)?\.(tsx?|jsx?)$/, '')
}

const harmonyTransportVitestPlugin = {
  name: 'orca-harmony-transport-vitest',
  enforce: 'pre' as const,
  resolveId(source: string, importer?: string) {
    if (source === '@orca-test/host-logical-client') {
      return resolve(mobileDir, 'src/transport/connection/host-logical-client.ts')
    }
    if (source === '@orca-test/pre-profile-pairing-coordinator') {
      return resolve(mobileDir, 'src/pairing/pre-profile-pairing-coordinator.ts')
    }
    if (source === '@orca-test/host-store') {
      return resolve(mobileDir, 'src/host-catalog/host-store.ts')
    }
    if (source === 'react-native') {
      const cleanImporter = importer?.split('?')[0]
      if (cleanImporter) {
        const stem = mobileStem(cleanImporter)
        if (stem && HARMONY_TRANSPORT_PLATFORM_MODULES.has(stem)) {
          return HARMONY_TRANSPORT_RN_SHIM
        }
      }
      return resolve(mobileDir, 'node_modules/react-native-web/dist/index.js')
    }
    if (!importer) {
      return null
    }
    const cleanImporter = importer.split('?')[0]!
    if (source === '#shared/remote-runtime/relay/client/relay-director-resolve') {
      return HARMONY_RELAY_RESOLVE_SHIM
    }
    if (!source.startsWith('.')) {
      return null
    }
    const normImporter = cleanImporter.replace(/\\/g, '/')
    if (!normImporter.includes('/orca-upstream/')) {
      return null
    }
    const targetAbs = resolve(dirname(cleanImporter), source)
    const uStem = upstreamStem(targetAbs)
    if (uStem === 'src/shared/remote-runtime/relay/client/relay-director-resolve') {
      return HARMONY_RELAY_RESOLVE_SHIM
    }
    const mStem = mobileStem(targetAbs)
    if (mStem === 'src/transport/encryption/mobile-relay-client-platform') {
      return HARMONY_RELAY_WS_PLATFORM_SHIM
    }
    if (mStem === 'src/transport/encryption/websocket-payload-bytes') {
      return HARMONY_WS_PAYLOAD_BYTES_SHIM
    }
    if (mStem === 'src/mobile-web-shell/generations/generation-store-file-system') {
      return HARMONY_GEN_STORE_FS_SHIM
    }
    if (mStem === 'src/components/glass/glass-surface') {
      return HARMONY_GLASS_SURFACE_SHIM
    }
    return null
  }
}

export default defineConfig({
  root: adapterDir,
  define: {
    __DEV__: false
  },
  plugins: [harmonyTransportVitestPlugin],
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
      '#shared': resolve(upstreamRoot, 'src/shared'),
      react: resolve(mobileDir, 'node_modules/react'),
      'react-dom': resolve(mobileDir, 'node_modules/react-dom'),
      'react-test-renderer': resolve(mobileDir, 'node_modules/react-test-renderer'),
      'react-native-web': resolve(mobileDir, 'node_modules/react-native-web'),
      'expo-router': resolve(mobileDir, 'node_modules/expo-router'),
      'expo-constants': resolve(adapterDir, 'src/shims/expo-constants.ts'),
      'expo-crypto': resolve(adapterDir, 'src/shims/expo-crypto.ts'),
      'expo-secure-store': resolve(adapterDir, 'src/shims/expo-secure-store.ts'),
      'expo-clipboard': resolve(adapterDir, 'src/shims/expo-clipboard.ts'),
      'expo-haptics': resolve(adapterDir, 'src/shims/expo-haptics.ts'),
      'expo-keep-awake': resolve(adapterDir, 'src/shims/expo-keep-awake.ts'),
      'expo-linking': resolve(adapterDir, 'src/shims/expo-linking.ts'),
      'expo-localization': resolve(adapterDir, 'src/shims/expo-localization.ts'),
      'expo-modules-core': resolve(adapterDir, 'src/shims/expo-modules-core.ts'),
      'expo-network': resolve(adapterDir, 'src/shims/expo-network.ts'),
      'expo-notifications': resolve(adapterDir, 'src/shims/expo-notifications.ts'),
      'expo-file-system': resolve(adapterDir, 'src/shims/expo-file-system.ts'),
      'expo-image-picker': resolve(adapterDir, 'src/shims/expo-image-picker.ts'),
      'expo-document-picker': resolve(adapterDir, 'src/shims/expo-document-picker.ts'),
      'expo-web-browser': resolve(adapterDir, 'src/shims/expo-web-browser.ts'),
      '@orca/expo-two-way-audio': resolve(adapterDir, 'src/shims/expo-two-way-audio.ts'),
      '@orca-upstream-host-stack-navigation': resolve(
        mobileDir,
        'src/navigation/host-stack-navigation.ts'
      ),
      '@orca-upstream-session-pane-intent': resolve(
        mobileDir,
        'src/session/session-pane-intent.ts'
      ),
      '@orca-upstream-host-stack-route-match': resolve(
        mobileDir,
        'src/navigation/host-stack-route-match.ts'
      ),
      '@orca-upstream-host-client-hooks': resolve(
        mobileDir,
        'src/transport/connection/host-client-hooks.ts'
      ),
      '@orca-upstream-workspace-execution-host': resolve(
        mobileDir,
        'src/navigation/workspace-execution-host.ts'
      ),
      '@orca-upstream-workspace-peer-route': resolve(
        mobileDir,
        'src/navigation/workspace-peer-route.ts'
      ),
      '@orca-upstream-route-param-reader': resolve(
        mobileDir,
        'src/navigation/route-param-reader.ts'
      ),
      '@orca-upstream-execution-host-scoped-rpc': resolve(
        mobileDir,
        'src/worktree/execution-hosts/execution-host-scoped-rpc-client.ts'
      ),
      '@orca-upstream-mobile-file-media-download': resolve(
        mobileDir,
        'src/files/media/mobile-file-media-download.ts'
      ),
      '@orca-upstream-mobile-chat-attachment-read': resolve(
        mobileDir,
        'src/files/attachments/mobile-chat-attachment-read.ts'
      ),
      '@orca-upstream-attachment-paged-read': resolve(
        upstreamRoot,
        'src/shared/agent-session/agent-session-attachment-paged-read.ts'
      ),
      '@orca-upstream-connector-share-contract': resolve(
        upstreamRoot,
        'src/shared/connector-share-contract.ts'
      ),
      '@orca-upstream-mobile-home-tab-bar': resolve(
        mobileDir,
        'src/home/tabs/MobileHomeTabBar.tsx'
      ),
      '@orca-upstream-settings-screen-frame': resolve(
        mobileDir,
        'src/settings/settings-screen-frame.tsx'
      ),
      '@react-native-async-storage/async-storage': resolve(adapterDir, 'src/shims/async-storage.ts'),
      'lucide-react-native': resolve(mobileDir, 'node_modules/lucide-react-native'),
      'react-native-svg': resolve(
        mobileDir,
        'node_modules/react-native-svg/lib/module/elements.web.js'
      ),
      'react-native-safe-area-context': resolve(
        mobileDir,
        'node_modules/react-native-safe-area-context'
      ),
      zod: resolve(mobileDir, 'node_modules/zod'),
      tweetnacl: resolve(mobileDir, 'node_modules/tweetnacl'),
      fflate: resolve(mobileDir, 'node_modules/fflate'),
      '@noble/hashes': resolve(mobileDir, 'node_modules/@noble/hashes')
    }
  },
  test: {
    server: {
      deps: {
        inline: ['expo-router', 'react-native-safe-area-context', 'react-native-reanimated', 'react-native-worklets', 'lucide-react-native', 'react-native-svg']
      }
    },
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx']
  }
})
