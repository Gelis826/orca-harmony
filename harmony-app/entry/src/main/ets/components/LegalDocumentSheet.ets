import {
  getLegalDocument,
  LegalDocumentData,
  LegalDocumentKind,
  LegalSection
} from '../model/LegalDocuments';

/**
 * In-app native `bindSheet` content viewer for Orcea's Privacy Policy, User Agreement, and
 * Open-Source Licenses. Supports light/dark appearance, zh/en system locales, native multi-detent
 * drag/dismiss physics, and safe-area avoidance.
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

  private getDoc(): LegalDocumentData {
    return getLegalDocument(this.docKind, this.localeTag);
  }

  private primaryText(): string {
    return this.isLight() ? '#111111' : '#F5F5F5';
  }

  private bodyText(): string {
    return this.isLight() ? '#333333' : '#CCCCCC';
  }

  private cardBg(): string {
    return this.isLight() ? '#F5F6F8' : '#262629';
  }

  private cardBorder(): string {
    return this.isLight() ? '#E6E8EC' : '#333338';
  }

  build() {
    Column({ space: 0 }) {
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
                .maxFontScale(1.3)
                .fontWeight(FontWeight.Bold)
                .fontColor(this.primaryText())
                .width('100%')
              Text(section.body)
                .fontSize(13)
                .maxFontScale(1.3)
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
      .nestedScroll({
        scrollForward: NestedScrollMode.PARENT_FIRST,
        scrollBackward: NestedScrollMode.SELF_FIRST
      })
    }
    .width('100%')
    .padding({ bottom: Math.max(this.safeBottomVp, 8) })
  }
}
