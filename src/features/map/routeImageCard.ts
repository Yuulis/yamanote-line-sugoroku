// Canvas drawing of the shared picture: the result card, the marks on the route and the credits. The map below is
// already on the canvas; nothing here reads the network or the DOM.
import type { CollectionProgress } from "../game/collectionProgress";
import type { GameSummary } from "../game/gameSummary";
import { linePlateTextColor } from "../game/hudText";
import type { LineBadgeModel } from "../game/lineBadge";

export interface Point { readonly x: number; readonly y: number }

export interface RouteImageCardInput {
  readonly title: string;
  readonly editionName: string;
  readonly summary: GameSummary;
  readonly collection: CollectionProgress;
  /** The line the game was about; it colours the head of the card. */
  readonly targetLine: LineBadgeModel;
  /** Written above the outcome: the name of a goal that is not one line, or the number of players. */
  readonly headline: string | null;
  /** 「クリア！」, or the rank among several players. */
  readonly outcome: string;
  /** The two lines of the head mark, such as 「全30区間」 and 「踏破」. */
  readonly mark: { readonly label: string; readonly value: string };
  /** Ridden lines in the order of their first ride. */
  readonly riddenLines: readonly LineBadgeModel[];
  /** Where the game started, and ended unless `finishName` says otherwise. */
  readonly goalName: string;
  /** 「クリア：」 or 「到着：」 and the last station, unless the game ended where it started. */
  readonly finishName: string | null;
  readonly siteLabel: string;
}

const COLORS = {
  ink: "#263238", muted: "#555555", cream: "#faf7ef", rule: "#ded8c8", white: "#ffffff", brand: "#b83f24", marker: "#e53935",
} as const;
const FONT_STACK = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';

/** The card stands left of the map, like the game panel on a wide window. */
export const ROUTE_IMAGE_CARD = { left: 20, top: 20, width: 372, height: 635 } as const;
const CARD_PADDING = 24;
const CARD_RADIUS = 16;
const HEAD_HEIGHT = 76;
/** From the line code to the head mark. */
const OUTCOME_WIDTH = 146;
const LEFT = ROUTE_IMAGE_CARD.left + CARD_PADDING;
const RIGHT = ROUTE_IMAGE_CARD.left + ROUTE_IMAGE_CARD.width - CARD_PADDING;
const BOTTOM = ROUTE_IMAGE_CARD.top + ROUTE_IMAGE_CARD.height;

const BADGE = { width: 49, height: 27, gap: 6, columns: 6, rows: 6 } as const;
const CREDIT = { fontSize: 11, lineHeight: 16, padding: 8, margin: 12 } as const;

function font(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_STACK}`;
}

/** Rounded rectangle path; `roundRect` is missing in browsers the game still supports. */
function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const right = x + width;
  const bottom = y + height;
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(right, y, right, bottom, radius);
  context.arcTo(right, bottom, x, bottom, radius);
  context.arcTo(x, bottom, x, y, radius);
  context.arcTo(x, y, right, y, radius);
  context.closePath();
}

function circle(context: CanvasRenderingContext2D, center: Point, radius: number): void {
  context.beginPath();
  context.arc(center.x, center.y, radius, 0, Math.PI * 2);
}

interface TextStyle {
  readonly size: number;
  readonly weight?: number;
  readonly color?: string;
  readonly align?: CanvasTextAlign;
  /** Shrinks the text to this width instead of overflowing. */
  readonly maxWidth?: number;
}

/** Draws one line on its alphabetic baseline and returns its width. */
function text(context: CanvasRenderingContext2D, value: string, x: number, baseline: number, style: TextStyle): number {
  const { size, weight = 400, color = COLORS.ink, align = "left", maxWidth } = style;
  context.font = font(weight, size);
  context.fillStyle = color;
  context.textAlign = align;
  context.textBaseline = "alphabetic";
  let width = context.measureText(value).width;
  if (maxWidth !== undefined && width > maxWidth) {
    context.font = font(weight, size * maxWidth / width);
    width = maxWidth;
  }
  context.fillText(value, x, baseline);
  return width;
}

function rule(context: CanvasRenderingContext2D, y: number): void {
  context.fillStyle = COLORS.rule;
  context.fillRect(LEFT, y, RIGHT - LEFT, 1);
}

function drawHead(context: CanvasRenderingContext2D, { targetLine, headline, outcome }: RouteImageCardInput): void {
  const { left, top, width } = ROUTE_IMAGE_CARD;
  context.fillStyle = targetLine.color ?? COLORS.ink;
  context.fillRect(left, top, width, HEAD_HEIGHT);
  let x = LEFT;
  if (targetLine.code !== null) {
    roundedRect(context, x, top + 18, 58, 40, 5);
    context.fillStyle = COLORS.white;
    context.fill();
    text(context, targetLine.code, x + 29, top + 46, {
      size: 22, weight: 800, color: linePlateTextColor(targetLine.color), align: "center", maxWidth: 50,
    });
    x += 72;
  }
  const color = targetLine.textColor ?? COLORS.white;
  if (headline !== null) {
    text(context, headline, x, top + 27, { size: 17, weight: 700, color, maxWidth: 210 });
    text(context, outcome, x, top + 62, { size: 30, weight: 800, color, maxWidth: OUTCOME_WIDTH });
    return;
  }
  text(context, outcome, x, top + 51, { size: 36, weight: 800, color, maxWidth: OUTCOME_WIDTH });
}

/** The same commemorative head mark as on the clear screen. */
function drawHeadMark(context: CanvasRenderingContext2D, { label, value }: RouteImageCardInput["mark"]): void {
  const center = { x: RIGHT - 46, y: ROUTE_IMAGE_CARD.top + 66 };
  context.save();
  context.shadowColor = "rgb(0 0 0 / 30%)";
  context.shadowBlur = 8;
  context.shadowOffsetY = 2;
  circle(context, center, 54);
  context.fillStyle = COLORS.white;
  context.fill();
  context.restore();
  context.strokeStyle = COLORS.brand;
  context.lineWidth = 5;
  circle(context, center, 49.5);
  context.stroke();
  context.lineWidth = 1.2;
  circle(context, center, 43);
  context.stroke();
  text(context, label, center.x, center.y - 10, { size: 13, weight: 700, color: COLORS.brand, align: "center" });
  text(context, value, center.x, center.y + 19, { size: 30, weight: 800, color: COLORS.brand, align: "center", maxWidth: 74 });
}

function drawTitle(context: CanvasRenderingContext2D, input: RouteImageCardInput, logo: CanvasImageSource | null): void {
  if (logo) {
    context.drawImage(logo, LEFT - 8, 112, 232, 58);
    return;
  }
  text(context, input.title, LEFT, 138, { size: 26, weight: 800, maxWidth: 210 });
  text(context, input.editionName, LEFT, 162, { size: 15, weight: 700, color: COLORS.brand, maxWidth: 210 });
}

function drawStat(context: CanvasRenderingContext2D, label: string, value: number, unit: string, x: number, y: number): void {
  text(context, label, x, y, { size: 14, color: COLORS.muted });
  const width = text(context, value.toLocaleString("ja-JP"), x, y + 29, { size: 27, weight: 800 });
  text(context, unit, x + width + 2, y + 29, { size: 14, weight: 700 });
}

function drawStats(context: CanvasRenderingContext2D, { summary, collection }: RouteImageCardInput): void {
  const side = LEFT + 236;
  rule(context, 186);
  text(context, "所要ターン数", LEFT, 212, { size: 15, color: COLORS.muted });
  const width = text(context, summary.turns.toLocaleString("ja-JP"), LEFT - 2, 292, { size: 86, weight: 800, maxWidth: 164 });
  text(context, "ターン", LEFT + width + 4, 292, { size: 18, weight: 700 });
  context.fillStyle = COLORS.rule;
  context.fillRect(side - 16, 198, 1, 104);
  drawStat(context, "移動回数", summary.moves, "回", side, 212);
  drawStat(context, "乗換回数", summary.transfers, "回", side, 266);
  rule(context, 314);
  drawStat(context, "訪れた駅", collection.visitedStations, `/${collection.totalStations.toLocaleString("ja-JP")}`, LEFT, 340);
  drawStat(context, "乗った路線", collection.riddenLines, `/${collection.totalLines.toLocaleString("ja-JP")}`, LEFT + 180, 340);
}

/** Line marks in ride order, as many as fit; the rest become one count. They also explain the route colours. */
function drawLineBadges(context: CanvasRenderingContext2D, lines: readonly LineBadgeModel[]): void {
  const capacity = BADGE.columns * BADGE.rows;
  const shown = lines.length > capacity ? lines.slice(0, capacity - 1) : lines;
  const place = (index: number): Point => ({
    x: LEFT + (index % BADGE.columns) * (BADGE.width + BADGE.gap),
    y: 388 + Math.floor(index / BADGE.columns) * (BADGE.height + BADGE.gap),
  });
  shown.forEach((line, index) => {
    const { x, y } = place(index);
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + BADGE.width, y);
    context.lineTo(x + BADGE.width - 6, y + BADGE.height);
    context.lineTo(x, y + BADGE.height);
    context.closePath();
    context.fillStyle = line.color ?? "#c7c7c7";
    context.fill();
    // A line without a mark shows the start of its name.
    text(context, line.code ?? Array.from(line.name).slice(0, 2).join(""), x + BADGE.width / 2 - 2, y + 19, {
      size: line.code === null ? 13 : 15, weight: 700, color: line.textColor ?? COLORS.ink, align: "center", maxWidth: BADGE.width - 10,
    });
  });
  if (shown.length < lines.length) {
    const { x, y } = place(shown.length);
    text(context, `+${lines.length - shown.length}`, x + BADGE.width / 2, y + 19, { size: 15, weight: 700, align: "center" });
  }
}

export function drawResultCard(context: CanvasRenderingContext2D, input: RouteImageCardInput, logo: CanvasImageSource | null): void {
  const { left, top, width, height } = ROUTE_IMAGE_CARD;
  context.save();
  context.shadowColor = "rgb(0 0 0 / 35%)";
  context.shadowBlur = 18;
  context.shadowOffsetY = 3;
  roundedRect(context, left, top, width, height, CARD_RADIUS);
  context.fillStyle = COLORS.cream;
  context.fill();
  context.restore();
  context.save();
  roundedRect(context, left, top, width, height, CARD_RADIUS);
  context.clip();
  drawHead(context, input);
  context.restore();
  drawTitle(context, input, logo);
  drawHeadMark(context, input.mark);
  drawStats(context, input);
  drawLineBadges(context, input.riddenLines);
  text(context, input.siteLabel, LEFT, BOTTOM - 20, { size: 14, weight: 700, color: COLORS.muted, maxWidth: RIGHT - LEFT });
}

/** Stations where a turn ended, drawn like the stations of the game map. */
export function drawStops(context: CanvasRenderingContext2D, stops: readonly Point[]): void {
  for (const stop of stops) {
    circle(context, stop, 3.6);
    context.fillStyle = COLORS.white;
    context.fill();
    context.lineWidth = 1.8;
    context.strokeStyle = COLORS.ink;
    context.stroke();
  }
}

export interface StationMark { readonly point: Point; readonly name: string }

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

const MARKER_RADIUS = 11;
const LABEL = { height: 30, gap: 7, padding: 10, fontSize: 16 } as const;
const LABEL_FONT = font(800, LABEL.fontSize);

function overlapArea(one: Box, other: Box): number {
  return Math.max(0, Math.min(one.right, other.right) - Math.max(one.left, other.left))
    * Math.max(0, Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top));
}

/** Where a label may stand around its marker, best first: beside it, above or below it, then at its corners. */
function labelPlaces({ x, y }: Point, width: number): Box[] {
  const { height, gap } = LABEL;
  const away = MARKER_RADIUS + gap;
  const middle = y - height / 2;
  const [above, below] = [y - away - height, y + away];
  return [
    [x + away, middle], [x - away - width, middle],
    [x - width / 2, above], [x - width / 2, below],
    [x, above], [x, below], [x - width, above], [x - width, below],
  ].map(([left, top]) => ({ left: left!, top: top!, right: left! + width, bottom: top! + height }));
}

/**
 * A place for every label: together they cover as little as possible of each other, of the markers and of
 * `obstacles`, and leave the free area as little as possible. Among equals the earlier place of a label wins.
 */
export function placeLabels(labels: readonly { readonly point: Point; readonly width: number }[], area: Box, obstacles: readonly Box[]): Box[] {
  const markers = labels.map(({ point: { x, y } }): Box => (
    { left: x - MARKER_RADIUS, top: y - MARKER_RADIUS, right: x + MARKER_RADIUS, bottom: y + MARKER_RADIUS }));
  const size = (box: Box): number => (box.right - box.left) * (box.bottom - box.top);
  let best: { readonly boxes: Box[]; readonly cost: number } | null = null;
  const search = (boxes: Box[], cost: number): void => {
    if (best && cost >= best.cost) return;
    const label = labels[boxes.length];
    if (!label) {
      best = { boxes, cost };
      return;
    }
    labelPlaces(label.point, label.width).forEach((box, rank) => {
      const covered = [...obstacles, ...markers, ...boxes].reduce((sum, other) => sum + overlapArea(box, other), 0);
      // A single covered pixel weighs more than the order of the places.
      search([...boxes, box], cost + (covered + size(box) - overlapArea(box, area)) * 100 + rank);
    });
  };
  search([], 0);
  return best!.boxes;
}

/** The start and goal stations: the position marker of the game with a name label clear of the other one. */
export function drawGoals(context: CanvasRenderingContext2D, marks: readonly StationMark[], canvas: { readonly width: number; readonly height: number }, credits: Box): void {
  context.font = LABEL_FONT;
  const labels = marks.map(({ point, name }) => ({ point, width: context.measureText(name).width + LABEL.padding * 2 }));
  const cardRight = ROUTE_IMAGE_CARD.left + ROUTE_IMAGE_CARD.width;
  const boxes = placeLabels(labels, { left: cardRight + 8, top: 8, right: canvas.width - 8, bottom: canvas.height - 8 }, [credits]);
  for (const { point } of marks) {
    circle(context, point, MARKER_RADIUS);
    context.fillStyle = COLORS.white;
    context.fill();
    circle(context, point, 8.5);
    context.fillStyle = COLORS.marker;
    context.fill();
  }
  marks.forEach(({ name }, index) => {
    const { left, top, right } = boxes[index]!;
    roundedRect(context, left, top, right - left, LABEL.height, 10);
    context.fillStyle = COLORS.cream;
    context.fill();
    context.lineWidth = 2.5;
    context.strokeStyle = COLORS.brand;
    context.stroke();
    text(context, name, left + LABEL.padding, top + 21, { size: LABEL.fontSize, weight: 800 });
  });
}

function wrapToWidth(context: CanvasRenderingContext2D, value: string, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const character of Array.from(value)) {
    const candidate = `${current}${character}`;
    if (current !== "" && context.measureText(candidate).width > width) {
      lines.push(current);
      current = character;
    } else {
      current = candidate;
    }
  }
  if (current !== "") lines.push(current);
  return lines;
}

/** Credits on a light plate in the bottom-right corner, right of the card and always in full. Returns the plate. */
export function drawCredits(context: CanvasRenderingContext2D, credits: readonly string[], canvas: { readonly width: number; readonly height: number }): Box {
  const { fontSize, lineHeight, padding, margin } = CREDIT;
  context.font = font(400, fontSize);
  const maxWidth = canvas.width - margin * 2 - padding * 2 - (ROUTE_IMAGE_CARD.left + ROUTE_IMAGE_CARD.width);
  const lines = credits.flatMap((credit) => wrapToWidth(context, credit, maxWidth));
  const width = Math.max(...lines.map((line) => context.measureText(line).width)) + padding * 2;
  const height = lines.length * lineHeight + padding * 2 - 4;
  const left = canvas.width - margin - width;
  const top = canvas.height - margin - height;
  roundedRect(context, left, top, width, height, 8);
  context.fillStyle = "rgb(255 255 255 / 88%)";
  context.fill();
  lines.forEach((line, index) => {
    text(context, line, left + padding, top + padding + fontSize - 2 + index * lineHeight, { size: fontSize });
  });
  return { left, top, right: left + width, bottom: top + height };
}
