/**
 * Single source of truth for Orcea branding, URLs, and AGC/MIIT compliance info on the Web layer.
 * Mirrors `harmony-app/entry/src/main/ets/constants/AppBrandConfig.ets`.
 */
export const ORCEA_BRAND = {
  appName: 'Orcea',
  bundleName: 'dev.orca.hm',
  developerName: 'Gelis.xu',
  supportEmail: '806938079@qq.com',
  repoName: 'Gelis826/orca-harmony',
  repoUrl: 'https://github.com/Gelis826/orca-harmony',
  issuesUrl: 'https://github.com/Gelis826/orca-harmony/issues',
  releasesUrl: 'https://github.com/Gelis826/orca-harmony/releases',
  upstreamRepoName: 'stablyai/orca',
  upstreamRepoUrl: 'https://github.com/stablyai/orca',
  upstreamSiteUrl: 'https://orca.dev',
  upstreamCopyright: 'Copyright (c) 2026 Lovecast Inc.',
  licenseName: 'MIT License',
  miitBeianUrl: 'https://beian.miit.gov.cn',
  /** Served directly by HarmonyOS `Index.ets` from native `$r('app.media.startIcon')` (zero duplication). */
  appIconUrl: '/__orcea-icon.png'
} as const

export type OrceaLegalDocKind = 'privacy' | 'terms' | 'licenses'

export function isChineseUiLocale(locale?: string): boolean {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('zh')
}
