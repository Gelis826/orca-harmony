import {
  Bell,
  Globe,
  Info,
  LifeBuoy,
  MessageSquare,
  Mic,
  MonitorSmartphone,
  Shield,
  SunMoon,
  Terminal,
  Wrench
} from 'lucide-react-native'
import { openHarmonyLegalDocument } from '../bridge/harmony-bridge-client'
import { ORCEA_BRAND } from '../brand/harmony-brand-config'
import type { MobileSettingsMenuItem } from '../../../orca-upstream/mobile/src/settings/mobile-settings-menu'
import type { Translate } from '../../../orca-upstream/mobile/src/i18n/mobile-i18n'

/**
 * HarmonyOS settings menu override:
 * - "Privacy policy" opens the in-app native Orcea Privacy Policy sheet (never upstream orca.dev/privacy).
 * - "Support" opens `Gelis826/orca-harmony/issues` (never upstream stablyai/orca/issues).
 */
export function mobileSettingsMenuGroups({
  push,
  openExternal,
  appearanceValue,
  aboutValue,
  t
}: {
  push: (route: string) => void
  openExternal: (url: string) => void
  appearanceValue?: string
  aboutValue?: string
  t: Translate
}): [
  MobileSettingsMenuItem[],
  MobileSettingsMenuItem[],
  MobileSettingsMenuItem[],
  MobileSettingsMenuItem[]
] {
  return [
    [
      {
        id: 'hosts',
        label: t('diagnostics.useTroubleshootDiagnostics.hosts', 'Hosts'),
        icon: MonitorSmartphone,
        onPress: () => push('/host-settings')
      }
    ],
    [
      {
        id: 'appearance',
        label: t('settings.menuItems.appearance', 'Appearance'),
        icon: SunMoon,
        value: appearanceValue,
        onPress: () => push('/appearance-settings')
      },
      {
        id: 'notifications',
        label: t('settings.menuItems.notifications', 'Notifications'),
        icon: Bell,
        onPress: () => push('/notifications')
      },
      {
        id: 'voice',
        label: t('settings.menuItems.voice', 'Voice'),
        icon: Mic,
        onPress: () => push('/voice-settings')
      }
    ],
    [
      {
        id: 'terminal',
        label: t('settings.menuItems.terminal', 'Terminal'),
        icon: Terminal,
        onPress: () => push('/terminal-settings')
      },
      {
        id: 'nativeChat',
        label: t('settings.menuItems.chat', 'Chat'),
        icon: MessageSquare,
        onPress: () => push('/native-chat-settings')
      },
      {
        id: 'browser',
        label: t('settings.menuItems.browser', 'Browser'),
        icon: Globe,
        onPress: () => push('/browser-settings')
      }
    ],
    [
      {
        id: 'troubleshoot',
        label: t('settings.menuItems.troubleshooting', 'Troubleshooting'),
        icon: Wrench,
        onPress: () => push('/troubleshoot')
      },
      {
        id: 'about',
        label: t('settings.menuItems.about', 'About'),
        icon: Info,
        value: aboutValue,
        onPress: () => push('/about')
      },
      {
        id: 'privacyPolicy',
        label: t('settings.menuScreen.privacyPolicy', 'Privacy policy'),
        icon: Shield,
        onPress: () => {
          void openHarmonyLegalDocument('privacy')
            .then((res) => {
              if (!res.ok) {
                openExternal(ORCEA_BRAND.repoUrl)
              }
            })
            .catch(() => openExternal(ORCEA_BRAND.repoUrl))
        }
      },
      {
        id: 'support',
        label: t('settings.menuScreen.support', 'Support'),
        icon: LifeBuoy,
        external: true,
        onPress: () => openExternal(ORCEA_BRAND.issuesUrl)
      }
    ]
  ]
}
