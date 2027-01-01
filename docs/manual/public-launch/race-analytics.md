# みんなで遊んだ記録を GA4 で見る

「みんなで遊ぶ」が、どこでつまずき、どこまで遊ばれているかを見るための設定と手順です。1人プレイのイベント（`game_start` など）とは別の名前なので、混ざりません。名前とルームコードは送りません。

## 送っている値

| イベント | いつ | 送る人 | 項目 |
|---|---|---|---|
| `room_join` | ルームに入れたとき、または入れなかったとき | 本人 | `way`、`join_result` |
| `room_abandon` | 一度もゲームを始めずに、最後の1人がルームを抜けたとき | 最後の1人 | `players`（同時にいた最大の人数） |
| `race_start` | ゲームが始まったとき | ホスト | `goal`、`players`、`rematch` |
| `race_end` | 結果が出たとき | ホスト | `goal`、`players`、`end`、`turns_range`、`minutes_range`、`timeouts`、`reconnects` |
| `race_leave` | ゲームの途中で抜けたとき | 本人 | `goal`、`players`、`turns_range` |

ゲームの件数が人数分に増えないように、開始と終了はホストの端末だけが送ります。

| 項目 | 値 |
|---|---|
| `way` | `create`（ルームを作成した）、`code`（コードを入力）、`link`（招待リンク） |
| `join_result` | `success`、または入れなかった理由。`room-full`（満員）、`room-not-found`（ルームがない）、`already-started`（出発済み）、`version-mismatch`（版が違う）、`unreachable`（つながらない）など |
| `goal` | 目標の id。`yamanote-loop`（山手線一周）、`osaka-loop`（大阪環状線一周）、`special-rapid`（新快速）。v2.1.0 は送らないので、付いていない記録はすべて山手線一周 |
| `players` | 人数 |
| `rematch` | 同じルームでの2回目以降なら `yes` |
| `end` | `cleared`（誰かがクリアした）、`cleared_alone`（ほかの人が抜けた後にクリアした）、`stopped`（1人になって終わらせた） |
| `turns_range` | ターン数の範囲（10刻み）。`race_leave` では抜けたターン |
| `minutes_range` | かかった時間の範囲（分、5刻み）。例 `0010-0014` |
| `timeouts`、`reconnects` | ホストの時間切れと再接続の回数。`0`、`1-2`、`3-5`、`6+` |

## 最初に1回だけ行う設定

公開したらすぐに、「管理 → データの表示 → カスタム定義」で、カスタムディメンション `way`、`join_result`、`players`、`rematch`、`end`、`minutes_range`、`timeouts`、`reconnects` を登録します（範囲は「イベント」）。`goal` と `turns_range` は[クリア成績](clear-analytics.md)と共通です。登録前のデータには反映されません。

## 見方

「探索 → 空白 → 自由形式」で、フィルタ「イベント名」を1つに絞り、行に項目、値に「イベント数」を入れます。

| 知りたいこと | イベント | 行 |
|---|---|---|
| 招待でどこにつまずくか | `room_join` | `way` と `join_result` |
| 相手が集まったか | `room_abandon` | `players` |
| 何人で遊ぶか、続けて遊ぶか | `race_start` | `players`、`rematch` |
| どの目標が選ばれるか | `race_start` | `goal` |
| 長すぎないか | `race_end` | `minutes_range`、`turns_range` |
| どこで抜けるか | `race_leave` | `turns_range` |
| 制限時間や通信に無理がないか | `race_end` | `timeouts`、`reconnects` |

## 読むときの注意

- 画面を閉じただけの人は、`room_abandon` と `race_leave` に入りません。始まらなかったルームの総数は、`room_join`（`way` が `create`、`join_result` が `success`）から `race_start`（`rematch` が `no`）を引いて見積もります。
- `room_join` は試した回数です。満員のルームに3回試すと3件になります。席に戻るときは数えません。
- ホストがゲームの途中で再読み込みすると、時間・時間切れ・再接続は分からないため、`race_end` にこの3つが付きません（GA4 では `(not set)`）。途中でホストが変わっても、新しいホストが最初からいれば付きます。
- ホストが計測を無効にしているゲームは、開始も終了も数えません。
