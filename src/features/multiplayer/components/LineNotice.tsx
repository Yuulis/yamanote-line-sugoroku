import "./room.css";

/** Says over a running game that answers do not reach the server at the moment. */
export function LineNotice({ reconnecting }: { reconnecting: boolean }): React.JSX.Element {
  return (
    <div className="line-notice" role="status">
      {reconnecting && <p>つなぎ直しています。つながるまで操作できません。</p>}
    </div>
  );
}
