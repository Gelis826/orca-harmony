/**
 * First-launch Privacy Policy & User Agreement consent gate required for
 * Huawei AppGallery Connect (AGC) / AppTest compliance.
 *
 * Rendered before ArkWeb or network observers initialize so zero network
 * activity or device-state reads occur prior to explicit user consent.
 * Includes an in-app full-text policy viewer (no external browser dependency)
 * and adaptive height layout so action buttons never clip on landscape or
 * floating/split-screen windows.
 */
@Component
export struct PrivacyConsentDialog {
  @Prop colorScheme: string = 'dark';
  @Prop safeTopVp: number = 0;
  @Prop safeBottomVp: number = 0;
  onAccept: () => void = () => {};
  onDecline: () => void = () => {};

  @State showFullPolicy: boolean = false;

  private isLight(): boolean {
    return this.colorScheme === 'light';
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

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor(this.isLight() ? '#F2F3F5' : '#0B0B0D')

      Column({ space: 0 }) {
        // Header (fixed, never clipped)
        Row() {
          if (this.showFullPolicy) {
            Text('返回摘要')
              .fontSize(13.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.accentColor())
              .padding({ right: 8, top: 4, bottom: 4 })
              .onClick(() => {
                this.showFullPolicy = false;
              })
          }

          Text(this.showFullPolicy ? '完整隐私政策与用户协议' : '隐私政策与用户协议')
            .fontSize(18)
            .maxFontScale(1.3)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.primaryText())
            .layoutWeight(1)
            .textAlign(this.showFullPolicy ? TextAlign.Start : TextAlign.Center)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .flexShrink(0)
        .padding({ left: 20, right: 20, top: 20, bottom: 14 })

        Divider()
          .color(this.isLight() ? '#E6E8EC' : '#2C2C2E')
          .strokeWidth(0.5)

        // Scrollable content area (flexShrink so footer buttons always stay visible)
        Scroll() {
          if (this.showFullPolicy) {
            Column({ space: 10 }) {
              Text('生效日期：2026-12-22')
                .fontSize(12)
                .fontColor(this.mutedText())

              Text('一、应用定位与非官方声明\nOrca 鸿蒙社区版（orca-harmony）是基于 MIT 开源项目 stablyai/orca 构建的独立社区 HarmonyOS NEXT 伴侣客户端，用于连接并管理您自己电脑上运行的 Orca 桌面端工作区、智能体对话与远程终端。本应用不隶属于 Lovecast Inc. / Stably AI。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.bodyText())

              Text('二、信息收集、加密与存储说明\n本应用采用端到端加密（E2EE）桌面端伴侣架构，不运营独立用户账号服务器，不接入任何第三方广告、统计分析或行为追踪 SDK：\n• 配对凭证与密钥：您扫描或粘贴的桌面端配对密钥仅加密保存在本机 HarmonyOS 系统资产存储（AssetStoreKit）与应用沙箱内，用于建立 Curve25519 / XSalsa20-Poly1305 / AES-256-GCM 端到端加密通道。\n• 会话、终端与文件数据：所有消息、终端输出、代码 Diff 与附件仅在您的手机与已配对电脑之间端到端加密传输，应用开发者无法访问、收集或留存任何业务内容。\n• 语音听写音频：仅在您主动点击语音输入时由系统麦克风采集 PCM 音频，并直接经加密通道发送至您的已配对电脑转写。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.bodyText())

              Text('三、最小化系统权限与系统安全控件清单\n本应用仅申请 4 项常规运行权限，零受限 ACL 权限：\n• INTERNET / GET_NETWORK_INFO：建立局域网或中继 WebSocket 连接，并感知网络切换自动重连。\n• VIBRATE：按钮点击与交互触感反馈。\n• MICROPHONE（可选）：仅在您主动触发语音输入时动态弹窗申请，拒绝不影响其他所有功能。\n• 系统扫码（ScanKit）：通过华为系统扫码界面扫描配对二维码，不申请后台相机权限。\n• 系统安全粘贴控件（PasteButton）：由您点击系统安全按钮临时单次授权读取剪贴板，不申请后台剪贴板权限。\n• 系统媒体与文件选择器（PhotoViewPicker / DocumentViewPicker / showAssetsCreationDialog）：仅在您主动选图、选文件或保存图片时由系统弹窗授权，不申请整库相册读写权限。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.bodyText())

              Text('四、数据控制与彻底删除\n您可以随时在应用内解绑已配对主机，或通过 HarmonyOS 系统设置清除应用数据/卸载本应用，所有本地配置、缓存与安全凭证将被彻底删除。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.bodyText())

              Text('五、开源仓库与联系方式\n源码与完整中英文隐私政策归档于：\nhttps://github.com/Gelis826/orca-harmony')
                .fontSize(12.5)
                .lineHeight(18.5)
                .fontColor(this.mutedText())
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')
            .padding({ left: 20, right: 20, top: 14, bottom: 14 })
          } else {
            Column({ space: 10 }) {
              Text('欢迎使用 Orca 鸿蒙社区版！为保障您的合法权益与数据安全，请在开始使用前阅读以下隐私摘要：')
                .fontSize(13.5)
                .lineHeight(20)
                .fontColor(this.bodyText())

              Text('1. 非官方社区客户端声明\n本应用为基于 MIT 开源项目 stablyai/orca 构建的独立社区鸿蒙伴侣客户端，用于连接并管理您自己电脑上运行的 Orca 桌面端。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.mutedText())

              Text('2. 端到端加密与零追踪\n配对密钥仅加密保存在本机系统安全存储（AssetStoreKit）；会话、终端与文件数据仅在您的手机与已配对电脑之间端到端加密传输，不接入任何广告或第三方统计 SDK。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.mutedText())

              Text('3. 最小化权限（零受限 ACL）\n• 网络与网络状态：连接局域网或中继服务器与桌面端同步。\n• 麦克风（可选）：仅在主动点击语音输入时动态申请。\n• 扫码 / 剪贴板 / 相册保存：均通过系统 ScanKit、PasteButton 安全控件与系统选择器完成，不申请后台相机、剪贴板或整库相册权限。')
                .fontSize(13)
                .lineHeight(19.5)
                .fontColor(this.mutedText())

              Text() {
                Span('继续使用即表示您已阅读并同意 ')
                  .fontColor(this.mutedText())
                Span('《隐私政策与用户协议全文》')
                  .fontColor(this.accentColor())
                  .fontWeight(FontWeight.Medium)
                  .decoration({ type: TextDecorationType.Underline, color: this.accentColor() })
                  .onClick(() => {
                    this.showFullPolicy = true;
                  })
              }
              .fontSize(13)
              .lineHeight(19.5)
              .width('100%')
              .margin({ top: 2 })
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')
            .padding({ left: 20, right: 20, top: 14, bottom: 14 })
          }
        }
        .width('100%')
        .flexShrink(1)
        .scrollBar(BarState.Auto)
        .edgeEffect(EdgeEffect.Spring)

        Divider()
          .color(this.isLight() ? '#E6E8EC' : '#2C2C2E')
          .strokeWidth(0.5)

        // Footer action buttons (fixed, never clipped)
        Row({ space: 12 }) {
          Button('不同意并退出', { type: ButtonType.Capsule })
            .constraintSize({ minHeight: 44 })
            .layoutWeight(1)
            .fontSize(14.5)
            .labelStyle({ maxLines: 1, minFontSize: 12, maxFontSize: 17, overflow: TextOverflow.Ellipsis })
            .fontColor(this.isLight() ? '#333333' : '#E0E0E0')
            .backgroundColor(this.isLight() ? '#E8E9EC' : '#2C2C2E')
            .onClick(() => {
              this.onDecline();
            })

          Button('同意并继续', { type: ButtonType.Capsule })
            .constraintSize({ minHeight: 44 })
            .layoutWeight(1)
            .fontSize(14.5)
            .labelStyle({ maxLines: 1, minFontSize: 12, maxFontSize: 17, overflow: TextOverflow.Ellipsis })
            .fontWeight(FontWeight.Medium)
            .fontColor('#FFFFFF')
            .backgroundColor('#0A59F7')
            .onClick(() => {
              this.onAccept();
            })
        }
        .width('100%')
        .flexShrink(0)
        .padding({ left: 20, right: 20, top: 14, bottom: 18 })
      }
      .width('100%')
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
    .padding({
      left: 20,
      right: 20,
      top: Math.max(this.safeTopVp, 16) + 12,
      bottom: Math.max(this.safeBottomVp, 16) + 12
    })
  }
}
