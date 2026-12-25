import { Pressable, Text, View } from 'react-native'
import { ORCEA_BRAND } from '../brand/harmony-brand-config'
import { openExternalLink } from './harmony-external-link'
import { leaveHostRoute } from '@orca-upstream-host-route-exit'
import { useRouteHandoff } from '@orca-upstream-route-handoff'
import { radii, spacing, typography } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import {
  themedStyleSheet,
  useThemedStyles
} from '../../../orca-upstream/mobile/src/theme/themed-styles'
import type { Translate } from '../../../orca-upstream/mobile/src/i18n/mobile-i18n'
import { useMobileTranslation } from '../../../orca-upstream/mobile/src/i18n/use-mobile-translation'
import { HostUpdateNotice } from '@orca-upstream-host-update-notice'

export const ORCEA_RELEASES_URL = ORCEA_BRAND.releasesUrl

export type BlockedVerdict =
  | { readonly kind: 'blocked'; readonly reason: 'mobile-too-old' | 'bundle-shell-too-old' | 'page-route-grant-missing' | 'desktop-too-old' | 'bundle-unavailable' | 'page-route-unlisted' | 'bundle-swap-deferred' }
  | { readonly kind: 'blocked'; readonly reason: 'bundle-incompatible'; readonly side?: 'desktop' | 'mobile' }

type Props = {
  verdict: BlockedVerdict
}

type BlockRemedy = 'update-mobile' | 'update-desktop' | 'refresh-bundle'

function blockRemedy(verdict: BlockedVerdict): BlockRemedy {
  switch (verdict.reason) {
    case 'mobile-too-old':
    case 'bundle-shell-too-old':
    case 'page-route-grant-missing':
      return 'update-mobile'
    case 'desktop-too-old':
    case 'bundle-unavailable':
    case 'page-route-unlisted':
      return 'update-desktop'
    case 'bundle-swap-deferred':
      return 'refresh-bundle'
    case 'bundle-incompatible':
      return verdict.side === 'desktop' ? 'update-desktop' : 'refresh-bundle'
  }
}

/** HarmonyOS edition always directs mobile-side updates to `Gelis826/orca-harmony/releases`. */
export function useMobileUpdateLink(): { label: string; url: string } {
  const t = useMobileTranslation()
  return {
    label: t('components.protocolBlockScreen.openGitHubReleases', 'Open GitHub Releases'),
    url: ORCEA_RELEASES_URL
  }
}

function blockTitle(remedy: Exclude<BlockRemedy, 'update-desktop'>, t: Translate): string {
  switch (remedy) {
    case 'update-mobile':
      return t('components.protocolBlockScreen.updateMobileTitle', 'Update Orcea')
    case 'refresh-bundle':
      return t(
        'components.protocolBlockScreen.refreshWorkspaceTitle',
        'Refresh the mobile workspace'
      )
  }
}

function blockBody(
  verdict: BlockedVerdict,
  remedy: Exclude<BlockRemedy, 'update-desktop'>,
  t: Translate
): string {
  if (remedy === 'refresh-bundle') {
    return t(
      'components.protocolBlockScreen.refreshWorkspaceBody',
      'The workspace cached for this host is older than the host expects. Reconnect to this host to download the current one.'
    )
  }
  if (verdict.reason === 'mobile-too-old') {
    return t(
      'components.protocolBlockScreen.mobileTooOldGitHubReleases',
      'This host needs a newer version of Orcea. Update Orcea from GitHub Releases, then try this host again.'
    )
  }
  return t(
    'components.protocolBlockScreen.workspaceNeedsUpdateGitHubReleases',
    "This host's mobile workspace needs a newer version of Orcea. Update Orcea from GitHub Releases, then try this host again."
  )
}

export function ProtocolBlockScreen({ verdict }: Props) {
  const remedy = blockRemedy(verdict)
  return remedy === 'update-desktop' ? (
    <DesktopUpdateWall reachable={verdict.reason !== 'desktop-too-old'} />
  ) : (
    <PhoneSideWall verdict={verdict} remedy={remedy} />
  )
}

function DesktopUpdateWall({ reachable }: { reachable: boolean }) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const router = useRouteHandoff()
  const back = {
    label: t('components.protocolBlockScreen.backToHosts', 'Back to hosts'),
    onPress: () => leaveHostRoute(router)
  }
  return (
    <View style={styles.notice}>
      <HostUpdateNotice
        variant="screen"
        computer
        feature={t(
          'components.protocolBlockScreen.desktopUpdateFeature',
          'This phone needs a newer Orca there. On the computer, open Orca and check for updates.'
        )}
        {...(reachable ? { recheck: back } : { unreachable: back })}
      />
    </View>
  )
}

function PhoneSideWall({
  verdict,
  remedy
}: {
  verdict: BlockedVerdict
  remedy: Exclude<BlockRemedy, 'update-desktop'>
}) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const router = useRouteHandoff()
  const mobileAction = useMobileUpdateLink()
  const primaryAction = remedy === 'refresh-bundle' ? null : mobileAction

  const title = blockTitle(remedy, t)
  const body = blockBody(verdict, remedy, t)
  const recoveryNote =
    remedy === 'refresh-bundle'
      ? t(
          'components.protocolBlockScreen.refreshRecoveryNote',
          'If this message stays, remove this host and pair it again.'
        )
      : t(
          'components.protocolBlockScreen.updateRecoveryNote',
          'Already updated? Go back to Hosts and refresh the connection. If this message stays, remove this host and pair it again.'
        )

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
        {primaryAction ? (
          <Pressable
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            onPress={() => {
              void openExternalLink(primaryAction.url)
            }}
          >
            <Text style={styles.primaryButtonText}>{primaryAction.label}</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          onPress={() => {
            leaveHostRoute(router)
          }}
        >
          <Text style={styles.secondaryButtonText}>
            {t('components.protocolBlockScreen.backToHosts', 'Back to hosts')}
          </Text>
        </Pressable>
        <Text style={styles.recoveryNote}>{recoveryNote}</Text>
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  notice: {
    flex: 1,
    backgroundColor: colors.bgBase
  },
  container: {
    flex: 1,
    backgroundColor: colors.bgBase,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg
  },
  card: {
    backgroundColor: colors.bgPanel,
    borderRadius: radii.surface,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  title: {
    fontSize: typography.titleSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.sm
  },
  body: {
    fontSize: typography.bodySize,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: spacing.lg
  },
  primaryButton: {
    backgroundColor: colors.textPrimary,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.control,
    alignItems: 'center',
    marginBottom: spacing.sm
  },
  primaryButtonText: {
    fontSize: typography.bodySize,
    fontWeight: '600',
    color: colors.bgBase
  },
  secondaryButton: {
    backgroundColor: colors.bgRaised,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.control,
    alignItems: 'center'
  },
  secondaryButtonText: {
    fontSize: typography.bodySize,
    fontWeight: '600',
    color: colors.textPrimary
  },
  recoveryNote: {
    fontSize: typography.metaSize,
    color: colors.textMuted,
    lineHeight: 17,
    marginTop: spacing.md
  },
  pressed: {
    opacity: 0.7
  }
}))
