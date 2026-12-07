import type { TextBoxSpec } from '../compositor/compositor.js';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render composed EvenMark `TextBoxSpec[]` into positioned HTML elements matching
 * the Even Realities G2 576x288 monochrome display layout.
 */
export function renderBoxesToHtml(boxes: TextBoxSpec[]): string {
  return boxes
    .map((b) => {
      const border =
        b.previewRole === 'quote-bar'
          ? 'none'
          : b.borderWidth > 0
            ? `${b.borderWidth}px solid #2f7a3f`
            : 'none';
      const bg = b.previewRole === 'quote-bar' ? 'background:#3cd660;' : '';
      const pad = b.paddingLength > 0 ? `${b.paddingLength}px` : '0';
      const weight = b.previewRole === 'bold' ? 'font-weight:700;' : '';
      return `<div class="g-box b-${b.textColor}" style="left:${b.xPosition}px;top:${b.yPosition}px;width:${b.width}px;height:${b.height}px;border:${border};border-radius:${b.borderRadius}px;padding:${pad};z-index:${b.zOrderIndex};${bg}${weight}">${escapeHtml(b.content)}</div>`;
    })
    .join('');
}

/**
 * Render an EvenMark OS list screen (Headings, Tasks, Library) into HTML for a 576x288 preview.
 */
export function renderListToHtml(
  headerText: string,
  items: string[],
  selectedIndex = 0,
): string {
  const itemsHtml = items
    .map((item, idx) => {
      const sel = idx === selectedIndex ? 'selected' : '';
      return `<div class="g-list-item ${sel}" data-list-idx="${idx}">${escapeHtml(item)}</div>`;
    })
    .join('');
  return `<div class="g-header">${escapeHtml(headerText)}</div><div class="g-list">${itemsHtml}</div>`;
}
