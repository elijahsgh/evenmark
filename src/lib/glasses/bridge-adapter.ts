import {
  CreateStartUpPageContainer,
  type EvenAppBridge,
  type EvenHubEvent,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  OsEventTypeList,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk';
import type { TextBoxSpec } from '../compositor/compositor.js';
import { GLASSES_HEIGHT, GLASSES_WIDTH } from '../markdown/metrics.js';

export interface MenuItemSpec {
  itemID: number;
  itemName: string;
}

export interface ListPageSpec {
  headerText: string;
  listItems: string[];
  containerName: string;
  screenWidth?: number;
  screenHeight?: number;
}

export interface CachedBoxState {
  content: string;
  textColor: number;
}

export type ParsedGlassesEvent =
  | { type: 'menu_click'; itemID: number }
  | { type: 'list_double_click'; index: number }
  | { type: 'list_scroll'; index: number; direction: 'up' | 'down' }
  | { type: 'list_select'; index: number }
  | { type: 'scroll'; direction: 'up' | 'down' }
  | { type: 'click' }
  | { type: 'double_click' };

export interface EvenMarkBridgeLike {
  createStartUpPageContainer(container: CreateStartUpPageContainer): Promise<StartUpPageCreateResult>;
  rebuildPageContainer(container: RebuildPageContainer): Promise<boolean>;
  textContainerUpgrade(container: TextContainerUpgrade): Promise<boolean>;
}

export interface PagePusherOptions {
  /**
   * When true, the first push calls `createStartUpPageContainer`.
   * Set false (default) when mounting inside a host app that already initialized its startup page.
   */
  useStartupPage?: boolean;
}

/**
 * Convert a pure EvenMark `TextBoxSpec` into an EvenHub SDK `TextContainerProperty`.
 */
export function toTextContainerProperty(box: TextBoxSpec): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: box.xPosition,
    yPosition: box.yPosition,
    width: box.width,
    height: box.height,
    borderWidth: box.borderWidth,
    borderColor: box.borderColor,
    borderRadius: box.borderRadius,
    paddingLength: box.paddingLength,
    containerID: box.containerID,
    containerName: box.containerName,
    content: box.content,
    textColor: box.textColor,
    isEventCapture: box.isEventCapture,
    zOrderIndex: box.zOrderIndex,
  });
}

/**
 * Build an EvenHub page container payload from composed text boxes and optional menu items.
 */
export function buildTextPageInit(boxes: TextBoxSpec[], menuItems: MenuItemSpec[] = []) {
  return {
    containerTotalNum: boxes.length,
    textObject: boxes.map(toTextContainerProperty),
    ...(menuItems.length > 0
      ? {
          menuObject: new MenuContainerProperty({
            menuItems: menuItems.map((m) => new MenuItemProperty(m)),
          }),
        }
      : {}),
  };
}

/**
 * Build an EvenHub native OS list page payload with a bordered top header bar.
 */
export function buildListPageInit(spec: ListPageSpec) {
  const width = spec.screenWidth ?? GLASSES_WIDTH;
  const height = spec.screenHeight ?? GLASSES_HEIGHT;
  return {
    containerTotalNum: 2,
    textObject: [
      new TextContainerProperty({
        xPosition: 0,
        yPosition: 0,
        width,
        height: 38,
        borderWidth: 1,
        borderColor: 5,
        borderRadius: 4,
        paddingLength: 3,
        containerID: 10,
        containerName: 'list-header',
        content: spec.headerText,
        textColor: 4,
        isEventCapture: 0,
        zOrderIndex: 1,
      }),
    ],
    listObject: [
      new ListContainerProperty({
        xPosition: 0,
        yPosition: 44,
        width,
        height: Math.max(44, height - 44),
        borderWidth: 0,
        borderColor: 0,
        borderRadius: 0,
        paddingLength: 2,
        containerID: 11,
        containerName: spec.containerName,
        itemContainer: new ListItemContainerProperty({
          itemCount: spec.listItems.length,
          itemWidth: width - 12,
          isItemSelectBorderEn: 1,
          itemName: spec.listItems,
        }),
        isEventCapture: 1,
        zOrderIndex: 2,
      }),
    ],
  };
}

/**
 * Return only the boxes whose content or textColor changed since the last push.
 */
export function diffBoxUpgrades(
  boxes: TextBoxSpec[],
  previous: ReadonlyMap<number, CachedBoxState>,
): TextBoxSpec[] {
  const changed: TextBoxSpec[] = [];
  for (const b of boxes) {
    const prev = previous.get(b.containerID);
    if (!prev || prev.content !== b.content || prev.textColor !== b.textColor) {
      changed.push(b);
    }
  }
  return changed;
}

/**
 * Normalize raw EvenHub SDK events (including Protobuf3's omitted enum 0 = CLICK_EVENT quirk)
 * into clean, high-level semantic actions.
 */
export function parseGlassesEvent(event: EvenHubEvent): ParsedGlassesEvent | null {
  if (event.menuItemClickEvent?.itemID !== undefined) {
    return { type: 'menu_click', itemID: event.menuItemClickEvent.itemID };
  }

  if (event.listEvent) {
    const evType = event.listEvent.eventType;
    const index = event.listEvent.currentSelectItemIndex ?? 0;
    if (evType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      return { type: 'list_double_click', index };
    }
    if (evType === OsEventTypeList.SCROLL_TOP_EVENT) {
      return { type: 'list_scroll', index, direction: 'up' };
    }
    if (evType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      return { type: 'list_scroll', index, direction: 'down' };
    }
    if (evType === OsEventTypeList.CLICK_EVENT || evType === undefined) {
      return { type: 'list_select', index };
    }
  }

  // Protobuf3 omits enum value 0 (OsEventTypeList.CLICK_EVENT) on the wire,
  // so an omitted eventType on a touch sysEvent or textEvent represents CLICK_EVENT.
  let evType: OsEventTypeList | undefined =
    event.textEvent?.eventType ?? event.sysEvent?.eventType;
  if (evType === undefined) {
    if (event.textEvent) {
      evType = OsEventTypeList.CLICK_EVENT;
    } else if (
      event.sysEvent &&
      event.sysEvent.eventSource !== undefined &&
      !event.sysEvent.imuData &&
      event.sysEvent.systemExitReasonCode === undefined
    ) {
      evType = OsEventTypeList.CLICK_EVENT;
    }
  }

  if (evType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
    return { type: 'scroll', direction: 'down' };
  }
  if (evType === OsEventTypeList.SCROLL_TOP_EVENT) {
    return { type: 'scroll', direction: 'up' };
  }
  if (evType === OsEventTypeList.CLICK_EVENT) {
    return { type: 'click' };
  }
  if (evType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    return { type: 'double_click' };
  }
  return null;
}

/**
 * Helper for standalone apps to detect whether the EvenHub Flutter WebView bridge is present.
 */
export async function waitForFlutterBridge(timeoutMs = 600): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const check = () =>
    Boolean(
      (window as unknown as { flutter_inappwebview?: { callHandler?: unknown } })
        .flutter_inappwebview?.callHandler,
    );
  if (check()) return true;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 50));
    if (check()) return true;
  }
  return false;
}

/**
 * Serialized, diffing EvenHub display pusher.
 * Uses flicker-free `textContainerUpgrade` when container geometry & menu are unchanged,
 * and falls back to `createStartUpPageContainer` / `rebuildPageContainer` otherwise.
 */
export class EvenMarkPagePusher {
  private bridge: EvenMarkBridgeLike | null;
  private useStartupPage: boolean;
  private startupCreated = false;
  private lastModeKey: string | null = null;
  private lastMenuSig = '';
  private lastLayoutSig = '';
  private lastBoxContents = new Map<number, CachedBoxState>();
  private pushChain: Promise<void> = Promise.resolve();

  constructor(bridge: EvenMarkBridgeLike | EvenAppBridge | null = null, options: PagePusherOptions = {}) {
    this.bridge = bridge;
    this.useStartupPage = options.useStartupPage ?? false;
  }

  setBridge(bridge: EvenMarkBridgeLike | EvenAppBridge | null, options?: PagePusherOptions): void {
    this.bridge = bridge;
    if (options?.useStartupPage !== undefined) {
      this.useStartupPage = options.useStartupPage;
    }
    this.reset();
  }

  /**
   * Clear cached layout/content state so the next push performs a full rebuild.
   * Call this when returning to a Markdown view after another screen took over the glasses.
   */
  reset(): void {
    this.lastModeKey = null;
    this.lastMenuSig = '';
    this.lastLayoutSig = '';
    this.lastBoxContents.clear();
  }

  pushTextPage(
    boxes: TextBoxSpec[],
    layoutSignature: string,
    menuItems: MenuItemSpec[] = [],
    forceRebuild = false,
  ): Promise<void> {
    return this.enqueue(async () => {
      if (!this.bridge) return;
      const menuSig = JSON.stringify(menuItems);
      const needsStartup = this.useStartupPage && !this.startupCreated;
      const needsFullPage =
        needsStartup ||
        forceRebuild ||
        this.lastModeKey !== 'text' ||
        this.lastMenuSig !== menuSig ||
        this.lastLayoutSig !== layoutSignature;

      if (needsFullPage) {
        const pageInit = buildTextPageInit(boxes, menuItems);
        if (needsStartup) {
          const res = await this.bridge.createStartUpPageContainer(
            new CreateStartUpPageContainer(pageInit),
          );
          if (res === StartUpPageCreateResult.success) {
            this.startupCreated = true;
          } else {
            console.warn('[EvenMark] createStartUpPageContainer returned:', res);
          }
        } else {
          await this.bridge.rebuildPageContainer(new RebuildPageContainer(pageInit));
          this.startupCreated = true;
        }

        this.lastModeKey = 'text';
        this.lastMenuSig = menuSig;
        this.lastLayoutSig = layoutSignature;
        this.lastBoxContents.clear();
        for (const b of boxes) {
          this.lastBoxContents.set(b.containerID, {
            content: b.content,
            textColor: b.textColor,
          });
        }
        return;
      }

      const upgrades = diffBoxUpgrades(boxes, this.lastBoxContents);
      for (const b of upgrades) {
        await this.bridge.textContainerUpgrade(
          new TextContainerUpgrade({
            containerID: b.containerID,
            containerName: b.containerName,
            content: b.content,
            textColor: b.textColor,
          }),
        );
        this.lastBoxContents.set(b.containerID, {
          content: b.content,
          textColor: b.textColor,
        });
      }
    });
  }

  pushListPage(modeKey: string, spec: ListPageSpec): Promise<void> {
    return this.enqueue(async () => {
      if (!this.bridge) return;
      const pageInit = buildListPageInit(spec);
      const needsStartup = this.useStartupPage && !this.startupCreated;
      if (needsStartup) {
        const res = await this.bridge.createStartUpPageContainer(
          new CreateStartUpPageContainer(pageInit),
        );
        if (res === StartUpPageCreateResult.success) {
          this.startupCreated = true;
        } else {
          console.warn('[EvenMark] createStartUpPageContainer returned:', res);
        }
      } else {
        await this.bridge.rebuildPageContainer(new RebuildPageContainer(pageInit));
        this.startupCreated = true;
      }
      this.lastModeKey = modeKey;
      this.lastMenuSig = '';
      this.lastLayoutSig = modeKey;
      this.lastBoxContents.clear();
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.pushChain = this.pushChain.then(task).catch((err) => {
      console.error('[EvenMark] push failed:', err);
    });
    return this.pushChain;
  }
}
