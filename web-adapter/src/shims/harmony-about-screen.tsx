import { useState, type ReactNode } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import {
  Bug,
  ExternalLink,
  FileText,
  Globe,
  Mail,
  Scale,
  Shield,
  ShieldCheck
} from 'lucide-react-native'
import Svg, { Path } from 'react-native-svg'
import {
  getHarmonyInitialState,
  openHarmonyLegalDocument
} from '../bridge/harmony-bridge-client'
import {
  isChineseUiLocale,
  ORCEA_BRAND,
  type OrceaLegalDocKind
} from '../brand/harmony-brand-config'
import {
  LIST_LEADING_INSET,
  ListRow
} from '../../../orca-upstream/mobile/src/components/list/ListGroup'
import { getMobileUiLocale } from '../../../orca-upstream/mobile/src/i18n/mobile-i18n'
import { useMobileTranslation } from '../../../orca-upstream/mobile/src/i18n/use-mobile-translation'
import { spacing, type, typography } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import {
  themedStyleSheet,
  useThemedStyles
} from '../../../orca-upstream/mobile/src/theme/themed-styles'
import { useMobileColors } from '../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme'
import {
  SettingsScreen,
  SettingsSection
} from '../../../orca-upstream/mobile/src/settings/settings-screen-frame'

function GithubIcon({ size = 18, color }: { size?: number; color?: string }) {
  const colors = useMobileColors()
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color ?? colors.textSecondary}>
      <Path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
    </Svg>
  )
}

export default function AboutScreen({
  onBack,
  openExternal,
  versionLabel,
  onVersionPress,
  children,
  icpFilingNo: icpFilingNoProp
}: {
  onBack: () => void
  openExternal: (url: string) => Promise<unknown>
  versionLabel: string
  /** Hidden crash test counts 7 taps here. */
  onVersionPress?: () => void
  children?: ReactNode
  icpFilingNo?: string
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const [error, setError] = useState(false)
  const zh = isChineseUiLocale(getMobileUiLocale())

  const icpFilingNo = (icpFilingNoProp ?? getHarmonyInitialState().icpFilingNo ?? '').trim()

  const openLink = (url: string) => {
    setError(false)
    void openExternal(url).catch(() => setError(true))
  }

  const openLegal = (docType: OrceaLegalDocKind) => {
    setError(false)
    void openHarmonyLegalDocument(docType)
      .then((res) => {
        if (!res.ok) {
          void openExternal(ORCEA_BRAND.repoUrl).catch(() => setError(true))
        }
      })
      .catch(() => setError(true))
  }

  return (
    <SettingsScreen title={t('settings.aboutScreen.title', zh ? '关于' : 'About')} onBack={onBack}>
      <View style={styles.brand}>
        <Image
          source={{ uri: ORCEA_BRAND.appIconUrl }}
          style={styles.appIcon}
          resizeMode="cover"
          accessibilityLabel={ORCEA_BRAND.appName}
        />
        <Text style={styles.brandName}>{ORCEA_BRAND.appName}</Text>
        <Text style={styles.brandSub}>
          {zh
            ? '基于 stablyai/orca 的独立第三方鸿蒙客户端'
            : 'Independent third-party HarmonyOS client based on stablyai/orca'}
        </Text>
      </View>

      <SettingsSection
        first
        title={zh ? '鸿蒙版（Orcea）' : 'HarmonyOS Edition (Orcea)'}
        separatorInset={LIST_LEADING_INSET}
      >
        <ListRow
          key="harmony-repo"
          title={ORCEA_BRAND.repoName}
          subtitle={zh ? '源码仓库与版本说明' : 'Source repository & release notes'}
          leading={<GithubIcon size={18} />}
          onPress={() => openLink(ORCEA_BRAND.repoUrl)}
        />
        <ListRow
          key="harmony-issues"
          title={zh ? '问题反馈' : 'Report an issue'}
          subtitle={ORCEA_BRAND.issuesUrl.replace('https://', '')}
          leading={<Bug size={18} color={colors.textSecondary} />}
          onPress={() => openLink(ORCEA_BRAND.issuesUrl)}
        />
        <ListRow
          key="harmony-email"
          title={zh ? '联系邮箱' : 'Contact email'}
          subtitle={`${ORCEA_BRAND.developerName} · ${ORCEA_BRAND.supportEmail}`}
          leading={<Mail size={18} color={colors.textSecondary} />}
          onPress={() => openLink(`mailto:${ORCEA_BRAND.supportEmail}`)}
        />
      </SettingsSection>

      <SettingsSection
        title={zh ? '法律与备案' : 'Legal & Compliance'}
        separatorInset={LIST_LEADING_INSET}
      >
        <ListRow
          key="legal-privacy"
          title={zh ? '隐私政策' : 'Privacy Policy'}
          leading={<Shield size={18} color={colors.textSecondary} />}
          navigates
          onPress={() => openLegal('privacy')}
        />
        <ListRow
          key="legal-terms"
          title={zh ? '用户协议' : 'User Agreement'}
          leading={<FileText size={18} color={colors.textSecondary} />}
          navigates
          onPress={() => openLegal('terms')}
        />
        <ListRow
          key="legal-licenses"
          title={zh ? '开源许可与第三方声明' : 'Open-Source Licenses'}
          subtitle={ORCEA_BRAND.licenseName}
          leading={<Scale size={18} color={colors.textSecondary} />}
          navigates
          onPress={() => openLegal('licenses')}
        />
        {icpFilingNo.length > 0 ? (
          <ListRow
            key="icp-filing"
            title={zh ? `ICP 备案号：${icpFilingNo}` : `ICP Filing: ${icpFilingNo}`}
            subtitle="beian.miit.gov.cn"
            leading={<ShieldCheck size={18} color={colors.textSecondary} />}
            onPress={() => openLink(ORCEA_BRAND.miitBeianUrl)}
          />
        ) : null}
      </SettingsSection>

      <SettingsSection
        title={zh ? '上游致谢（非官方隶属）' : 'Upstream Credits (Unofficial)'}
        separatorInset={LIST_LEADING_INSET}
      >
        <ListRow
          key="upstream-source"
          title={ORCEA_BRAND.upstreamRepoName}
          subtitle={`${ORCEA_BRAND.licenseName} · ${ORCEA_BRAND.upstreamCopyright}`}
          leading={<GithubIcon size={18} />}
          accessory={<ExternalLink size={14} color={colors.textMuted} />}
          onPress={() => openLink(ORCEA_BRAND.upstreamRepoUrl)}
        />
        <ListRow
          key="upstream-website"
          title="orca.dev"
          subtitle={zh ? '上游 Orca 官方网站' : 'Upstream Orca official website'}
          leading={<Globe size={18} color={colors.textSecondary} />}
          accessory={<ExternalLink size={14} color={colors.textMuted} />}
          onPress={() => openLink(ORCEA_BRAND.upstreamSiteUrl)}
        />
      </SettingsSection>

      {children}

      {/* Not a control to a screen reader: the 7 taps only open the hidden crash test. */}
      <Pressable accessible={false} onPress={onVersionPress}>
        <Text style={styles.versionText}>{versionLabel}</Text>
      </Pressable>
      <Text style={styles.attributionFooter}>
        {zh
          ? `与 Lovecast Inc. / Stably AI 无隶属关系 · ${ORCEA_BRAND.upstreamCopyright}`
          : `Not affiliated with Lovecast Inc. / Stably AI · ${ORCEA_BRAND.upstreamCopyright}`}
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {t(
            'settings.aboutScreen.openLinkFailed',
            zh ? '无法打开链接。请重试' : 'Could not open the link. Try again.'
          )}
        </Text>
      )}
    </SettingsScreen>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  brand: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg
  },
  appIcon: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: colors.bgRaised
  },
  brandName: {
    ...type.pageTitle,
    color: colors.textPrimary,
    marginTop: spacing.sm
  },
  brandSub: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
    marginTop: spacing.xs,
    textAlign: 'center'
  },
  versionText: {
    marginTop: spacing.lg,
    textAlign: 'center',
    fontSize: typography.metaSize,
    color: colors.textMuted
  },
  attributionFooter: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    textAlign: 'center',
    fontSize: 11,
    color: colors.textMuted,
    opacity: 0.85
  },
  errorText: {
    marginTop: spacing.sm,
    textAlign: 'center',
    fontSize: typography.metaSize,
    color: colors.statusRed
  }
}))
