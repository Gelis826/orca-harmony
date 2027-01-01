import { describe, expect, it } from 'vitest'
import {
  classifyRemoteChatImageUrl,
  classifyRemoteImageRefBlock,
  isHarmonySandboxMediaUrl
} from '../shims/harmony-remote-chat-image-url'
import { HARMONY_UPSTREAM_SHARED_OVERRIDES } from '../../scripts/build-harmony-web.mjs'

const VALID_TOKEN = '0123456789abcdef0123456789abcdef'
const VALID_SANDBOX_URL = `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN}`

describe('harmony-remote-chat-image-url shim', () => {
  it('registers the upstream shared override mapping', () => {
    expect(HARMONY_UPSTREAM_SHARED_OVERRIDES.get('src/shared/native-chat/media/remote-chat-image-url')).toContain(
      'harmony-remote-chat-image-url.ts'
    )
  })

  it('exempts exact 32-hex HarmonyOS sandbox media URLs in classifyRemoteImageRefBlock', () => {
    expect(isHarmonySandboxMediaUrl(VALID_SANDBOX_URL)).toBe(true)
    expect(classifyRemoteImageRefBlock({ url: VALID_SANDBOX_URL })).toBeNull()
    expect(classifyRemoteImageRefBlock({ url: `  ${VALID_SANDBOX_URL}  ` })).toBeNull()
    expect(classifyRemoteImageRefBlock({ path: VALID_SANDBOX_URL })).toBeNull()
    expect(classifyRemoteImageRefBlock({ url: '   ', path: VALID_SANDBOX_URL })).toBeNull()
  })

  it('keeps classifyRemoteChatImageUrl gated for markdown images including sandbox URLs', () => {
    expect(classifyRemoteChatImageUrl(VALID_SANDBOX_URL)).toEqual({
      kind: 'https',
      url: VALID_SANDBOX_URL,
      displayHost: 'orca.harmony.local'
    })
  })

  it('still gates malformed, traversed, queried, wrong-scheme, wrong-host, and external URLs', () => {
    const gatedUrls = [
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN}?foo=1`,
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN}#hash`,
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN}/extra`,
      'https://orca.harmony.local/__sandbox-media/../other',
      `https://orca.harmony.local/__sandbox-media/..%2f${VALID_TOKEN}`,
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN.slice(0, 31)}`,
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN}a`,
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN.toUpperCase()}`,
      `https://orca.harmony.local/__sandbox-media/${VALID_TOKEN.replace('0', 'g')}`,
      'https://orca.harmony.local/assets/logo.png',
      `http://orca.harmony.local/__sandbox-media/${VALID_TOKEN}`,
      `https://orca.harmony.local:8443/__sandbox-media/${VALID_TOKEN}`,
      `https://orca.harmony.local.evil.example/__sandbox-media/${VALID_TOKEN}`,
      `https://evil.example/__sandbox-media/${VALID_TOKEN}`,
      'https://example.com/photo.png',
      'http://127.0.0.1:8080/probe.png'
    ]

    for (const url of gatedUrls) {
      expect(isHarmonySandboxMediaUrl(url)).toBe(false)
      expect(classifyRemoteImageRefBlock({ url })).not.toBeNull()
    }

    // External block.url must take precedence over a sandbox block.path.
    expect(
      classifyRemoteImageRefBlock({
        url: 'https://evil.example/exfil.png',
        path: VALID_SANDBOX_URL
      })
    ).toEqual({
      kind: 'https',
      url: 'https://evil.example/exfil.png',
      displayHost: 'evil.example'
    })
  })
})
