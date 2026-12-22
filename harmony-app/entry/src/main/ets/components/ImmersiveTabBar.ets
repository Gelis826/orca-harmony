import {
  DividerMode,
  hdsMaterial,
  HdsTabs,
  HdsTabsController
} from '@kit.UIDesignKit';
import { BottomTabItemPayload } from '../bridge/BridgeTypes';

function resolveTabIcon(id: string, selected: boolean): Resource {
  if (id === 'feed') {
    return selected ? $r('app.media.tab_feed_active') : $r('app.media.tab_feed');
  }
  if (id === 'bots') {
    return selected ? $r('app.media.tab_bots_active') : $r('app.media.tab_bots');
  }
  if (id === 'agents') {
    return selected ? $r('app.media.tab_agents_active') : $r('app.media.tab_agents');
  }
  if (id === 'usage') {
    return selected ? $r('app.media.tab_usage_active') : $r('app.media.tab_usage');
  }
  if (id === 'activity') {
    return selected ? $r('app.media.tab_activity_active') : $r('app.media.tab_activity');
  }
  if (id === 'automations') {
    return selected ? $r('app.media.tab_automations_active') : $r('app.media.tab_automations');
  }
  if (id === 'tasks') {
    return selected ? $r('app.media.tab_tasks_active') : $r('app.media.tab_tasks');
  }
  if (id === 'artifacts') {
    return selected ? $r('app.media.tab_artifacts_active') : $r('app.media.tab_artifacts');
  }
  return selected ? $r('app.media.tab_more_active') : $r('app.media.tab_more');
}

function formatBadgeText(count: number): string {
  if (count > 99) {
    return '99+';
  }
  return `${count}`;
}

/**
 * Official HarmonyOS NEXT / HarmonyOS 6+ floating bottom tab bar powered by `@kit.UIDesignKit`
 * `HdsTabs` + `barFloatingStyle` + `hdsMaterial.MaterialType.IMMERSIVE`.
 *
 * Using the authentic system `HdsTabs` with `BottomTabBarStyle` unlocks the full hardware
 * RenderService "沉浸光感" experience — including:
 * - Native liquid-glass horizontal finger-drag magnifying lens & spring stretch across tabs
 * - Real-time backdrop refraction & luminous rim glow following the system Immersive setting
 * - Native tactile snap when releasing onto a destination tab
 */
@Component
export struct ImmersiveTabBar {
  @Prop @Watch('onTabsUpdated') tabs: BottomTabItemPayload[] = [];
  @Prop colorScheme: string = 'light';
  @Prop safeBottomVp: number = 0;
  onTabPress: (tabId: string) => void = () => {};

  private tabsController: HdsTabsController = new HdsTabsController();
  private lastWillChangeIndex: number = -1;
  private lastWillChangeAtMs: number = 0;
  @State currentIndex: number = 0;

  aboutToAppear(): void {
    this.syncIndexFromTabs();
  }

  onTabsUpdated(): void {
    this.syncIndexFromTabs();
  }

  private syncIndexFromTabs(): void {
    const activeIdx = this.tabs.findIndex((item: BottomTabItemPayload) => item.selected);
    if (activeIdx >= 0 && activeIdx !== this.currentIndex) {
      this.currentIndex = activeIdx;
      try {
        this.tabsController.changeIndex(activeIdx);
      } catch {
        // Controller not yet bound to HdsTabs during first mount
      }
    }
  }

  private isLight(): boolean {
    return this.colorScheme === 'light';
  }

  private activeTint(): string {
    return this.isLight() ? '#0A59F7' : '#5291FF';
  }

  private inactiveTint(): string {
    return this.isLight() ? '#99000000' : '#99FFFFFF';
  }

  private bottomOffsetVp(): number {
    return Math.max(this.safeBottomVp, 12);
  }

  private hasAnyBadge(): boolean {
    for (let i = 0; i < this.tabs.length; i++) {
      if (this.tabs[i].badge > 0) {
        return true;
      }
    }
    return false;
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      HdsTabs({
        barPosition: BarPosition.End,
        index: this.currentIndex,
        controller: this.tabsController
      }) {
        ForEach(
          this.tabs,
          (item: BottomTabItemPayload, index: number) => {
            TabContent() {
              Column()
                .width('100%')
                .height('100%')
                .backgroundColor(Color.Transparent)
                .hitTestBehavior(HitTestMode.None)
            }
            .backgroundColor(Color.Transparent)
            .tabBar(
              BottomTabBarStyle.of(
                resolveTabIcon(item.id, index === this.currentIndex),
                item.label
              )
                .iconStyle({
                  selectedColor: this.activeTint(),
                  unselectedColor: this.inactiveTint()
                })
                .labelStyle({
                  selectedColor: this.activeTint(),
                  unselectedColor: this.inactiveTint(),
                  maxLines: 1,
                  overflow: TextOverflow.Ellipsis
                })
            )
          },
          (item: BottomTabItemPayload, index: number) =>
            `${index}_${item.id}_${item.label}`
        )
      }
      .vertical(false)
      .scrollable(false)
      .barOverlap(true)
      .divider({ mode: DividerMode.NONE })
      .barFloatingStyle({
        barSideMargin: 20,
        barBottomMargin: this.bottomOffsetVp(),
        adaptToHandedness: false,
        lightColor: this.activeTint(),
        systemMaterialEffect: {
          materialType: hdsMaterial.MaterialType.IMMERSIVE,
          materialLevel: hdsMaterial.MaterialLevel.ADAPTIVE
        },
        gradientMask: {
          maskColor: this.isLight() ? '#F6F6F6' : '#0A0A0A',
          maskHeight: 88
        }
      })
      .onContentWillChange((_currentIndex: number, comingIndex: number): boolean => {
        if (comingIndex < 0 || comingIndex >= this.tabs.length) {
          return false;
        }
        const target = this.tabs[comingIndex];
        if (!target) {
          return false;
        }
        this.lastWillChangeIndex = comingIndex;
        this.lastWillChangeAtMs = Date.now();
        if (target.id === 'more') {
          this.onTabPress('more');
          return false;
        }
        this.currentIndex = comingIndex;
        this.onTabPress(target.id);
        return true;
      })
      .onTabBarClick((index: number) => {
        if (index < 0 || index >= this.tabs.length) {
          return;
        }
        const target = this.tabs[index];
        if (!target) {
          return;
        }
        if (
          index === this.lastWillChangeIndex &&
          Date.now() - this.lastWillChangeAtMs < 250
        ) {
          this.lastWillChangeIndex = -1;
          return;
        }
        if (index === this.currentIndex) {
          this.onTabPress(target.id);
        }
      })
      .width('100%')
      .height(72 + this.bottomOffsetVp())
      .backgroundColor(Color.Transparent)
      .clip(false)

      // Lightweight non-interactive badge overlay aligned with the floating HdsTabs slots
      if (this.hasAnyBadge()) {
        Row() {
          ForEach(
            this.tabs,
            (item: BottomTabItemPayload) => {
              Stack({ alignContent: Alignment.Top }) {
                if (item.badge > 0) {
                  Text(formatBadgeText(item.badge))
                    .fontSize(9.5)
                    .maxFontScale(1.2)
                    .fontWeight(FontWeight.Bold)
                    .fontColor('#FFFFFF')
                    .backgroundColor('#E12D33')
                    .borderRadius(9)
                    .padding({ left: 4.5, right: 4.5, top: 1, bottom: 1 })
                    .constraintSize({ minWidth: 16, minHeight: 16 })
                    .textAlign(TextAlign.Center)
                    .offset({ x: 14, y: 4 })
                    .hitTestBehavior(HitTestMode.None)
                }
              }
              .layoutWeight(1)
              .height(56)
              .hitTestBehavior(HitTestMode.None)
            },
            (item: BottomTabItemPayload) => `badge_${item.id}_${item.badge}`
          )
        }
        .width('100%')
        .height(56)
        .padding({ left: 24, right: 24 })
        .margin({ bottom: this.bottomOffsetVp() })
        .hitTestBehavior(HitTestMode.None)
      }
    }
    .width('100%')
    .clip(false)
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
