import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Position } from "../../../types/data";
import type { GeometryIndex } from "../../game/animation/movePath";
import { browserFrameScheduler, runMoveAnimation } from "../../game/animation/runner";
import type { RailwayNetwork } from "../../game/engine";
import { type Board, companionDurationMs, groupPieces, placePieces, ridePath } from "../pieces";
import type { RoomView } from "../protocol";
import { PlayerMark } from "./PlayerMark";
import "./pieces.css";

/** Room for the own piece with its beak, which stands on the same spot. */
const GAP_ABOVE_OWN_PX = 25;
const GAP_PX = 8;

/** The own piece as the play screen shows it. */
export interface OwnMovement {
  /** The die or the ticket is still being shown; nobody has left yet. */
  readonly held: boolean;
  readonly riding: boolean;
  /** Zero moves everybody at once. */
  readonly stepMs: number;
  /** The longest the own ride may take. */
  readonly maxMs?: number;
  /** Null while riding. */
  readonly stationId: string | null;
  readonly position: Position | null;
}

interface RivalPiecesProps {
  /** Null while it loads. The rides go on without it. */
  readonly map: MapLibreMap | null;
  readonly board: Board;
  readonly ownId: number;
  readonly players: RoomView["players"];
  readonly own: OwnMovement;
  readonly network: RailwayNetwork;
  readonly geometry: GeometryIndex;
  readonly stationName: (stationId: string) => string;
  /** Stations with a bubble of their own above them; tags hang below these. */
  readonly bubbleStationIds: readonly string[];
}

interface Arrivals {
  readonly board: Board;
  /** The whole turn has been shown. */
  readonly all: boolean;
  /** Who has come to the end of their ride before that. */
  readonly playerIds: readonly number[];
}

/** The other players on the map: one tag per station with the signs of everybody there, whose names a press shows. */
export function RivalPieces({ map, board, ownId, players, own, network, geometry, stationName, bubbleStationIds }: RivalPiecesProps): React.JSX.Element {
  const paths = useMemo(() => new Map(board.moves.map(({ playerId, record }) => [playerId, ridePath(record, network, geometry)])),
    [board, network, geometry]);
  const ownPath = paths.get(ownId) ?? [];
  const [arrivals, setArrivals] = useState<Arrivals>({ board, all: false, playerIds: [] });
  const arrived: Arrivals = arrivals.board === board ? arrivals : { board, all: false, playerIds: [] };
  const markers = useRef(new Map<string, Marker>());
  const ridingAt = useRef(new Map<number, Position>());
  const { held, stepMs } = own;
  const timing = useRef(own);
  timing.current = own;
  // The own ride ends early when it is skipped, and nobody keeps moving after that.
  const settled = arrived.all || board.moves.length === 0 || (!held && (stepMs <= 0 || (!own.riding && ownPath.length > 0)));
  // For good: a later change of the speed or the next die must not send anybody on their way again.
  if (settled && !arrived.all) setArrivals({ board, all: true, playerIds: [] });

  useEffect(() => {
    if (held || settled) return;
    const { stepMs: speed, maxMs } = timing.current;
    const positions = ridingAt.current;
    const duration = companionDurationMs(paths.get(ownId) ?? [], speed, maxMs);
    const stops = board.moves.flatMap(({ playerId }) => {
      const path = paths.get(playerId) ?? [];
      if (playerId === ownId || path.length === 0) return [];
      return [runMoveAnimation(path, speed, browserFrameScheduler,
        ({ position }) => {
          if (!position) return;
          positions.set(playerId, position);
          markers.current.get(`player:${playerId}`)?.setLngLat(position);
        },
        () => setArrivals((before) => before.board === board ? { ...before, playerIds: [...before.playerIds, playerId] }
          : { board, all: false, playerIds: [playerId] }),
        duration)];
    });
    return () => {
      stops.forEach((stop) => stop());
      positions.clear();
    };
  }, [board, paths, ownId, held, settled]);

  const rivalIds = players.map(({ id }) => id).filter((id) => id !== ownId);
  const groups = groupPieces(placePieces(board, rivalIds, !held, (id) => settled || arrived.playerIds.includes(id), paths, network));
  const [openKey, setOpenKey] = useState<string | null>(null);
  useEffect(() => {
    if (openKey === null) return;
    const close = (event: Event): void => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !(event.target instanceof Element && event.target.closest(".piece-tag"))) setOpenKey(null);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [openKey]);

  return (
    <>
      {map && groups.map(({ key, stationId, position, playerIds }) => {
        const withOwn = stationId !== null && stationId === own.stationId && own.position !== null;
        const below = stationId !== null && bubbleStationIds.includes(stationId);
        const members = playerIds.map((id) => {
          const index = players.findIndex((player) => player.id === id);
          return { id, index, name: players[index]!.name };
        });
        const names = members.map(({ name }) => `${name}さん`).join("、");
        const open = openKey === key;
        const shownAt = withOwn ? own.position : (stationId === null && ridingAt.current.get(playerIds[0]!)) || position;
        return (
          <MapTag key={key} map={map} position={shownAt} below={below} gap={withOwn ? GAP_ABOVE_OWN_PX : GAP_PX}
            onMarkerChange={(marker) => { if (marker) markers.current.set(key, marker); else markers.current.delete(key); }}>
            <button type="button" aria-expanded={open} className={`piece-tag${open ? " piece-tag--open" : ""}${below ? " piece-tag--below" : ""}`}
              aria-label={stationId === null ? `${names}：移動中` : `${names}：${stationName(stationId)}`}
              onClick={(event) => {
                event.stopPropagation(); // Not the station underneath.
                setOpenKey(open ? null : key);
              }}>
              {members.map(({ id, index, name }) => (
                <span key={id} className="piece-tag__player"><PlayerMark index={index} />{open && <span>{name}</span>}</span>
              ))}
            </button>
          </MapTag>
        );
      })}
    </>
  );
}

interface MapTagProps {
  readonly map: MapLibreMap;
  readonly position: Position;
  readonly below: boolean;
  /** Between the spot on the map and the tag. */
  readonly gap: number;
  readonly onMarkerChange: (marker: Marker | null) => void;
  readonly children: ReactNode;
}

function MapTag({ map, position, below, gap, onMarkerChange, children }: MapTagProps): React.JSX.Element {
  const [element] = useState(() => {
    const created = document.createElement("div");
    created.className = "piece-marker";
    return created;
  });
  const marker = useRef<Marker | null>(null);
  const onMarkerChangeRef = useRef(onMarkerChange);
  onMarkerChangeRef.current = onMarkerChange;
  const latest = useRef(position);
  latest.current = position;
  const hadFocus = useRef(false);
  const latestMap = useRef(map);
  latestMap.current = map;
  useLayoutEffect(() => {
    const created = new Marker({ element, anchor: below ? "top" : "bottom", offset: [0, below ? gap : -gap] })
      .setLngLat(latest.current).addTo(map);
    marker.current = created;
    onMarkerChangeRef.current(created);
    if (hadFocus.current) element.querySelector("button")?.focus({ preventScroll: true });
    hadFocus.current = false;
    return () => {
      hadFocus.current = element.contains(document.activeElement);
      created.remove();
      marker.current = null;
      onMarkerChangeRef.current(null);
    };
  }, [map, element, below, gap]);
  // The focus must not fall out of the map with the tag.
  useLayoutEffect(() => () => {
    if (hadFocus.current) latestMap.current.getCanvas().focus({ preventScroll: true });
  }, []);
  const [longitude, latitude] = position;
  useLayoutEffect(() => { marker.current?.setLngLat([longitude, latitude]); }, [longitude, latitude]);
  return createPortal(children, element);
}
