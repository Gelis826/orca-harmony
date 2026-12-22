/**
 * First-launch Privacy Policy & User Agreement consent gate required for
 * Huawei AppGallery Connect (AGC) / AppTest compliance.
 *
 * Rendered before ArkWeb or network observers initialize so zero network
 * activity or device-state reads occur prior to explicit user consent.
 */
@Component
export struct PrivacyConsentDialog {
  @Prop colorScheme: string = 'dark';
  onAccept: () => void = () => {};
  onDecline: () => void = () => {};

  private isLight(): boolean {
    return this.colorScheme === 'light';
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor(this.isLight() ? '#F2F3F5' : '#0B0B0D')

      Column({ space: 14 }) {
        Text('隐私政策与用户协议')
          .fontSize(19)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.isLight() ? '#111111' : '#F5F5F5')
          .width('100%')
          .textAlign(TextAlign.Center)

        Scroll() {
          Column({ space: 10 }) {
            Text('欢迎使用 Orca 鸿蒙社区版！为保障您的合法权益与数据安全，请在开始使用前阅读以下隐私摘要：')
              .fontSize(13.5)
              .lineHeight(20)
              .fontColor(this.isLight() ? '#333333' : '#CCCCCC')

            Text('1. 非官方社区客户端声明\n本应用为基于 MIT 开源项目 stablyai/orca 构建的独立社区鸿蒙伴侣客户端，用于连接并管理您自己电脑上运行的 Orca 桌面端。')
              .fontSize(13)
              .lineHeight(19.5)
              .fontColor(this.isLight() ? '#444444' : '#B8B8B8')

            Text('2. 端到端加密与数据归属\n您的配对密钥仅加密保存在本机系统安全存储（AssetStoreKit）中；所有会话、终端与工作区数据仅在您的手机与已配对电脑间端到端加密传输，本应用不接入任何第三方广告、统计或商业追踪 SDK。')
              .fontSize(13)
              .lineHeight(19.5)
              .fontColor(this.isLight() ? '#444444' : '#B8B8B8')

            Text('3. 最小化权限说明\n• 网络与网络状态：用于连接局域网或中继服务器以与桌面端通信。\n• 麦克风（可选）：仅在您主动点击语音输入时申请，用于录制语音并发送至您的已配对电脑转写。\n• 扫码与剪贴板：分别调用系统 ScanKit 与系统安全控件 PasteButton，不申请后台相机或后台剪贴板权限。\n• 相册保存：调用系统授权弹窗保存图片，不申请读取整库相册权限。')
              .fontSize(13)
              .lineHeight(19.5)
              .fontColor(this.isLight() ? '#444444' : '#B8B8B8')

            Text('完整《隐私政策》可在项目开源仓库查阅：\nhttps://github.com/Gelis826/orca-harmony/blob/main/docs/PRIVACY_POLICY.md')
              .fontSize(12.5)
              .lineHeight(18)
              .fontColor(this.isLight() ? '#0A59F7' : '#6AA3FF')
          }
          .alignItems(HorizontalAlign.Start)
          .width('100%')
        }
        .constraintSize({ maxHeight: 320 })
        .scrollBar(BarState.Auto)

        Row({ space: 12 }) {
          Button('不同意并退出', { type: ButtonType.Capsule })
            .height(44)
            .layoutWeight(1)
            .fontSize(14.5)
            .fontColor(this.isLight() ? '#333333' : '#E0E0E0')
            .backgroundColor(this.isLight() ? '#E8E9EC' : '#2C2C2E')
            .onClick(() => {
              this.onDecline();
            })

          Button('同意并继续', { type: ButtonType.Capsule })
            .height(44)
            .layoutWeight(1)
            .fontSize(14.5)
            .fontWeight(FontWeight.Medium)
            .fontColor('#FFFFFF')
            .backgroundColor('#0A59F7')
            .onClick(() => {
              this.onAccept();
            })
        }
        .width('100%')
        .margin({ top: 6 })
      }
      .width('88%')
      .constraintSize({ maxWidth: 420 })
      .padding({ left: 22, right: 22, top: 24, bottom: 22 })
      .backgroundColor(this.isLight() ? '#FFFFFF' : '#1C1C1E')
      .borderRadius(22)
      .shadow({
        radius: 28,
        color: '#2E000000',
        offsetX: 0,
        offsetY: 8
      })
    }
    .width('100%')
    .height('100%')
  }
}
