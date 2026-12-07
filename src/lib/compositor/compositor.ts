import {
  DEFAULT_VIEWPORT_LAYOUT,
  MAX_CONTAINER_BYTES,
  joinLinesWithinByteBudget,
  resolveViewportLayout,
  utf8Bytes,
} from '../markdown/metrics.js';
import type {
  BrightnessLevel,
  RenderedDocument,
  RenderedLine,
  RenderStyle,
  ViewportLayout,
  ViewportOptions,
} from '../markdown/types.js';

export interface TextBoxSpec {
  containerID: number;
  containerName: string;
  xPosition: number;
  yPosition: number;
  width: number;
  height: number;
  borderWidth: number;
  borderColor: number;
  borderRadius: number;
  paddingLength: number;
  content: string;
  textColor: number;
  isEventCapture: number;
  zOrderIndex: number;
  /** Optional hint for WebView HUD preview fidelity */
  previewRole?:
    | 'header'
    | 'body'
    | 'footer'
    | 'table'
    | 'bold'
    | 'strike'
    | 'underline'
    | 'quote-bar'
    | 'code-frame';
}

export interface ComposedReaderPage {
  boxes: TextBoxSpec[];
  payloadBytes: number;
  layoutSignature: string;
}

export interface ComposeViewportOptions {
  scrollLine?: number;
  headerText?: string;
  footerText?: string;
  style?: RenderStyle;
  brightness?: BrightnessLevel;
  layout?: ViewportLayout | ViewportOptions;
}

/**
 * Compose up to `layout.maxContainers` (default 8) native LVGL TextContainerProperty boxes
 * for the active viewport slice:
 * - Optional Header (bordered pill) + Optional Footer (dim progress bar)
 * - Native multi-column bordered boxes whenever a GFM table is visible
 * - Transparent zOrder overlays for true 2px faux-bold headings/spans,
 *   centerline strikethrough bars, and subtle underlines for italics
 */
export function composeReaderPage(
  visibleLines: RenderedLine[],
  headerText: string,
  footerText: string,
  style: RenderStyle,
  brightness: BrightnessLevel,
  layoutOrOptions: ViewportLayout | ViewportOptions = DEFAULT_VIEWPORT_LAYOUT,
): ComposedReaderPage {
  const layout = resolveViewportLayout(layoutOrOptions);
  const {
    screenWidth,
    bodyX,
    bodyY,
    bodyWidth,
    bodyHeight,
    bodyBottomY,
    lineHeightPx,
    maxContainers,
  } = layout;

  const boxes: TextBoxSpec[] = [];
  let nextId = 1;
  let nextZ = 1;

  // 1. Optional Header bar
  if (layout.header) {
    boxes.push({
      containerID: nextId++,
      containerName: 'header',
      xPosition: layout.header.x,
      yPosition: layout.header.y,
      width: layout.header.width,
      height: layout.header.height,
      borderWidth: layout.header.borderWidth,
      borderColor: layout.header.borderColor,
      borderRadius: layout.header.borderRadius,
      paddingLength: layout.header.paddingLength,
      content: headerText,
      textColor: layout.header.textColor,
      isEventCapture: 0,
      zOrderIndex: nextZ++,
      previewRole: 'header',
    });
  }

  // 2. Optional Footer bar
  if (layout.footer) {
    boxes.push({
      containerID: nextId++,
      containerName: 'footer',
      xPosition: layout.footer.x,
      yPosition: layout.footer.y,
      width: layout.footer.width,
      height: layout.footer.height,
      borderWidth: 0,
      borderColor: 0,
      borderRadius: 0,
      paddingLength: layout.footer.paddingLength,
      content: footerText,
      textColor: layout.footer.textColor,
      isEventCapture: 0,
      zOrderIndex: nextZ++,
      previewRole: 'footer',
    });
  }

  // Check if the viewport contains a structured multi-column table
  const firstTableIdx = visibleLines.findIndex((l) => l.table !== undefined);

  if (firstTableIdx !== -1) {
    const tableId = visibleLines[firstTableIdx].table!.tableId;
    let lastTableIdx = firstTableIdx;
    while (
      lastTableIdx + 1 < visibleLines.length &&
      visibleLines[lastTableIdx + 1].table?.tableId === tableId
    ) {
      lastTableIdx++;
    }

    const tableRows = visibleLines.slice(firstTableIdx, lastTableIdx + 1);
    const colWidths = tableRows[0].table!.colWidths;
    const colCount = colWidths.length;
    let eventCaptureAssigned = false;

    // Optional lines above table
    if (firstTableIdx > 0 && boxes.length < maxContainers) {
      const aboveLines = visibleLines.slice(0, firstTableIdx).map((l) => l.text);
      const aboveH = firstTableIdx * lineHeightPx + 4;
      boxes.push({
        containerID: nextId++,
        containerName: 'body-top',
        xPosition: bodyX,
        yPosition: bodyY,
        width: bodyWidth,
        height: aboveH,
        borderWidth: 0,
        borderColor: 0,
        borderRadius: 0,
        paddingLength: 0,
        content: joinLinesWithinByteBudget(aboveLines, MAX_CONTAINER_BYTES),
        textColor: brightness,
        isEventCapture: 1,
        zOrderIndex: nextZ++,
        previewRole: 'body',
      });
      eventCaptureAssigned = true;
    }

    // Native side-by-side bordered table columns
    const tableY = bodyY + firstTableIdx * lineHeightPx;
    const tableH = Math.min(bodyBottomY - tableY, tableRows.length * lineHeightPx + 12);
    const gapPx = 4;
    let curX = bodyX;

    for (let c = 0; c < colCount; c++) {
      if (boxes.length >= maxContainers) break;
      const colLines = tableRows.map((r) => r.table!.cells[c] ?? '');
      const colW = colWidths[c];
      const capture = !eventCaptureAssigned && c === 0 ? 1 : 0;
      if (capture === 1) eventCaptureAssigned = true;

      boxes.push({
        containerID: nextId++,
        containerName: `tbl-col-${c}`,
        xPosition: curX,
        yPosition: tableY,
        width: colW,
        height: Math.max(36, tableH),
        borderWidth: 1,
        borderColor: 5,
        borderRadius: 3,
        paddingLength: 4,
        content: joinLinesWithinByteBudget(colLines, MAX_CONTAINER_BYTES),
        textColor: brightness,
        isEventCapture: capture,
        zOrderIndex: nextZ++,
        previewRole: 'table',
      });
      curX += colW + gapPx;
    }

    // Optional lines below table (if space and container slots remain)
    const belowStart = lastTableIdx + 1;
    const belowY = tableY + tableH + 4;
    if (
      belowStart < visibleLines.length &&
      boxes.length < maxContainers &&
      bodyBottomY - belowY >= 26
    ) {
      const maxBelowLines = Math.max(1, Math.floor((bodyBottomY - belowY) / lineHeightPx));
      const belowLines = visibleLines
        .slice(belowStart, belowStart + maxBelowLines)
        .map((l) => l.text);
      boxes.push({
        containerID: nextId++,
        containerName: 'body-bot',
        xPosition: bodyX,
        yPosition: belowY,
        width: bodyWidth,
        height: Math.max(28, bodyBottomY - belowY),
        borderWidth: 0,
        borderColor: 0,
        borderRadius: 0,
        paddingLength: 0,
        content: joinLinesWithinByteBudget(belowLines, MAX_CONTAINER_BYTES),
        textColor: brightness,
        isEventCapture: 0,
        zOrderIndex: nextZ++,
        previewRole: 'body',
      });
    }
  } else {
    // Standard prose / headings / lists / code / callouts viewport
    const hasBoldHeading = style === 'unicode' && visibleLines.some((l) => l.boldLine);
    const hasInlineBold =
      style === 'unicode' &&
      visibleLines.some((l) =>
        l.spans?.some((s) => s.kind === 'bold' || s.kind === 'bold_italic'),
      );

    // Slightly soften base prose when bold elements exist so 2px bold pops in both thickness & brightness
    const baseTextColor =
      (hasBoldHeading || hasInlineBold) && brightness === 4 ? 3 : brightness;
    const boldTextColor = Math.min(4, Math.max(brightness, baseTextColor + 1));

    const bodyLines = visibleLines.map((l) => l.text);
    const baseBodyIdx = boxes.length;
    const bodyId = nextId++;
    const bodyZ = nextZ++;

    boxes.push({
      containerID: bodyId,
      containerName: 'body',
      xPosition: bodyX,
      yPosition: bodyY,
      width: bodyWidth,
      height: bodyHeight,
      borderWidth: 0,
      borderColor: 0,
      borderRadius: 0,
      paddingLength: 0,
      content: '',
      textColor: baseTextColor,
      isEventCapture: 1,
      zOrderIndex: bodyZ,
      previewRole: 'body',
    });

    if (style === 'unicode') {
      // 1. Native continuous vertical accent bars for visible blockquotes & callouts
      let qi = 0;
      while (qi < visibleLines.length && boxes.length < maxContainers) {
        const qId = visibleLines[qi].quoteBlockId;
        if (qId !== undefined) {
          let qEnd = qi;
          while (qEnd + 1 < visibleLines.length && visibleLines[qEnd + 1].quoteBlockId === qId) {
            qEnd++;
          }
          const rowCount = qEnd - qi + 1;
          boxes.push({
            containerID: nextId++,
            containerName: `qbar-${qId}`,
            xPosition: bodyX,
            yPosition: bodyY + qi * lineHeightPx + 2,
            width: 4,
            height: Math.max(22, rowCount * lineHeightPx - 4),
            borderWidth: 2,
            borderColor: 12,
            borderRadius: 1,
            paddingLength: 0,
            content: '',
            textColor: 4,
            isEventCapture: 0,
            zOrderIndex: nextZ++,
            previewRole: 'quote-bar',
          });
          qi = qEnd + 1;
        } else {
          qi++;
        }
      }

      // 2. Native continuous rounded frames for visible fenced code blocks
      const minFrameY = layout.header ? layout.header.y + layout.header.height + 2 : Math.max(0, bodyY - 2);
      let ci = 0;
      while (ci < visibleLines.length && boxes.length < maxContainers) {
        const cId = visibleLines[ci].codeBlockId;
        if (cId !== undefined) {
          let cEnd = ci;
          while (cEnd + 1 < visibleLines.length && visibleLines[cEnd + 1].codeBlockId === cId) {
            cEnd++;
          }
          const rowCount = cEnd - ci + 1;
          const frameY = Math.max(minFrameY, bodyY + ci * lineHeightPx - 2);
          const frameH = Math.min(bodyBottomY - frameY, rowCount * lineHeightPx + 4);
          boxes.push({
            containerID: nextId++,
            containerName: `cframe-${cId}`,
            xPosition: bodyX,
            yPosition: frameY,
            width: bodyWidth,
            height: Math.max(28, frameH),
            borderWidth: 1,
            borderColor: 6,
            borderRadius: 5,
            paddingLength: 0,
            content: '',
            textColor: 4,
            isEventCapture: 0,
            zOrderIndex: nextZ++,
            previewRole: 'code-frame',
          });
          ci = cEnd + 1;
        } else {
          ci++;
        }
      }

      // 3. Shared 2px faux-bold overlay for all visible H1/H2/H3/callout lines
      if (hasBoldHeading && boxes.length < maxContainers) {
        const boldLines = visibleLines.map((l) => (l.boldLine ? l.text : ''));
        boxes.push({
          containerID: nextId++,
          containerName: 'bold-hdr',
          xPosition: bodyX + 1,
          yPosition: bodyY,
          width: bodyWidth - 1,
          height: bodyHeight,
          borderWidth: 0,
          borderColor: 0,
          borderRadius: 0,
          paddingLength: 0,
          content: joinLinesWithinByteBudget(boldLines, MAX_CONTAINER_BYTES),
          textColor: boldTextColor,
          isEventCapture: 0,
          zOrderIndex: nextZ++,
          previewRole: 'bold',
        });
      }

      // Plan inline overlays within remaining container budget
      type PlannedOverlay =
        | {
            priority: number;
            rowIdx: number;
            kind: 'bold_pair';
            text: string;
            x: number;
            y: number;
            w: number;
            spanWidthPx: number;
          }
        | {
            priority: number;
            rowIdx: number;
            kind: 'strike' | 'italic';
            x: number;
            y: number;
            w: number;
            barCount: number;
          };

      const planned: PlannedOverlay[] = [];
      const bodyRightX = Math.min(screenWidth, bodyX + bodyWidth);

      visibleLines.forEach((line, rowIdx) => {
        if (!line.spans) return;
        const lineY = bodyY + rowIdx * lineHeightPx;

        for (const span of line.spans) {
          const x = Math.max(bodyX, Math.round(bodyX + span.xPx));
          const maxW = Math.max(20, bodyRightX - x);
          const barCount = Math.max(1, Math.round(span.widthPx / 20));
          const boxW = Math.min(maxW, barCount * 20 + 6);

          if (span.kind === 'strike') {
            planned.push({
              priority: 1,
              rowIdx,
              kind: 'strike',
              x,
              y: lineY,
              w: boxW,
              barCount,
            });
          } else if (span.kind === 'bold' || span.kind === 'bold_italic') {
            planned.push({
              priority: 2,
              rowIdx,
              kind: 'bold_pair',
              text: span.text,
              x,
              y: lineY,
              w: Math.min(bodyRightX - x - 1, Math.max(24, Math.round(span.widthPx) + 18)),
              spanWidthPx: span.widthPx,
            });
          } else if (span.kind === 'italic') {
            planned.push({
              priority: 3,
              rowIdx,
              kind: 'italic',
              x,
              y: lineY + 11,
              w: boxW,
              barCount,
            });
          }
        }
      });

      planned.sort((a, b) => a.priority - b.priority);

      for (const item of planned) {
        const remaining = maxContainers - boxes.length;
        if (remaining <= 0) break;

        if (item.kind === 'strike') {
          boxes.push({
            containerID: nextId++,
            containerName: `ov-${nextId}`,
            xPosition: item.x,
            yPosition: item.y,
            width: item.w,
            height: 30,
            borderWidth: 0,
            borderColor: 0,
            borderRadius: 0,
            paddingLength: 0,
            content: '─'.repeat(item.barCount),
            textColor: baseTextColor,
            isEventCapture: 0,
            zOrderIndex: nextZ++,
            previewRole: 'strike',
          });
        } else if (item.kind === 'bold_pair') {
          const curLine = bodyLines[item.rowIdx];
          const pos = curLine.indexOf(item.text);
          if (pos !== -1 && remaining >= 2) {
            const spaceCount = Math.max(1, Math.ceil((item.spanWidthPx + 4) / 5.12));
            bodyLines[item.rowIdx] =
              curLine.slice(0, pos) + ' '.repeat(spaceCount) + curLine.slice(pos + item.text.length);

            boxes.push({
              containerID: nextId++,
              containerName: `ov-${nextId}`,
              xPosition: item.x,
              yPosition: item.y,
              width: item.w,
              height: 30,
              borderWidth: 0,
              borderColor: 0,
              borderRadius: 0,
              paddingLength: 0,
              content: item.text,
              textColor: boldTextColor,
              isEventCapture: 0,
              zOrderIndex: nextZ++,
              previewRole: 'bold',
            });
            boxes.push({
              containerID: nextId++,
              containerName: `ov-${nextId}`,
              xPosition: item.x + 1,
              yPosition: item.y,
              width: item.w,
              height: 30,
              borderWidth: 0,
              borderColor: 0,
              borderRadius: 0,
              paddingLength: 0,
              content: item.text,
              textColor: boldTextColor,
              isEventCapture: 0,
              zOrderIndex: nextZ++,
              previewRole: 'bold',
            });
          } else if (pos !== -1 && remaining === 1) {
            const spaceCount = Math.max(1, Math.ceil((item.spanWidthPx + 4) / 5.12));
            bodyLines[item.rowIdx] =
              curLine.slice(0, pos) + ' '.repeat(spaceCount) + curLine.slice(pos + item.text.length);
            boxes.push({
              containerID: nextId++,
              containerName: `ov-${nextId}`,
              xPosition: item.x,
              yPosition: item.y,
              width: item.w,
              height: 30,
              borderWidth: 0,
              borderColor: 0,
              borderRadius: 0,
              paddingLength: 0,
              content: item.text,
              textColor: boldTextColor,
              isEventCapture: 0,
              zOrderIndex: nextZ++,
              previewRole: 'bold',
            });
          }
        } else if (item.kind === 'italic') {
          boxes.push({
            containerID: nextId++,
            containerName: `ov-${nextId}`,
            xPosition: item.x,
            yPosition: item.y,
            width: item.w,
            height: 30,
            borderWidth: 0,
            borderColor: 0,
            borderRadius: 0,
            paddingLength: 0,
            content: '─'.repeat(item.barCount),
            textColor: 2,
            isEventCapture: 0,
            zOrderIndex: nextZ++,
            previewRole: 'underline',
          });
        }
      }
    }

    boxes[baseBodyIdx].content = joinLinesWithinByteBudget(bodyLines, MAX_CONTAINER_BYTES);
  }

  const payloadBytes = boxes.reduce((sum, b) => sum + utf8Bytes(b.content), 0);
  const layoutSignature = boxes
    .map(
      (b) =>
        `${b.containerID}:${b.xPosition},${b.yPosition},${b.width},${b.height},${b.borderWidth},${b.isEventCapture},${b.zOrderIndex}`,
    )
    .join('|');

  return { boxes, payloadBytes, layoutSignature };
}

/**
 * Convenience helper to slice a rendered document at `scrollLine` and compose the viewport.
 */
export function composeMarkdownViewport(
  doc: RenderedDocument,
  options: ComposeViewportOptions = {},
): ComposedReaderPage {
  const layout = resolveViewportLayout(options.layout);
  const maxScroll = Math.max(0, doc.lines.length - layout.visibleLines);
  const scrollLine = Math.max(0, Math.min(maxScroll, options.scrollLine ?? 0));
  const visibleLines = doc.lines.slice(scrollLine, scrollLine + layout.visibleLines);
  return composeReaderPage(
    visibleLines,
    options.headerText ?? '',
    options.footerText ?? '',
    options.style ?? 'unicode',
    options.brightness ?? 4,
    layout,
  );
}
