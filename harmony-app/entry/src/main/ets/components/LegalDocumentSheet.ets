import {
  getLegalDocument,
  isEnglishLocale,
  LegalDocumentData,
  LegalDocumentKind,
  LegalSection
} from '../model/LegalDocuments';

/**
 * In-app native sheet viewer for Orcea's Privacy Policy, User Agreement, and Open-Source Licenses.
 * Supports light/dark appearance, zh/en system locales, and safe-area avoidance.
 */
@Component
export struct LegalDocumentSheet {
  @Prop docKind: LegalDocumentKind = 'privacy';
  @Prop colorScheme: string = 'dark';
  @Prop localeTag: string = 'zh-CN';
  @Prop safeTopVp: number = 0;
  @Prop safeBottomVp: number = 0;
  onClose: () => void = () => {};

  private isLight(): boolean {
    return this.colorScheme === 'light';
  }

  private isEn(): boolean {
    return isEnglishLocale(this.localeTag);
  }

  private getDoc(): LegalDocumentData {
    return getLegalDocument(this.docKind, this.localeTag);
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

  private cardBg(): string {
    return this.isLight() ? '#F5F6F8' : '#262629';
  }

  private cardBorder(): string {
    return this.isLight() ? '#E6E8EC' : '#333338';
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      // Full-screen dim scrim (covers status bar and gesture bar seamlessly)
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#66000000')
        .onClick(() => {
          this.onClose();
        })

      // Safe-top wrapper ensures the sheet never overlaps the status bar on short/split windows
      Column() {
        Column({ space: 0 }) {
          Row({ space: 12 }) {
            Column({ space: 2 }) {
              Text(this.getDoc().title)
                .fontSize(18)
                .maxFontScale(1.3)
                .fontWeight(FontWeight.Bold)
                .fontColor(this.primaryText())
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              Text(this.getDoc().updatedAt)
                .fontSize(12)
                .fontColor(this.mutedText())
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .layoutWeight(1)
            .alignItems(HorizontalAlign.Start)

            Button(this.isEn() ? 'Close' : '关闭', { type: ButtonType.Capsule })
              .constraintSize({ minHeight: 34, minWidth: 58 })
              .fontSize(13.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.isLight() ? '#0A59F7' : '#6AA3FF')
              .backgroundColor(this.isLight() ? '#EBF2FF' : '#1F304D')
              .padding({ left: 14, right: 14, top: 6, bottom: 6 })
              .onClick(() => {
                this.onClose();
              })
          }
          .width('100%')
          .flexShrink(0)
          .padding({ left: 20, right: 20, top: 18, bottom: 12 })

          Divider()
            .color(this.isLight() ? '#E6E8EC' : '#2C2C2E')
            .strokeWidth(0.5)
            .flexShrink(0)

          Scroll() {
            Column({ space: 10 }) {
              ForEach(this.getDoc().sections, (section: LegalSection, idx: number) => {
                Column({ space: 6 }) {
                  Text(section.heading)
                    .fontSize(14.5)
                    .fontWeight(FontWeight.Bold)
                    .fontColor(this.primaryText())
                    .width('100%')
                  Text(section.body)
                    .fontSize(13)
                    .lineHeight(20)
                    .fontColor(this.bodyText())
                    .width('100%')
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
                .padding(14)
                .borderRadius(14)
                .backgroundColor(this.cardBg())
                .border({ width: 0.5, color: this.cardBorder() })
              }, (section: LegalSection, idx: number) => `${this.docKind}_${this.localeTag}_${idx}_${section.heading}`)
            }
            .width('100%')
            .padding({
              left: 16,
              right: 16,
              top: 14,
              bottom: 32
            })
          }
          .width('100%')
          .layoutWeight(1)
          .scrollBar(BarState.Auto)
          .edgeEffect(EdgeEffect.Spring)
        }
        .width('100%')
        .height('86%')
        .constraintSize({ maxWidth: 560 })
        .padding({ bottom: Math.max(this.safeBottomVp, 8) })
        .backgroundColor(this.isLight() ? '#FFFFFF' : '#1C1C1E')
        .borderRadius({ topLeft: 22, topRight: 22 })
        .clip(true)
        .onClick(() => {
          // Consume taps inside the sheet so they never fall through to the scrim behind it
        })
        .shadow({
          radius: 28,
          color: '#33000000',
          offsetX: 0,
          offsetY: -6
        })
      }
      .width('100%')
      .height('100%')
      .justifyContent(FlexAlign.End)
      .alignItems(HorizontalAlign.Center)
      .padding({ top: Math.max(this.safeTopVp, 16) + 12 })
      .hitTestBehavior(HitTestMode.Transparent)
    }
    .width('100%')
    .height('100%')
  }
}
