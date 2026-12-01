import { afterEach, describe, expect, it, vi } from "vitest";
import { safeExternalUrl } from "../../src/features/map/attribution";
import { isUserCameraEvent, needsRecentre, USER_CAMERA_EVENTS } from "../../src/features/map/camera";
import { cameraLayoutKey, fitNetworkOverview, recentre } from "../../src/features/map/railwayMapCamera";
import { NARROW_LANDSCAPE_MEDIA_QUERY } from "../../src/features/map/mapConfig";
import type { Map as MapLibreMap } from "maplibre-gl";

const NARROW_LANDSCAPE_VIEWPORT = { width: 568, height: 320 } as const;
const NARROW_LANDSCAPE_PANEL = { left: 12, top: 8, right: 356, bottom: 312 } as const;
const NARROW_PANEL_GUTTER_PX = 8;
const MAP_RIGHT_CONTROL_CLEARANCE_PX = 84;

afterEach(() => vi.unstubAllGlobals());

describe("narrow landscape camera padding", () => {
  it("reserves the measured panel edge and right controls for follow and network fit", () => {
    let panelBounds: { left: number; top: number; right: number; bottom: number } = { ...NARROW_LANDSCAPE_PANEL };
    const panel = {
      getBoundingClientRect: () => ({ ...panelBounds, width: panelBounds.right - panelBounds.left, height: panelBounds.bottom - panelBounds.top }),
    } as HTMLElement;
    const container = {
      clientWidth: NARROW_LANDSCAPE_VIEWPORT.width,
      clientHeight: NARROW_LANDSCAPE_VIEWPORT.height,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: NARROW_LANDSCAPE_VIEWPORT.width, bottom: NARROW_LANDSCAPE_VIEWPORT.height }),
    } as HTMLElement;
    const jumpTo = vi.fn();
    const setPadding = vi.fn();
    const fitBounds = vi.fn();
    const map = {
      getContainer: () => container,
      getCenter: () => ({ lng: 139.7, lat: 35.6 }),
      jumpTo,
      setPadding,
      fitBounds,
    } as unknown as MapLibreMap;
    vi.stubGlobal("window", {
      matchMedia: (query: string) => ({
        matches: query === NARROW_LANDSCAPE_MEDIA_QUERY || query === "(max-height: 500px)",
      }),
    });
    vi.stubGlobal("document", { querySelector: () => panel });

    expect(recentre(map, [139.71, 35.61], true)).toBe(true);
    expect(jumpTo).toHaveBeenCalledWith({
      center: [139.71, 35.61],
      padding: {
        top: 0,
        right: MAP_RIGHT_CONTROL_CLEARANCE_PX,
        bottom: 0,
        left: NARROW_LANDSCAPE_PANEL.right + NARROW_PANEL_GUTTER_PX,
      },
    });

    const initialLayoutKey = cameraLayoutKey(map);
    panelBounds = { ...panelBounds, right: panelBounds.right + 12 };
    expect(cameraLayoutKey(map)).not.toBe(initialLayoutKey);

    fitNetworkOverview(map, [{ platformCoordinates: { a: [139.7, 35.6], b: [139.8, 35.7] } }] as never);
    expect(fitBounds).toHaveBeenCalledWith(
      [[139.7, 35.6], [139.8, 35.7]],
      expect.objectContaining({
        padding: expect.objectContaining({
          right: MAP_RIGHT_CONTROL_CLEARANCE_PX,
          left: panelBounds.right + NARROW_PANEL_GUTTER_PX,
        }),
      }),
    );
  });
});

describe("isUserCameraEvent", () => {
  it("treats events carrying a DOM event as user-made", () => {
    expect(isUserCameraEvent({ originalEvent: { type: "mousedown" } })).toBe(true);
  });

  it("treats programmatic camera moves as not user-made", () => {
    expect(isUserCameraEvent({})).toBe(false);
    expect(isUserCameraEvent({ originalEvent: undefined })).toBe(false);
    expect(isUserCameraEvent({ originalEvent: null })).toBe(false);
  });

  it("listens to the start of every kind of camera change", () => {
    expect(USER_CAMERA_EVENTS).toEqual(
      expect.arrayContaining(["movestart", "dragstart", "zoomstart", "rotatestart", "pitchstart"]),
    );
  });
});

describe("needsRecentre", () => {
  it("skips a camera move onto the current centre", () => {
    expect(needsRecentre([139.7, 35.6], [139.7, 35.6])).toBe(false);
    expect(needsRecentre([139.7, 35.6], [139.7 + 1e-9, 35.6])).toBe(false);
  });

  it("moves when the marker is elsewhere", () => {
    expect(needsRecentre([139.7, 35.6], [139.701, 35.6])).toBe(true);
    expect(needsRecentre([139.7, 35.6], [139.7, 35.601])).toBe(true);
  });
});

describe("safeExternalUrl", () => {
  it("accepts https URLs", () => {
    expect(safeExternalUrl("https://nlftp.mlit.go.jp/ksj/")).toBe("https://nlftp.mlit.go.jp/ksj/");
  });

  it.each(["http://example.com", "javascript:alert(1)", "data:text/html,x", "/relative", "", "not a url"])(
    "rejects %j",
    (url) => {
      expect(safeExternalUrl(url)).toBeNull();
    },
  );
});
