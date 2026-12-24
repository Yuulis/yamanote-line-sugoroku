import { contrastRatio } from "./uiContrast";

/** Advance width of a narrow (ASCII) character relative to a full-width one, rounded up so text never overflows. */
const NARROW_CHARACTER_UNITS = 0.62;
const LAST_NARROW_CODE_POINT = 0xff;
/** Names wider than this move to two lines when they hold a 「・」 to break at. */
export const STATION_NAME_ONE_LINE_MAX_UNITS = 9;
const NAME_SEPARATOR = "・";
/** Smallest contrast for the strip's code on its white plate (WCAG 1.4.3). */
const CODE_MIN_CONTRAST = 4.5;
const PLATE_COLOR = "#ffffff";
const INK_COLOR = "#263238";

/** Width of a text in full-width characters; the font size of a one-line box is its width divided by this. */
export function textWidthUnits(text: string): number {
  return [...text].reduce((sum, character) =>
    sum + (character.codePointAt(0)! <= LAST_NARROW_CODE_POINT ? NARROW_CHARACTER_UNITS : 1), 0);
}

export interface StationNameLayout {
  readonly lines: readonly string[];
  /** Units of the widest line. */
  readonly units: number;
}

/** One line, or two balanced lines for a long joined name such as 「京王多摩センター・小田急多摩センター」. */
export function stationNameLayout(name: string): StationNameLayout {
  const units = textWidthUnits(name);
  const parts = name.split(NAME_SEPARATOR);
  if (units <= STATION_NAME_ONE_LINE_MAX_UNITS || parts.length < 2) return { lines: [name], units };
  let best: StationNameLayout = { lines: [name], units };
  for (let index = 1; index < parts.length; index += 1) {
    const lines = [parts.slice(0, index).join(NAME_SEPARATOR) + NAME_SEPARATOR, parts.slice(index).join(NAME_SEPARATOR)];
    const widest = Math.max(...lines.map(textWidthUnits));
    if (widest < best.units) best = { lines, units: widest };
  }
  return best;
}

export interface LineNameParts { readonly name: string; readonly detail: string | null }

/** 「湘南新宿ライン 快速 (高崎線・東海道線系統)」 -> the name and, for the second row, the parenthesised detail. */
export function splitLineName(fullName: string): LineNameParts {
  const match = /^(.+?)\s*[(（]([^()（）]+)[)）]$/u.exec(fullName);
  return match ? { name: match[1]!, detail: match[2]! } : { name: fullName, detail: null };
}

/** The line colour when it reads on the white code plate, else the ink colour. */
export function linePlateTextColor(lineColor: string | null): string {
  return lineColor !== null && contrastRatio(lineColor, PLATE_COLOR) >= CODE_MIN_CONTRAST ? lineColor : INK_COLOR;
}
