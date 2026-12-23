/**
 * HarmonyOS NEXT Security Component sheet (`PasteButton`) for zero-permission clipboard reads.
 *
 * Instead of requesting the restricted ACL permission `ohos.permission.READ_PASTEBOARD`
 * (which blocks AppTest / personal signing), tapping the official system `PasteButton`
 * grants a compliant, one-time temporary clipboard read token from HarmonyOS.
 */
@Component
export struct PastePromptSheet {
  @Prop kind: string = 'text';
  @Prop colorScheme: string = 'dark';
  @Prop safeBottomVp: number = 0;
  onAuthorized: () => void = () => {};
  onCancel: () => void = () => {};

  private isLight(): boolean {
    return this.colorScheme === 'light';
  }

  private titleText(): string {
    return this.kind === 'image' ? '粘贴剪贴板图片' : '粘贴剪贴板内容';
  }

  private subtitleText(): string {
    return '点击下方系统安全粘贴按钮以临时授权本次读取，无需申请后台剪贴板权限。';
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#66000000')
        .onClick(() => {
          this.onCancel();
        })

      Column({ space: 14 }) {
        Text(this.titleText())
          .fontSize(17)
          .maxFontScale(1.3)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.isLight() ? '#111111' : '#F2F2F2')
          .width('100%')
          .textAlign(TextAlign.Center)

        Text(this.subtitleText())
          .fontSize(13)
          .maxFontScale(1.3)
          .fontColor(this.isLight() ? '#666666' : '#A0A0A0')
          .width('100%')
          .textAlign(TextAlign.Center)
          .lineHeight(19)

        Row({ space: 12 }) {
          Button('取消', { type: ButtonType.Capsule })
            .constraintSize({ minHeight: 42 })
            .layoutWeight(1)
            .fontSize(15)
            .labelStyle({ maxLines: 1, minFontSize: 12, maxFontSize: 18, overflow: TextOverflow.Ellipsis })
            .fontColor(this.isLight() ? '#333333' : '#E0E0E0')
            .backgroundColor(this.isLight() ? '#EBEBEB' : '#2C2C2E')
            .onClick(() => {
              this.onCancel();
            })

          PasteButton({
            icon: PasteIconStyle.LINES,
            text: PasteDescription.PASTE,
            buttonType: ButtonType.Capsule
          })
            .constraintSize({ minHeight: 42 })
            .padding({ left: 24, right: 24, top: 8, bottom: 8 })
            .fontSize(15)
            .iconSize(16)
            .fontColor('#FFFFFF')
            .iconColor('#FFFFFF')
            .backgroundColor('#0A59F7')
            .onClick((_event: ClickEvent, result: PasteButtonOnClickResult) => {
              if (result === PasteButtonOnClickResult.SUCCESS) {
                this.onAuthorized();
              } else {
                this.onCancel();
              }
            })
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)
        .margin({ top: 4 })
      }
      .width('100%')
      .constraintSize({ maxWidth: 480 })
      .padding({
        left: 20,
        right: 20,
        top: 22,
        bottom: Math.max(this.safeBottomVp, 16) + 12
      })
      .backgroundColor(this.isLight() ? '#FFFFFF' : '#1C1C1E')
      .borderRadius({ topLeft: 20, topRight: 20 })
      .shadow({
        radius: 24,
        color: '#33000000',
        offsetX: 0,
        offsetY: -4
      })
    }
    .width('100%')
    .height('100%')
  }
}
