# マルチプレイのアプリ側

アプリが部屋のサーバーとつながり、サーバーの結果を1人プレイと同じ画面で見せる仕組みです。サーバー側は[マルチプレイのサーバー](multiplayer-server.md)にあります。

**まだ画面からは遊べません。** 部屋の画面は [#224](https://github.com/Yuulis/yamanote-line-sugoroku/issues/224)、ほかの人の駒は [#225](https://github.com/Yuulis/yamanote-line-sugoroku/issues/225)、順位と残り時間は [#226](https://github.com/Yuulis/yamanote-line-sugoroku/issues/226) で作ります。

## 1人プレイとの分かれ目

プレイ中の画面は `GamePlay`（`src/features/game/gamePlay.ts`）だけを見て動きます。結果の出どころは2つあります。

| | 1人プレイ | マルチプレイ |
| --- | --- | --- |
| `GamePlay` を作る場所 | `src/features/game/useGameApp.ts` | `src/features/multiplayer/useRoom.ts` |
| 結果を決める場所 | 端末内のエンジン | サーバー |
| サイコロの演出が始まるとき | ボタンを押したとき | 結果が届いたとき（`startedTurn` が変わったとき） |
| localStorage | ゲームを保存する | 席に戻るための鍵だけを置く |

画面は `src/app/usePlayScreen.ts`（演出と通知の組み立て）と `src/app/PlayScreen.tsx`（表示）です。

## 読み込み

- アプリの本体から直接読み込んでよいのは `src/features/multiplayer/loadMultiplayer.ts` だけです。残りは `loadMultiplayer()` を呼んだときに読み込みます。`tests/unit/multiplayer-loading.test.ts` が確かめます。
- サーバーの場所は、ビルド時の環境変数 `VITE_ROOM_SERVER_URL` で渡します（手元では `http://localhost:8787`）。ないときは `roomServerUrl()` が `null` を返します。その場合はマルチプレイの入口を出しません。

## 接続（`roomConnection.ts`）

| 状況 | 動き |
| --- | --- |
| 切れた | 0.5秒から最大15秒まで間隔を延ばしながら、鍵で同じ席に戻る |
| 切れたことに気づけない | 20秒ごとに `ping` を送り、8秒以内に `pong` がなければ切れたとみなす。サーバーは部屋を起こさずに自動で返す |
| 画面に戻った、通信が戻った | 待たずにすぐ確かめる |
| 番号 `4000` で切られた | つなぎ直さず、理由を画面に返す。接続が多すぎると断られたときだけは、1分以上待ってから席に戻る |
| ゲームの途中で抜けた | アプリ側は抜けて鍵を消す。サーバーは席を残し、切断中の人として進める（扱いは [#228](https://github.com/Yuulis/yamanote-line-sugoroku/issues/228) で決める） |
| 最初の参加で失敗した | つなぎ直さない。席が2つになるおそれがあるため |

席の鍵は `yamanote-line-sugoroku:room:v1` に置きます。抜けたとき、部屋が終わったとき、席がなくなっていたときに消します。抜けたタブより後に別のタブが同じ席に戻っていたら、鍵は残します。

## サーバーの結果を画面の形にする（`serverGame.ts`）

- サーバーは乱数を送らないので、端末でエンジンを進めることはできません。届いた移動の記録を、同じエンジンの移動処理でたどって演出用のイベントを作ります。
- `step` が届いたら、まず移動前の状態を1回描いてから進めます。サイコロの演出が、移動前の画面から始まるためです。
- 演出の途中で自分の次の結果が届いたら、残りの演出を飛ばします。ほかの人が券を捨てただけの `step` なら、演出が終わるまで待ってから反映します。
- `game` が届いたら新しい入場として扱い、見逃した移動は再生しません。
- 待っている間の `SessionPhase` は `waiting` です。1人プレイでは使いません。

`server/test/serverGame.test.ts` が、サーバーと端末の状態がすべてのメッセージのあとで一致することを確かめます。
