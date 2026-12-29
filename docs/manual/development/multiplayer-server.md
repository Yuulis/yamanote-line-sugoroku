# マルチプレイのサーバー

マルチプレイの部屋を受け持つサーバーの、手元での動かし方と仕組みです。コードは `server/` にあり、Cloudflare Workers と Durable Objects で動きます。

今できるのは、部屋の作成・参加・再接続・開始までです。ターンの進行は [Issue #222](https://github.com/Yuulis/yamanote-line-sugoroku/issues/222)、画面は [#223](https://github.com/Yuulis/yamanote-line-sugoroku/issues/223) と [#224](https://github.com/Yuulis/yamanote-line-sugoroku/issues/224)、公開の手順は [#229](https://github.com/Yuulis/yamanote-line-sugoroku/issues/229) で作ります。

## 手元で動かす

Cloudflare のアカウントは要りません。

```bash
cd server
npm ci              # 初回だけ。アプリ側の npm ci とは別に必要
npm run dev         # http://localhost:8787 で起動
npm run typecheck
npm test            # 実際の Workers の実行環境を手元で起動して確かめる
```

- `npm run dev` は `http://localhost:5173`（`npm run dev` で起動したアプリ）からの接続だけを受け付けます。
- 手元の部屋のデータは `server/.wrangler/` に残ります。消してもかまいません。
- `server/` の依存をルートの `package.json` と分けているのは、公開用のツール（`wrangler`、約230 MB）をアプリのビルドに入れないためです。

## 通信の流れ

| 操作 | 通信 |
| --- | --- |
| 部屋を立てる | `POST /rooms` に版を送ると、部屋コードが返る |
| 参加する | `/rooms/<部屋コード>/ws` に WebSocket でつなぎ、`join` で名前を送る。`joined` で自分の番号と再接続用の鍵が返る |
| 戻る | 同じ URL につなぎ、`resume` で鍵を送る |
| 開始する・抜ける | `start`、`leave` を送る |
| 状況が変わる | 全員に `room`（部屋の様子）が届く |

- メッセージの型と検証関数は `src/features/multiplayer/protocol.ts` にあり、アプリとサーバーの両方が使います。
- 参加を断るときは、`error` を送ってから番号 `4000` で切断します。`4000` で切れたら、自動でつなぎ直してはいけません。
- 名前の間違いと、開始できないときの `error` では切断しません。
- 形式の版（`PROTOCOL_VERSION`）、ルール、`dataVersion` のどれかが違うと、`version-mismatch` を返します。画面では再読み込みを案内します。

## 部屋の決まり

| 項目 | 内容 |
| --- | --- |
| 部屋コード | 6文字。`0`・`O`・`1`・`I` と母音は使わない |
| 名前 | 1〜12文字。同じ名前も使える |
| 部屋を立てた人の役割 | 接続中の人のうち、最初に入った人が持つ |
| 切断した人 | 席は残る。満員のときに新しい人が来たら、切断中の人のうち最後に入った人の席を譲る |
| 開始 | 接続中の人が2人以上。切断中の人は席を失う |
| 同じ席への2つ目の接続 | 新しいほうを使い、古いほうを切る |
| 部屋の削除 | 最後の人が抜けたらすぐ。全員が切断したら15〜30分後。人がいても作成から6時間後 |

## 上限

| 対象 | 上限 |
| --- | --- |
| 部屋の作成 | 1つの IP アドレスから1分に3回 |
| 接続 | 1つの IP アドレスから1分に30回 |
| メッセージ | 1つの接続から10秒に20通、1通2048文字 |
| 参加前の接続 | 1つの部屋に8本。超えると古いものから切る |

IP アドレスごとの上限は、`wrangler.jsonc` の `ratelimits` で決めています。接続先の Cloudflare の拠点ごとに数えるため、おおよその値です。

## 変更するときの注意

- 部屋のオブジェクトは、メッセージがない間は休止してメモリを失います。あとで使う値は、保存するか接続に付けます。
- `setTimeout` と `setInterval` は休止を妨げ、無料枠を消費するので使いません。時間の管理には Alarm を使います。Alarm は1つの部屋に1つだけです。
- 無料枠でいちばん厳しいのは、書き込みの行数（1日10万行）です。保存と Alarm の設定は、それぞれ1行に数えます。
- 保存する形を変えたら `ROOM_SCHEMA` を、メッセージの形を変えたら `PROTOCOL_VERSION` を上げます。
- 保存の形、形式の版、ルール、`dataVersion` のどれかが変わった版を公開すると、それまでの部屋は続けられなくなります。
