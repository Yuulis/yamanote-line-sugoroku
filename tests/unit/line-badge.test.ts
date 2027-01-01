// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LineBadge } from "../../src/features/game/components/LineBadge";
import { badgeTextColor, LINE_BADGE_CODES, lineBadgeFor, NO_CODE_LINE_GROUP_IDS, type LineBadgeModel } from "../../src/features/game/lineBadge";
import type { PresentationResolver } from "../../src/features/game/presentationResolver";
import { contrastRatio } from "../../src/features/game/uiContrast";

interface ManifestLineGroup {
  id: string;
  name: string;
  operatorId: string;
  color: string;
  serviceIds: string[];
}

interface ManifestData {
  uiPresentation: {
    lineGroups: ManifestLineGroup[];
  };
}

const MANIFEST: ManifestData = JSON.parse(
  readFileSync(resolve(process.cwd(), "public/data/manifest.json"), "utf8"),
) as ManifestData;
const LINE_GROUPS: readonly ManifestLineGroup[] = MANIFEST.uiPresentation.lineGroups;
const GROUP_BY_SERVICE: Map<string, ManifestLineGroup> = new Map(
  LINE_GROUPS.flatMap((group: ManifestLineGroup) => group.serviceIds.map((serviceId: string) => [serviceId, group] as const)),
);
const PRESENTATION: PresentationResolver = {
  stationName: (stationId: string): string => stationId,
  serviceStationName: (_serviceId: string, stationId: string): string => stationId,
  serviceName: (serviceId: string): string => GROUP_BY_SERVICE.get(serviceId)?.name ?? serviceId,
  lineGroupId: (serviceId: string): string => GROUP_BY_SERVICE.get(serviceId)?.id ?? serviceId,
  lineGroupColor: (serviceId: string): string | undefined => GROUP_BY_SERVICE.get(serviceId)?.color,
  lineGroups: (): readonly never[] => [],
  sameLineGroup: (firstServiceId: string, secondServiceId: string): boolean =>
    GROUP_BY_SERVICE.get(firstServiceId)?.id === GROUP_BY_SERVICE.get(secondServiceId)?.id,
  candidateRows: (_serviceIds: readonly string[]) => [],
};

const EXPECTED_UNCODED_IDS: readonly string[] = [
  "jr-hachiko", "jr-kawagoe-west", "jr-sagami", "jr-kashima", "jr-sotobo",
  "jr-uchibo", "jr-kururi", "jr-togane", "jr-koumi", "jr-oito",
  "jr-shinetsu-yokokawa", "jr-joetsu", "jr-agatsuma", "jr-ryomo", "jr-mito", "jr-nikko",
  "jr-karasuyama", "jr-suigun", "jr-tohoku",
  "yokohama-seaside", "utsunomiya-lrt", "yukarigaoka", "kominato", "isumi", "joso", "ryugasaki", "oarai-kashima",
  "hitachinaka", "moka", "joshin", "jomo", "yagan", "takao-cable",
  "jrw-wadamisaki", "tokaido-shinkansen",
  "osaka-monorail", "osaka-monorail-saito", "mizuma", "eizan-cable",
];

const OPERATOR_SYMBOLS: Readonly<Record<string, ReadonlySet<string>>> = {
  "jr-": new Set(["JY", "JK", "JB", "JC", "JA", "JE", "JM", "JN", "JI", "JH", "JT", "JO", "JU", "JS", "JJ", "JL", "SN", "SE", "CB"]),
  "tobu-": new Set(["TS", "TI", "TN", "TD", "TJ"]),
  "seibu-": new Set(["SI", "SS", "SK", "ST", "SW", "SY"]),
  "metro-": new Set(["G", "M", "H", "T", "C", "Y", "Z", "N", "F"]),
  "tokyu-": new Set(["TY", "MG", "SH", "DT", "OM", "IK", "TM", "SG", "KD"]),
  "keisei-": new Set(["KS"]),
  "keio-": new Set(["KO", "IN"]),
  "toei-": new Set(["A", "I", "S", "E"]),
  "keikyu-": new Set(["KK"]),
  "odakyu-": new Set(["OH", "OE", "OT"]),
  "sotetsu-": new Set(["SO"]),
  "yokohama-": new Set(["B", "G"]),
  "tx": new Set(["TX"]),
  "mm-": new Set(["MM"]),
  "hokuso-": new Set(["HS"]),
  "yurikamome": new Set(["U"]),
  "nippori-toneri": new Set(["NT"]),
  "toden-": new Set(["SA"]),
  "new-shuttle": new Set(["NS"]),
  "tokyo-monorail": new Set(["MO"]),
  "tama-monorail": new Set(["TT"]),
  "chiba-monorail": new Set(["CM"]),
  "shonan-monorail": new Set(["SMR"]),
  "rinkai": new Set(["R"]),
  "toyo-rapid": new Set(["TR"]),
  "saitama-rapid": new Set(["SR"]),
  "enoden": new Set(["EN"]),
  "shibayama": new Set(["SR"]),
  "ryutetsu": new Set(["RN"]),
  "choshi-": new Set(["CD"]),
  "watarase": new Set(["WK"]),
  "chichibu-": new Set(["CR"]),
  "hakone-": new Set(["OH"]),
  "daiyuzan": new Set(["ID"]),
  "jrw-": new Set(["O", "A", "B", "H", "G", "D", "E", "Q", "R", "S", "F", "P", "T", "U", "I"]),
  "osaka-": new Set(["M", "T", "Y", "C", "S", "K", "N", "I", "P"]),
  "hankyu-": new Set(["HK"]),
  "hanshin-": new Set(["HS"]),
  "keihan-": new Set(["KH", "OT"]),
  "kintetsu-": new Set(["D", "A", "B", "F", "C", "G", "H", "I", "J", "N", "O", "P", "Y", "Z"]),
  "nankai-": new Set(["NK"]),
  "sanyo-": new Set(["SY"]),
  "shintetsu-": new Set(["KB"]),
  "kobe-": new Set(["S", "K", "P", "R"]),
  "nose-": new Set(["NS"]),
  "kita-osaka": new Set(["M"]),
  "hankai-": new Set(["HN"]),
  "kyoto-": new Set(["K", "T"]),
  "randen-": new Set(["A", "B"]),
  "eiden-": new Set(["E"]),
};

const EXPECTED_SPOT_CODES: Readonly<Record<string, string>> = {
  "jr-yamanote": "JY",
  "jr-keihin-tohoku": "JK",
  "jr-chuo-sobu-local": "JB",
  "jr-chuo-rapid": "JC",
  "jr-saikyo": "JA",
  "jr-keiyo": "JE",
  "jr-yokohama": "JH",
  "jr-joban-local": "JL",
  "metro-ginza": "G",
  "metro-marunouchi": "M",
  "metro-namboku": "N",
  "toei-asakusa": "A",
  "toei-mita": "I",
  "toei-oedo": "E",
  "tokyu-toyoko": "TY",
  "keio-main": "KO",
  "odakyu-odawara": "OH",
  "sotetsu-main": "SO",
  tx: "TX",
  "mm-minatomirai": "MM",
  "hokuso-main": "HS",
  "keikyu-main": "KK",
  "keisei-main": "KS",
  "tobu-tojo": "TJ",
  "seibu-ikebukuro": "SI",
  "yokohama-blue": "B",
  yurikamome: "U",
  "toden-arakawa": "SA",
  rinkai: "R",
  "jrw-osaka-loop": "O",
  "osaka-midosuji": "M",
  "hankyu-kyoto": "HK",
  "kintetsu-nara": "A",
  "nankai-koya": "NK",
  "kobe-portliner": "P",
  "randen-kitano": "B",
};

describe("line badge catalogue", () => {
  it("covers each manifest group exactly once across coded and uncoded ids", () => {
    const manifestIds: string[] = LINE_GROUPS.map((group: ManifestLineGroup) => group.id);
    const codedIds: string[] = Object.keys(LINE_BADGE_CODES);
    const uncodedIds: string[] = [...NO_CODE_LINE_GROUP_IDS];

    expect(new Set([...codedIds, ...uncodedIds])).toEqual(new Set(manifestIds));
    expect(codedIds.length).toBe(219);
    expect(uncodedIds.length).toBe(39);
    expect(codedIds.filter((id: string) => NO_CODE_LINE_GROUP_IDS.has(id))).toEqual([]);
    expect(new Set(uncodedIds)).toEqual(new Set(EXPECTED_UNCODED_IDS));
  });

  it("gives the Oedo Line, loop and Hikarigaoka together, one badge", () => {
    expect(lineBadgeFor("toei-oedo", PRESENTATION)).toMatchObject({ groupId: "toei-oedo", code: "E", name: "大江戸線" });
  });

  it("assigns every coded group id to exactly one operator prefix", () => {
    for (const groupId of Object.keys(LINE_BADGE_CODES)) {
      const matchingPrefixes: string[] = Object.keys(OPERATOR_SYMBOLS)
        .filter((prefix: string) => prefix === "tx" ? groupId === prefix : groupId.startsWith(prefix));
      expect(matchingPrefixes, groupId).toHaveLength(1);
    }
  });

  it("uses only symbols allowed for each operator prefix", () => {
    for (const [prefix, allowedCodes] of Object.entries(OPERATOR_SYMBOLS)) {
      const actualCodes: string[] = Object.entries(LINE_BADGE_CODES)
        .filter(([groupId]: [string, string]) => prefix === "tx" ? groupId === prefix : groupId.startsWith(prefix))
        .map(([, code]: [string, string]) => code);
      expect(actualCodes.every((code: string) => allowedCodes.has(code)), prefix).toBe(true);
    }
  });

  it("matches independent literal spot expectations", () => {
    for (const [groupId, code] of Object.entries(EXPECTED_SPOT_CODES)) {
      expect(LINE_BADGE_CODES[groupId]).toBe(code);
    }
  });

  it("resolves a coded service to its code, manifest color and name", () => {
    expect(lineBadgeFor("jr-yamanote", PRESENTATION)).toEqual({
      groupId: "jr-yamanote",
      code: "JY",
      color: "#9ACD32",
      name: "山手線",
      textColor: "#000000",
    });
  });

  it("resolves an uncoded group to its color and name without a code", () => {
    const badge = lineBadgeFor("jr-hachiko", PRESENTATION);
    expect(badge).toMatchObject({ groupId: "jr-hachiko", code: null, name: "八高線" });
    expect(badge.color).not.toBeNull();
    expect(badge.textColor).not.toBeNull();
  });

  it("never resolves inherited object keys to a code", () => {
    for (const serviceId of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(lineBadgeFor(serviceId, PRESENTATION).code, serviceId).toBeNull();
    }
  });

  it("returns no code and no color for an unknown group without a fallback", () => {
    const badge = lineBadgeFor("unknown-service", PRESENTATION);
    expect(badge.code).toBeNull();
    expect(badge.color).toBeNull();
    expect(badge.textColor).toBeNull();
  });

  it("uses fallback color when the presentation color is invalid", () => {
    const noColorPresentation: PresentationResolver = {
      ...PRESENTATION,
      lineGroupId: (_serviceId: string): string => "unknown-group",
      lineGroupColor: (_serviceId: string): string | undefined => "invalid",
    };
    expect(lineBadgeFor("unknown-service", noColorPresentation, "#ffffff")).toMatchObject({
      code: null,
      color: "#ffffff",
      textColor: "#000000",
    });
    expect(lineBadgeFor("unknown-service", noColorPresentation, "invalid").color).toBeNull();
  });

  it("chooses readable text for every manifest line color", () => {
    for (const group of LINE_GROUPS) {
      expect(contrastRatio(group.color, badgeTextColor(group.color))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("LineBadge renderer", () => {
  it("renders the model code on an aria-hidden pennant and the line name as text", () => {
    const model = lineBadgeFor("jr-yamanote", PRESENTATION);
    const markup: string = renderToStaticMarkup(createElement(LineBadge, { model }));
    const document: Document = new DOMParser().parseFromString(markup, "text/html");
    const mark: HTMLElement | null = document.querySelector(".line-badge__mark");

    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    expect(mark?.querySelector(".line-badge__code")?.textContent).toBe("JY");
    expect(document.querySelector(".line-badge__name")?.textContent).toBe("山手線");
    expect(document.querySelector(".line-badge")).not.toBeNull();
    expect(mark?.getAttribute("style")).toContain("color:#000000");
    expect(mark?.className).toBe("line-badge__mark");
    expect(markup).not.toMatch(/(?:class|style)="[^"]*(?:ring|border-radius\s*:\s*50%)[^"]*"/i);
  });

  it("renders uncoded and unknown lines as a colour block with no code", () => {
    const uncoded: string = renderToStaticMarkup(createElement(LineBadge, {
      model: lineBadgeFor("jr-hachiko", PRESENTATION),
    }));
    const unknown: string = renderToStaticMarkup(createElement(LineBadge, {
      model: lineBadgeFor("unknown-service", PRESENTATION),
    }));
    const uncodedDocument: Document = new DOMParser().parseFromString(uncoded, "text/html");
    const unknownDocument: Document = new DOMParser().parseFromString(unknown, "text/html");

    expect(uncodedDocument.querySelector(".line-badge__code")).toBeNull();
    expect(uncodedDocument.querySelector(".line-badge__name")?.textContent).toBe("八高線");
    expect(unknownDocument.querySelector(".line-badge__code")).toBeNull();
    expect(unknownDocument.querySelector(".line-badge__name")?.textContent).toBe("unknown-service");
    expect(unknownDocument.querySelector(".line-badge__mark")?.getAttribute("style")).toContain("var(--color-border)");
  });

  it("adds phrase hints inside the existing name span and preserves the full name", () => {
    const name: string = "JR中央線・山手線（新宿方面）";
    const model: LineBadgeModel = { ...lineBadgeFor("jr-yamanote", PRESENTATION), name };
    const markup: string = renderToStaticMarkup(createElement(LineBadge, { model }));
    const document: Document = new DOMParser().parseFromString(markup, "text/html");
    const badge: HTMLElement | null = document.querySelector(".line-badge");
    const nameElement: HTMLElement | null = document.querySelector(".line-badge__name");

    expect(badge?.className).toBe("line-badge line-badge--md");
    expect(nameElement?.innerHTML).toBe("JR中央線・<wbr>山手線<wbr>（新宿<wbr>方面）");
    expect(nameElement?.textContent).toBe(name);
    expect(document.querySelector(".line-badge__mark")?.querySelector(".line-badge__code")?.textContent).toBe("JY");
  });

  it("shows only the catalogue letters on every manifest line, never a station number", () => {
    for (const [serviceId, group] of GROUP_BY_SERVICE) {
      const markup: string = renderToStaticMarkup(createElement(LineBadge, {
        model: lineBadgeFor(serviceId, PRESENTATION),
      }));
      const document: Document = new DOMParser().parseFromString(markup, "text/html");
      const codeText: string | undefined = document.querySelector(".line-badge__code")?.textContent ?? undefined;

      expect(codeText, group.id).toBe(Object.hasOwn(LINE_BADGE_CODES, group.id) ? LINE_BADGE_CODES[group.id] : undefined);
      expect(document.querySelector(".line-badge__mark")?.textContent ?? "", group.id).toMatch(/^[A-Z]{0,3}$/);
      expect(document.querySelector(".line-badge__name")?.textContent, group.id).toBe(group.name);
    }
  });

  it("can omit the adjacent line name and uses the requested size class", () => {
    const markup: string = renderToStaticMarkup(createElement(LineBadge, {
      model: lineBadgeFor("jr-yamanote", PRESENTATION),
      showName: false,
      size: "lg",
    }));
    const document: Document = new DOMParser().parseFromString(markup, "text/html");

    expect(markup).toContain("line-badge--lg");
    expect(markup).not.toContain("line-badge__name");
    expect(document.querySelector(".line-badge__name")).toBeNull();
    expect(markup).toContain("JY");
  });
});
