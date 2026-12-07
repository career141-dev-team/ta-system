/**
 * The one painter. The preview and the exported PNG are the same canvas call,
 * so what a TA moves is exactly what lands in WhatsApp — a DOM preview that
 * only approximates the export is how "it looked fine in the editor" happens.
 *
 * It also reports where each block actually landed, which is what the editor
 * overlays its handles on.
 */

import {
  BLOCK_ORDER,
  LEVEL_BY_KEY,
  PILL_LABEL,
  sliceStyledRuns,
  splitTitle,
  type BlockKey,
  type RunStyle,
  type SnippetFields,
  type SnippetLayout,
  type TextBlock,
} from "./snippet";

export interface Run extends RunStyle {
  text: string;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CARD = 1080;

/** What each block says. Labels like "Package  :  " are design, not content,
 *  so they live here rather than in the fields a TA edits. */
export function blockParagraphs(fields: SnippetFields, key: BlockKey): Run[][] {
  const lead = fields.titleLead !== undefined ? fields.titleLead : splitTitle(fields.jobTitle).lead;
  const main = fields.titleMain !== undefined ? fields.titleMain : splitTitle(fields.jobTitle).main;
  const styles = fields.fieldStyles;
  const pill = (k: BlockKey, fieldKey: keyof SnippetFields, value: string): Run[][] => [
    [{ text: PILL_LABEL[k] ?? "" }, ...sliceStyledRuns(value, styles?.[fieldKey], 0, { weight: 700 })],
  ];

  switch (key) {
    case "levelPill":
      return [[{ text: LEVEL_BY_KEY[fields.level]?.pill ?? "" }]];
    case "industry":
      return [sliceStyledRuns(fields.industry, styles?.industry)];
    case "titleLead":
      return [sliceStyledRuns(lead, styles?.titleLead)];
    case "titleMain":
      return [sliceStyledRuns(main, styles?.titleMain)];
    case "location":
      return pill("location", "location", fields.location);
    case "company":
      return pill("company", "company", fields.company);
    case "packageLine":
      return pill("packageLine", "package", fields.package);
    case "gender":
      return pill("gender", "gender", fields.gender);
    case "bullets": {
      let offset = 0;
      const out: Run[][] = [];
      for (const raw of fields.bullets) {
        const trimmed = raw.trim();
        if (trimmed) {
          const leading = raw.length - raw.trimStart().length;
          out.push(sliceStyledRuns(trimmed, styles?.bullets, offset + leading));
        }
        offset += raw.length + 1;
      }
      return out;
    }
    case "footer":
      return [
        [
          { text: "TA :    ", weight: 700 },
          { text: "E : " },
          ...sliceStyledRuns(fields.email, styles?.email),
          ...(fields.mobile
            ? [{ text: "   |    M : " }, ...sliceStyledRuns(fields.mobile, styles?.mobile)]
            : []),
        ],
      ];
  }
}

function setFont(
  ctx: CanvasRenderingContext2D,
  b: TextBlock,
  font: string,
  weight: number,
  size: number = b.size,
) {
  ctx.font = `${weight} ${size}px "${font}", "Outfit", system-ui, sans-serif`;
  // Chromium supports letterSpacing on the 2D context; elsewhere it is ignored
  // rather than faked, because a hand-kerned fallback measures differently
  // from the real thing and the wrap would drift.
  type Spaced = CanvasRenderingContext2D & { letterSpacing?: string };
  (ctx as Spaced).letterSpacing = `${b.letterSpacing * size}px`;
}

function runWidth(ctx: CanvasRenderingContext2D, b: TextBlock, r: Run) {
  setFont(ctx, b, r.font ?? b.font, r.weight ?? b.weight, r.size ?? b.size);
  return ctx.measureText(r.text).width;
}

/** Greedy word wrap that keeps the style of each run. */
function wrap(
  ctx: CanvasRenderingContext2D,
  b: TextBlock,
  runs: Run[],
  width: number,
): Run[][] {
  const lines: Run[][] = [];
  let line: Run[] = [];
  let used = 0;

  for (const run of runs) {
    const font = run.font ?? b.font;
    const weight = run.weight ?? b.weight;
    const size = run.size ?? b.size;
    const words = run.text.split(/(\s+)/).filter((w) => w !== "");
    let buf = "";
    setFont(ctx, b, font, weight, size);

    for (const word of words) {
      const candidate = buf + word;
      if (used + ctx.measureText(candidate).width > width && (buf || line.length)) {
        if (buf) line.push({ ...run, text: buf });
        lines.push(line);
        line = [];
        used = 0;
        buf = word.trim() ? word : "";
        setFont(ctx, b, font, weight, size);
      } else {
        buf = candidate;
      }
    }
    if (buf) {
      line.push({ ...run, text: buf });
      used += ctx.measureText(buf).width;
    }
  }
  if (line.length) lines.push(line);
  return lines.length ? lines : [[]];
}

/**
 * Draw one block, and hand back the box it filled. Passing `measureOnly` walks
 * the same path without painting, so the handles never disagree with the ink.
 */
function paintBlock(
  ctx: CanvasRenderingContext2D,
  b: TextBlock,
  font: string,
  paragraphs: Run[][],
  measureOnly = false,
): Box {
  const step = b.lineHeight * b.size;
  const halfLeading = ((b.lineHeight - 1) * b.size) / 2;
  // Canva's list indent, measured off the export: the disc sits 0.75em in from
  // the block edge and the text 1.75em, which is also the hanging indent the
  // wrapped lines align to.
  const bulletIndent = b.bulleted ? b.size * 1.75 : 0;
  const discOffset = b.bulleted ? b.size * 0.75 : 0;
  const textWidth = b.w - bulletIndent;

  ctx.textBaseline = "top";
  let y = b.y + halfLeading;
  let lineCount = 0;

  for (const para of paragraphs) {
    const runs = para.map((r) => {
      const isUpper = r.uppercase ?? b.uppercase;
      return isUpper ? { ...r, text: r.text.toUpperCase() } : r;
    });
    const lines = wrap(ctx, b, runs, textWidth);

    lines.forEach((line, i) => {
      const total = line.reduce((n, r) => n + runWidth(ctx, b, r), 0);
      const left =
        b.align === "center"
          ? b.x + bulletIndent + (textWidth - total) / 2
          : b.align === "right"
            ? b.x + b.w - total
            : b.x + bulletIndent;

      if (!measureOnly) {
        if (b.bulleted && i === 0) {
          setFont(ctx, b, font, b.weight);
          ctx.fillStyle = b.color;
          ctx.fillText("•", b.x + discOffset, y);
        }
        let cursor = left;
        for (const r of line) {
          const rFont = r.font ?? b.font;
          const rWeight = r.weight ?? b.weight;
          const rSize = r.size ?? b.size;
          const yOffset = rSize !== b.size ? (b.size - rSize) * 0.8 : 0;
          setFont(ctx, b, rFont, rWeight, rSize);
          ctx.fillStyle = r.color ?? b.color;
          ctx.fillText(r.text, cursor, y + yOffset);
          cursor += ctx.measureText(r.text).width;
        }
      }
      y += step;
      lineCount += 1;
    });
  }

  return { x: b.x, y: b.y, w: b.w, h: Math.max(lineCount, 1) * step };
}

export type Boxes = Record<BlockKey, Box>;

/**
 * Paint the whole card over its plate. The plate carries the artwork — ground,
 * logo, the level chip, the four white pill shapes and the requirements panel —
 * exactly as exported from Canva, so nothing here redraws the design.
 */
export function drawSnippet(
  ctx: CanvasRenderingContext2D,
  fields: SnippetFields,
  layout: SnippetLayout,
  plate: HTMLImageElement | null,
): Boxes {
  ctx.clearRect(0, 0, CARD, CARD);
  if (plate) ctx.drawImage(plate, 0, 0, CARD, CARD);
  else {
    ctx.fillStyle = "#f2f3f5";
    ctx.fillRect(0, 0, CARD, CARD);
  }

  const boxes = {} as Boxes;
  for (const key of BLOCK_ORDER) {
    boxes[key] = paintBlock(ctx, layout[key], layout[key].font, blockParagraphs(fields, key));
  }
  return boxes;
}

