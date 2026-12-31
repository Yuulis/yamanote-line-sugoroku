# マルチプレイのサーバーの公開

ルームのサーバーを公開する手順と、公開したあとの手入れです。仕組みは[マルチプレイのサーバー](multiplayer-server.md)にあります。

## 公開先

| | 確認用 | 本番 |
| --- | --- | --- |
| ブランチ | `develop` | `master` |
| サーバー | `https://yamanote-line-sugoroku-rooms-staging.yuulis.workers.dev` | `https://yamanote-line-sugoroku-rooms.yuulis.workers.dev` |
| 接続できるアプリ | `https://yamanote-line-sugoroku-git-develop-yuulis-projects.vercel.app` | `https://yamanote-line-sugoroku.vercel.app` |
| GitHub の environment | `rooms-staging` | `rooms-production` |

接続できるアプリは、`server/package.json` の `deploy:staging`（確認用）と `server/wrangler.jsonc` の `ALLOWED_ORIGINS`（本番）で決めています。ほかのブランチの確認用ページからはつながりません。

## 公開する

`develop` か `master` にマージすると、`.github/workflows/deploy-rooms.yml` が公開します。動くのは、サーバーに含まれるファイルが変わったときだけです。

公開のあとに、自動で短い確認をします（`npm run test:live`）。ルームを作成し、2人で入り、ゲームを始めて、抜けるところまでです。新しい版が行き渡るまで、25秒おきに最大10回試します。それでも失敗したときも前の版には戻らないので、下の「前の版に戻す」で戻します。

公開すると、つながっている人の接続は一度切れます。アプリが自動でつなぎ直し、ゲームは続きます。ただし、[ルームを続けられなくなる変更](multiplayer-server.md#変更するときの注意)ではルームが閉じます。

手元で `npm run deploy:production` を実行すると、本番に直接公開されます。ふだんは使いません。公開せずに設定だけ確かめるには `npm run deploy:check` を使います。

## 最初に1回だけ行う設定

### 1. Cloudflare の API トークンを作る

1. Cloudflare の画面右上の人のアイコン →「My Profile」→「API Tokens」→「Create Token」を開く。
2. 「Edit Cloudflare Workers」の「Use template」を選ぶ。
3. 「Account Resources」で自分のアカウントを、「Zone Resources」で「All zones from an account」と自分のアカウントを選ぶ。
4. 作成して、表示されたトークンを控える。表示されるのは1回だけ。

### 2. GitHub に登録する

リポジトリの Settings → Environments で `rooms-staging` を開き、「Environment secrets」に次の2つを足します。`rooms-production` にも同じものを足します。

| 名前 | 値 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 作ったトークン |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare の「Workers & Pages」の画面に出る Account ID |

「Environment variables」には次のものが入っています。

| 名前 | 値 |
| --- | --- |
| `ROOM_SERVER_URL` | 上の表の「サーバー」 |
| `APP_ORIGIN` | 上の表の「接続できるアプリ」 |
| `NEW_ROOMS` | ふだんは登録しない。`closed` で新しいルームを止める |

### 3. Vercel にサーバーの場所を登録する

Settings → Environment Variables で `VITE_ROOM_SERVER_URL` を足します。値は確認用のサーバー、対象は Preview のうち `develop` ブランチだけです。登録後のビルドから効きます。

本番（Production）に登録すると、公開中のアプリに「みんなで遊ぶ」が出ます。プライバシーポリシーの更新（[#230](https://github.com/Yuulis/yamanote-line-sugoroku/issues/230)）と試遊（[#231](https://github.com/Yuulis/yamanote-line-sugoroku/issues/231)）が済むまで登録しません。

### 4. 確認用ページをほかの人も開けるようにする

Vercel の確認用ページは、最初はログインした人しか開けません。Settings → Deployment Protection で「Vercel Authentication」を切ります。すべてのブランチの確認用ページが、アドレスを知っている人なら開ける状態になります。

## 新しいルームだけを止める

無料枠を使い切りそうなときや、不具合が見つかったときに使います。遊んでいるルームは、そのまま続けられます。アプリには「いまは新しいルームを作成できません」と出ます。

- **急ぐとき**: Cloudflare の「Workers & Pages」→ 対象のサーバー →「Settings」→「Variables and Secrets」で `NEW_ROOMS` を `closed` に変えて公開する。次の自動公開で元に戻る。
- **しばらく止めるとき**: GitHub の environment に変数 `NEW_ROOMS` を `closed` で足し、Actions の「Deploy room server」を動かし直す。再開するときは変数を消して、もう一度動かす。

「動かし直す」には、最後の実行を開いて「Re-run all jobs」を押します。ワークフローが `master` に入ったあとは「Run workflow」でもできます。

マルチプレイの入口ごと隠すには、Vercel の `VITE_ROOM_SERVER_URL` を消して、アプリを公開し直します。

## 前の版に戻す

- **Cloudflare で戻す**: 対象のサーバー →「Deployments」で、前の版の「Rollback」を選ぶ。
- **GitHub で戻す**: 「Run workflow」でブランチを選び、`action` を `rollback` にする。1つ前の版に戻る。直前に `NEW_ROOMS` だけを変えていると、戻るのはその設定だけなので、Cloudflare で版を選んで戻す。ワークフローが `master` に入ったあとに使える。

切り替えが行き渡るまで、数秒から数十秒は両方の版が答えます。

戻したあとは、原因の変更を取り消す PR も出します。そのままだと、次の公開で同じ版がまた出ます。

アプリも一緒に戻すかどうかは、`PROTOCOL_VERSION`・ルール・`dataVersion` で決めます。どれかが変わっていれば、サーバーとアプリの両方を同じ版に戻します。片方だけでは `version-mismatch` になり、ルームに入れません。

## 使用量とエラーを見る

Cloudflare の「Workers & Pages」で対象のサーバーを開きます。

- **Metrics**: リクエスト数とエラー数。Durable Objects の書き込み行数や稼働時間は「Durable Objects」の画面にある。
- **Issues**: 起きたエラーを種類ごとにまとめたもの。ふだんはここを見る。
- **Observability**: サーバーが出したエラーの記録。7日で消える。エラーがなければ「イベントが見つかりません」と出る。

リクエストごとの記録（`invocation_logs`）は IP アドレスを、処理の記録（`traces`）は地域・端末の種類・ルームコードを含みます。どちらも残さない設定にしていて、プライバシーポリシーにもそれに合わせて書いています。有効にするなら、先にポリシーを直します。

Cloudflare の画面で変えた設定は、次の公開で `server/wrangler.jsonc` の内容に戻ります。残したい設定はファイルに書きます。

無料枠は1日ごとに数え、日本時間の午前9時に戻ります。確認用と本番は同じアカウントなので、合計で数えます。

| 対象 | 1日の上限 |
| --- | --- |
| Workers へのリクエスト | 10万 |
| Durable Objects へのリクエスト | 10万（届いたメッセージは20通で1回） |
| Durable Objects の稼働時間 | 13,000 GB-s |
| 書き込みの行数 | 10万行 |
| 読み取りの行数 | 500万行 |

上限を超えると、料金はかからず、ルームが午前9時まで使えなくなります。アプリには「いまはルームを使えません」などと出ます。1人で遊ぶゲームには影響しません。
