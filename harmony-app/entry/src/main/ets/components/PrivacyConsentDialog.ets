import {
  APP_NAME,
  PRIVACY_POLICY_VERSION,
  REPO_NAME,
  SUPPORT_EMAIL,
  UPSTREAM_COPYRIGHT,
  UPSTREAM_REPO_NAME
} from '../constants/AppBrandConfig';
import {
  getLegalDocument,
  isEnglishLocale,
  LegalDocumentData,
  LegalDocumentKind,
  LegalSection
} from '../model/LegalDocuments';

/**
 * First-launch Privacy Policy & User Agreement consent gate required for
 * Huawei AppGallery Connect (AGC) / AppTest compliance.
 *
 * Rendered before ArkWeb or network observers initialize so zero network
 * activity or device-state reads occur prior to explicit user consent.
 * Includes in-app full-text viewers for Privacy Policy, User Agreement, and
 * Open-Source Licenses (zh/en) with adaptive safe-area height layout.
 */
@Component
export struct PrivacyConsentDialog {
  @Prop colorScheme: string = 'dark';
  @Prop localeTag: string = 'zh-CN';
  @Prop safeTopVp: number = 0;
  @Prop safeBottomVp: number = 0;
  onAccept: () => void = () => {};
  onDecline: () => void = () => {};

  @State activeDoc: string = '';

  private isLight(): boolean {
    return this.colorScheme === 'light';
  }

  private isEn(): boolean {
    return isEnglishLocale(this.localeTag);
  }

  private primaryText(): string {
    return this.isLight() ? '#111111' : '#F5F5F5';
  }

  private bodyText(): string {
    return this.isLight() ? '#333333' : '#CCCCCC';
  }

  private mutedText(): string {
    return this.isLight() ? '#555555' : '#A8A8A8';
  }

  private accentColor(): string {
    return this.isLight() ? '#0A59F7' : '#6AA3FF';
  }

  private cardBg(): string {
    return this.isLight() ? '#F5F6F8' : '#262629';
  }

  private setActiveDocAnimated(nextDoc: string): void {
    this.getUIContext().animateTo({ duration: 180, curve: Curve.EaseOut }, () => {
      this.activeDoc = nextDoc;
    });
  }

  private getActiveDoc(): LegalDocumentData {
    const kind: LegalDocumentKind =
      this.activeDoc === 'terms'
        ? 'terms'
        : this.activeDoc === 'licenses'
          ? 'licenses'
          : 'privacy';
    return getLegalDocument(kind, this.localeTag);
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor(this.isLight() ? '#F2F3F5' : '#0B0B0D')

      Column({ space: 0 }) {
        // Header (fixed, never clipped)
        Row() {
          if (this.activeDoc.length > 0) {
            Text(this.isEn() ? 'Back' : '返回摘要')
              .fontSize(13.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.accentColor())
              .padding({ right: 10, top: 4, bottom: 4 })
              .borderRadius(8)
              .hoverEffect(HoverEffect.Highlight)
              .onClick(() => {
                this.setActiveDocAnimated('');
              })
          }

          Text(
            this.activeDoc.length > 0
              ? this.getActiveDoc().title
              : this.isEn()
                ? 'Privacy & User Agreement'
                : '隐私政策与用户协议'
          )
            .fontSize(18)
            .maxFontScale(1.3)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.primaryText())
            .layoutWeight(1)
            .textAlign(this.activeDoc.length > 0 ? TextAlign.Start : TextAlign.Center)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .flexShrink(0)
        .padding({ left: 20, right: 20, top: 20, bottom: 14 })

        Divider()
          .color(this.isLight() ? '#E6E8EC' : '#2C2C2E')
          .strokeWidth(0.5)
          .flexShrink(0)

        // Scrollable content area (definite height + layoutWeight for full legal docs prevents bottom clipping)
        Scroll() {
          if (this.activeDoc.length > 0) {
            Column({ space: 10 }) {
              Text(this.getActiveDoc().updatedAt)
                .fontSize(12)
                .fontColor(this.mutedText())

              ForEach(this.getActiveDoc().sections, (section: LegalSection, idx: number) => {
                Column({ space: 5 }) {
                  Text(section.heading)
                    .fontSize(13.5)
                    .fontWeight(FontWeight.Bold)
                    .fontColor(this.primaryText())
                    .width('100%')
                  Text(section.body)
                    .fontSize(12.5)
                    .lineHeight(19)
                    .fontColor(this.bodyText())
                    .width('100%')
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
                .padding(12)
                .borderRadius(12)
                .backgroundColor(this.cardBg())
              }, (section: LegalSection, idx: number) => `${this.activeDoc}_${this.localeTag}_${idx}_${section.heading}`)
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')
            .padding({ left: 16, right: 16, top: 14, bottom: 28 })
          } else {
            Column({ space: 10 }) {
              Text(
                this.isEn()
                  ? `Welcome to ${APP_NAME}! Please review this summary before getting started:`
                  : `欢迎使用 ${APP_NAME}！为保障您的合法权益与数据安全，请在开始使用前阅读以下说明：`
              )
                .fontSize(13.5)
                .lineHeight(20)
                .fontColor(this.bodyText())

              Text(
                this.isEn()
                  ? `1. Unofficial Community Client\n${APP_NAME} is an independent HarmonyOS client adapted from MIT-licensed ${UPSTREAM_REPO_NAME} (${UPSTREAM_COPYRIGHT}). It is not affiliated with Lovecast Inc. / Stably AI.`
                  : `1. 独立开源社区客户端声明\n${APP_NAME} 为基于 MIT 开源项目 ${UPSTREAM_REPO_NAME}（${UPSTREAM_COPYRIGHT}）独立适配构建的 HarmonyOS 客户端，与 Lovecast Inc. / Stably AI 无隶属关系。`
              )
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.mutedText())

              Text(
                this.isEn()
                  ? '2. End-to-End Encryption & Zero Tracking\nPairing keys stay in HarmonyOS @kit.AssetStoreKit secure storage. Chats, terminals, and files travel E2EE solely between your phone and your paired computer. No ads, analytics SDKs, or silent uploads to orca.dev.'
                  : '2. 端到端加密与零追踪\n配对密钥仅加密保存在本机系统安全存储（AssetStoreKit）；会话、终端与文件仅在手机与已配对电脑间端到端加密传输，不接入广告/统计 SDK，也不向 orca.dev 静默上报诊断日志。'
              )
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.mutedText())

              Text(
                this.isEn()
                  ? '3. Minimal Permissions (Zero Restricted ACLs)\nOnly INTERNET, GET_NETWORK_INFO, VIBRATE, and optional on-demand MICROPHONE are declared. QR scan, clipboard paste, and file picking use HarmonyOS system security controls.'
                  : '3. 最小化权限（零受限 ACL）\n仅声明网络、网络状态、震动与按需麦克风 4 项常规权限；扫码、剪贴板粘贴、选图选文件与保存均通过 ScanKit、PasteButton 安全控件与系统选择器完成。'
              )
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.mutedText())

              Text() {
                Span(this.isEn() ? 'By continuing, you agree to our ' : '继续使用即表示您已阅读并同意 ')
                  .fontColor(this.mutedText())
                Span(this.isEn() ? 'Privacy Policy' : '《隐私政策》')
                  .fontColor(this.accentColor())
                  .fontWeight(FontWeight.Medium)
                  .decoration({ type: TextDecorationType.Underline, color: this.accentColor() })
                  .onClick(() => {
                    this.setActiveDocAnimated('privacy');
                  })
                Span(this.isEn() ? ', ' : '、')
                  .fontColor(this.mutedText())
                Span(this.isEn() ? 'User Agreement' : '《用户协议》')
                  .fontColor(this.accentColor())
                  .fontWeight(FontWeight.Medium)
                  .decoration({ type: TextDecorationType.Underline, color: this.accentColor() })
                  .onClick(() => {
                    this.setActiveDocAnimated('terms');
                  })
                Span(this.isEn() ? ', and may review ' : '，并可随时查阅')
                  .fontColor(this.mutedText())
                Span(this.isEn() ? 'Open-Source Licenses' : '《开源许可与第三方声明》')
                  .fontColor(this.accentColor())
                  .fontWeight(FontWeight.Medium)
                  .decoration({ type: TextDecorationType.Underline, color: this.accentColor() })
                  .onClick(() => {
                    this.setActiveDocAnimated('licenses');
                  })
                Span(this.isEn() ? '.' : '。')
                  .fontColor(this.mutedText())
              }
              .fontSize(13)
              .lineHeight(20)
              .width('100%')
              .margin({ top: 2 })

              Text(
                this.isEn()
                  ? `Policy v${PRIVACY_POLICY_VERSION} · ${REPO_NAME} · ${SUPPORT_EMAIL}`
                  : `协议版本 v${PRIVACY_POLICY_VERSION} · ${REPO_NAME} · ${SUPPORT_EMAIL}`
              )
                .fontSize(11.5)
                .fontColor(this.mutedText())
                .margin({ top: 2 })
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')
            .padding({ left: 20, right: 20, top: 14, bottom: 20 })
          }
        }
        .width('100%')
        .layoutWeight(this.activeDoc.length > 0 ? 1 : 0)
        .flexShrink(1)
        .scrollBar(BarState.Auto)
        .edgeEffect(EdgeEffect.Spring)

        Divider()
          .color(this.isLight() ? '#E6E8EC' : '#2C2C2E')
          .strokeWidth(0.5)
          .flexShrink(0)

        // Footer action buttons (fixed, never clipped)
        Row({ space: 12 }) {
          Button(this.isEn() ? 'Decline & Exit' : '不同意并退出', { type: ButtonType.Capsule })
            .constraintSize({ minHeight: 44 })
            .layoutWeight(1)
            .fontSize(14.5)
            .labelStyle({ maxLines: 1, minFontSize: 12, maxFontSize: 17, overflow: TextOverflow.Ellipsis })
            .fontColor(this.isLight() ? '#333333' : '#E0E0E0')
            .backgroundColor(this.isLight() ? '#E8E9EC' : '#2C2C2E')
            .hoverEffect(HoverEffect.Highlight)
            .onClick(() => {
              this.onDecline();
            })

          Button(this.isEn() ? 'Agree & Continue' : '同意并继续', { type: ButtonType.Capsule })
            .constraintSize({ minHeight: 44 })
            .layoutWeight(1)
            .fontSize(14.5)
            .labelStyle({ maxLines: 1, minFontSize: 12, maxFontSize: 17, overflow: TextOverflow.Ellipsis })
            .fontWeight(FontWeight.Medium)
            .fontColor('#FFFFFF')
            .backgroundColor('#0A59F7')
            .hoverEffect(HoverEffect.Highlight)
            .onClick(() => {
              this.onAccept();
            })
        }
        .width('100%')
        .flexShrink(0)
        .padding({ left: 20, right: 20, top: 14, bottom: 18 })
      }
      .width('100%')
      .height(this.activeDoc.length > 0 ? '88%' : undefined)
      .constraintSize({ maxWidth: 440, maxHeight: '88%' })
      .backgroundColor(this.isLight() ? '#FFFFFF' : '#1C1C1E')
      .borderRadius(22)
      .clip(true)
      .shadow({
        radius: 28,
        color: '#2E000000',
        offsetX: 0,
        offsetY: 8
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.isLight() ? '#F2F3F5' : '#0B0B0D')
    .padding({
      left: 20,
      right: 20,
      top: Math.max(this.safeTopVp, 16) + 12,
      bottom: Math.max(this.safeBottomVp, 16) + 12
    })
  }
}
