# テストと CI

手元でのテストの動かし方と、GitHub Actions で動くチェックの説明です。

## 手元で動かすチェック

| 対象 | コマンド |
| --- | --- |
| 型チェック | `npm run typecheck` |
| 単体テスト（Vitest） | `npm test` |
| 本番ビルド | `npm run build` |
| E2E テスト（Playwright） | `npm run test:e2e` |
| 本物のルームのサーバーを使う E2E | `npm run test:e2e:rooms`（初回は `server/` で `npm ci`） |
| マルチプレイのサーバー | `server/` で `npm run typecheck` と `npm test`（[説明](multiplayer-server.md)）。アプリ側の接続コードも、ここで実際のサーバーにつないで確かめる |
| ゲームバランスのシミュレーション | `npm run sim`（[説明](../../../tests/simulation/README.md)） |
| データ生成側の lint と format | `uv run ruff check . && uv run ruff format --check .` |
| データ生成側の型チェック | `uv run ty check scripts/` |
| データ生成側のテスト | `uv run pytest -q` |
| 配布データの検証 | `uv run python -m scripts.data_pipeline.validate` |

データ生成側のコマンドを使う前に、`uv sync --locked` を実行します。

## E2E テスト（Playwright）

本番と同じ形でビルドしたものを `vite preview` で配信し、ブラウザから操作して確かめます。

```bash
npm run test:e2e:install  # 初回だけ：Chromium と Firefox を取得
npm run test:e2e          # ビルド → 配信 → 全テスト
npx playwright test --project=desktop-chromium                            # 1つのブラウザだけ
npx playwright test tests/e2e/items.spec.ts --project=desktop-chromium    # 1つのファイルだけ
npx playwright test --project=desktop-chromium --grep @layout             # レイアウト関係だけ
```

### 対象のブラウザ

| project | 内容 |
| --- | --- |
| `desktop-chromium` | PC 幅。全テスト |
| `phone-chromium` | スマートフォン幅とタッチ操作。`@layout` のテストだけ |
| `desktop-firefox` | PC 幅。全テスト |
| `desktop-webkit` | PC 幅。全テスト。CI では自動で有効になる |

- 画面幅、タッチ、配置に結果が左右されるテストには `test("…", { tag: "@layout" }, …)` を付けます。迷うものには付けます。
- WebKit を手元で動かすには、`sudo npx playwright install-deps` を実行してから `E2E_WEBKIT=1` を付けます。

### 本物のルームのサーバーを使うテスト

`npm run test:e2e:rooms` は、アプリとルームのサーバーを手元で起動し、2つのブラウザで招待から結果まで遊びます。設定は `playwright.rooms.config.ts`、テストは `tests/e2e-rooms/` です。

- 確かめるのは、アプリとサーバーがかみ合うことだけです。画面の見た目や珍しい場面は、サーバーをテストの中で動かす `tests/e2e/` で確かめます。
- サイコロの目は毎回変わります。所要時間は20秒ほどで、券の選択が時間切れになるのを待つと1分を超えます。
- `npm run test:e2e` と同じポートを使うので、同時には動かせません。ルームの作成は1分に3回までなので、続けて何度も動かすと失敗します。

### 知っておくとよいこと

- 背景地図（スタイル・タイル・フォント）はテスト用の応答に差し替えています。インターネット接続は要りません。差し替えの対象にない外部通信があると、テストは失敗します。
- タイトルの「みんなで遊ぶ」は、ルームのサーバーを指定したビルドにだけ出ます。テスト用のビルドには架空のサーバーを指定しているので、どのテストのタイトルにも出ます。
- テスト用のビルドは `node_modules/.cache/sugoroku-e2e-dist/` に出力します。地図の状態を読むための `src/features/map/e2eHook.ts` はこのビルドでだけ有効で、`dist/` には入りません。
- 配信の URL は既定で `[::1]:4319` です。WSL2 では `127.0.0.1` の空きポートの確認に約2分かかるためです。IPv6 が使えない環境では `E2E_HOST=127.0.0.1` を付けます。
- 手元の並列数は2です。地図の描画が重く、メモリ7 GB の WSL2 で4に上げると時間切れやブラウザの終了が起きました。
- WSL2 の Firefox が `AllowWebgl2:false` で失敗するときは、`env -u WAYLAND_DISPLAY npx playwright test` で実行します。

## CI（GitHub Actions）

設定は `.github/workflows/ci.yml` にあります。すべてのブランチへの push、`develop`・`master` 向けの PR、手動実行で動きます。
アプリのデプロイは Vercel の Git 連携が行い、CI は品質の確認だけを受け持ちます。マルチプレイのサーバーは、別のワークフロー `deploy-rooms.yml` が[公開します](multiplayer-operation.md)。

| チェック名 | 内容 |
| --- | --- |
| Frontend | 型チェック、単体テスト、本番ビルド。本番の JS にテスト用のフック（`__sugorokuE2E`）がないことも確かめる |
| E2E leg (room server) | 本物のルームのサーバーを起動し、2つのブラウザで招待から結果まで遊ぶ（`desktop-chromium` だけ）。「E2E (Playwright)」に含まれる |
| Room server | `server/` の型チェックとテスト、公開する設定の確認（公開はしない） |
| Data pipeline | ruff、ty、pytest、配布データの検証 |
| E2E (Playwright) | 4つの project すべて。`develop`・`master` へのマージに必要 |
| E2E quick (desktop-chromium) | 作業ブランチへの push だけで動く簡易版 |

- E2E の範囲は、作業ブランチへの push では `desktop-chromium` だけです。PR、`develop`・`master` への push、手動実行ではすべての project を動かします。
- PR を作る前に全ブラウザで確かめるには、`gh workflow run CI --ref <branch>` で手動実行します。
- 文書だけの変更では、分岐元のコミットで E2E が成功していれば E2E を省きます。
- 国土数値情報の生データは git に入れていないため、それを使うテストは CI では省かれます。
- E2E は CI でだけ1回やり直します。やり直して通ったテストは flaky と表示されるので、原因を調べます。
- E2E が失敗したら、実行画面の Artifacts にある `playwright-artifacts-…` を7日以内にダウンロードします。`npx playwright show-report playwright-report` で開けます。
