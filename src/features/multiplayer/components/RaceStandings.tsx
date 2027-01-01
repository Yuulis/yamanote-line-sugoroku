import type { RaceResult } from "../raceResult";
import { PlayerMark } from "./PlayerMark";
import "./race.css";

interface RaceStandingsProps {
  readonly result: RaceResult;
  readonly requiredCount: number;
}

/** The final ranking, on the same board as during the race. */
export function RaceStandings({ result: { rows, own, byTransfers, clearedMark }, requiredCount }: RaceStandingsProps): React.JSX.Element {
  return (
    <div className="race-standings">
      <ol className="race-standings__list" aria-label="順位">
        {rows.map((row) => {
          const { playerId, index, name, rank, tied, cleared, gone, coveredSections, transfers } = row;
          return (
            <li key={playerId} className={`race-standings__row${row === own ? " race-standings__row--own" : ""}`}>
              <span className="race-standings__rank"><b>{rank}</b>位{tied && <small>同着</small>}</span>
              <PlayerMark index={index} />
              <span className="race-standings__who">
                <span className="race-standings__name">{name}</span>
                {row === own && <span className="race-standings__own">あなた</span>}
              </span>
              {cleared && <span className="race-standings__lap">{clearedMark}</span>}
              {gone && <span className="race-standings__gone">途中で抜けた</span>}
              <span className="race-standings__count">
                <span className="visually-hidden">踏破した区間</span><b>{coveredSections}</b>/{requiredCount}
              </span>
              <span className="race-standings__transfers">乗換<b>{transfers}</b>回</span>
            </li>
          );
        })}
      </ol>
      {byTransfers && <p className="race-standings__note">踏破した区間が同じときは、乗換の少ない人が上の順位です。</p>}
    </div>
  );
}
