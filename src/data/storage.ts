import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import type { BrightnessLevel, MarkdownDoc, RenderStyle, ScrollStep } from '../lib/index';
import { SAMPLE_DOCS } from './samples';

const DOCS_KEY = 'evenmark_docs_v2';
const PREFS_KEY = 'evenmark_prefs_v1';

export interface ReaderPrefs {
  activeDocId: string;
  style: RenderStyle;
  scrollStep: ScrollStep;
  brightness: BrightnessLevel;
}

export const DEFAULT_PREFS: ReaderPrefs = {
  activeDocId: SAMPLE_DOCS[0].id,
  style: 'unicode',
  scrollStep: 3,
  brightness: 4,
};

async function readKey(bridge: EvenAppBridge | null, key: string): Promise<string | null> {
  if (bridge) {
    try {
      const val = await bridge.getLocalStorage(key);
      if (val && val.trim().length > 0) return val;
    } catch {
      // Fall back to window.localStorage
    }
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeKey(bridge: EvenAppBridge | null, key: string, value: string): Promise<void> {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore browser quota/privacy failures
  }
  if (bridge) {
    try {
      await bridge.setLocalStorage(key, value);
    } catch {
      // Ignore bridge storage failures in simulator/browser
    }
  }
}

export async function loadDocuments(bridge: EvenAppBridge | null): Promise<MarkdownDoc[]> {
  const raw = await readKey(bridge, DOCS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter(
          (d): d is MarkdownDoc =>
            d && typeof d.id === 'string' && typeof d.title === 'string' && typeof d.content === 'string',
        );
      }
    } catch {
      // Fall back to samples
    }
  }
  return SAMPLE_DOCS.map((d) => ({ ...d }));
}

export async function saveDocuments(bridge: EvenAppBridge | null, docs: MarkdownDoc[]): Promise<void> {
  await writeKey(bridge, DOCS_KEY, JSON.stringify(docs));
}

export async function loadPrefs(bridge: EvenAppBridge | null): Promise<ReaderPrefs> {
  const raw = await readKey(bridge, PREFS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      return {
        activeDocId: typeof parsed.activeDocId === 'string' ? parsed.activeDocId : DEFAULT_PREFS.activeDocId,
        style: parsed.style === 'ascii' ? 'ascii' : 'unicode',
        scrollStep: parsed.scrollStep === 1 || parsed.scrollStep === 6 ? parsed.scrollStep : 3,
        brightness: parsed.brightness === 2 || parsed.brightness === 3 ? parsed.brightness : 4,
      };
    } catch {
      // Fall back to defaults
    }
  }
  return { ...DEFAULT_PREFS };
}

export async function savePrefs(bridge: EvenAppBridge | null, prefs: ReaderPrefs): Promise<void> {
  await writeKey(bridge, PREFS_KEY, JSON.stringify(prefs));
}
