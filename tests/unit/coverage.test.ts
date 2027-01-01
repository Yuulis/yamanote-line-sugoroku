import { describe, expect, it } from "vitest";
import { buildRailwayNetwork } from "../../src/features/game/engine";
import { createPresentationResolver } from "../../src/features/game/presentationResolver";
import { coverageId, coveragePercentText, deriveCoverage } from "../../src/features/records/coverage";
import { clearCoverageText } from "../../src/features/records/recordsText";
import { loadBundle } from "../e2e/fixtures/bundle";
import { M_LINE, M_LOOP, M_SPUR, multiServiceInput } from "./fixtures/multiService";

const network = buildRailwayNetwork(multiServiceInput());
const presentation = createPresentationResolver(network, {
  version: 1, operators: [], stations: [], serviceStopNames: [],
  lineGroups: [{ id: "through", name: "直通線", operatorId: "test", color: "#123456", serviceIds: [M_LINE, M_SPUR] }],
});

describe("coverageId", () => {
  it("gives both directions one id and leaves other shapes alone", () => {
    expect(coverageId("line:b:a")).toBe(coverageId("line:a:b"));
    expect(coverageId("odd")).toBe("odd");
    expect(coverageId("a:b:c:d")).toBe("a:b:c:d");
  });
});

describe("deriveCoverage", () => {
  it("counts by line group and operator, ignoring ids of other networks", () => {
    const ids = ["m-line:x:b", "m-line:b:x", "m-spur:b:s1", "m-loop:start:a", "elsewhere:p:q"].map(coverageId);
    const coverage = deriveCoverage(ids, network, presentation);
    expect(coverage).toMatchObject({ covered: 3, total: 12 });
    expect(coverage.operators).toHaveLength(1);
    expect(coverage.operators[0]!.lines.map(({ id, badge, covered, total }) => [id, badge.name, covered, total])).toEqual([
      [M_LOOP, M_LOOP, 1, 6], ["through", "直通線", 2, 6],
    ]);
  });

  it("finds 3,910 segments, 255 lines and 65 operators in the shipped data, all covered by riding everything", async () => {
    const { network: shipped, data } = await loadBundle("real");
    if (!data.manifest.ok) throw new Error("manifest failed to load");
    const resolver = createPresentationResolver(shipped, data.manifest.value.uiPresentation);
    const coverage = deriveCoverage([...shipped.segmentsById.keys()].map(coverageId), shipped, resolver);
    expect(coverage).toMatchObject({ covered: 3_910, total: 3_910 });
    expect(coverage.operators).toHaveLength(65);
    expect(coverage.operators.flatMap(({ lines }) => lines)).toHaveLength(255);
    // Every id has the documented shape, so no direction is counted on its own.
    const segments = [...shipped.segmentsById.values()];
    expect(segments.every(({ id, from, to }) => id.split(":").slice(1).join() === [from, to].join())).toBe(true);
    // A line that parts keeps the ids of its parts, so records from before #261 still count.
    const prefixes = (line: string): string[] =>
      [...new Set(segments.filter(({ serviceId }) => serviceId === line).map(({ id }) => id.split(":")[0]!))];
    expect(prefixes("toei-oedo")).toEqual(["toei-oedo-loop", "toei-oedo-radial"]);
    expect(prefixes("jr-ome")).toEqual(["jr-ome"]);
  });
});

describe("coverage text", () => {
  it.each([[0, 2_009, "0.0%"], [1, 2_009, "0.0%"], [663, 2_009, "33.0%"], [2_008, 2_009, "99.9%"], [2_009, 2_009, "100%"], [0, 0, "0.0%"]])(
    "%i of %i reads %s", (covered, total, text) => expect(coveragePercentText({ covered, total })).toBe(text));

  it("says how many segments were new, or nothing", () => {
    const receipt = { seed: "a", turns: 9, previousBest: null, newSegments: 34, achievements: [] };
    expect(clearCoverageText(receipt, { covered: 34, total: 2_009 })).toBe("はじめて乗った区間は34、制覇率は1.6%です。");
    expect(clearCoverageText({ ...receipt, newSegments: 0 }, { covered: 34, total: 2_009 })).toBeNull();
  });
});
