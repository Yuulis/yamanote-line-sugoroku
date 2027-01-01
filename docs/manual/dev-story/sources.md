# 開発記録の索引

v1.0.0 の公開後に、開発の裏側を記事に書くための索引です。何がいつ起きたか、その元資料がどこにあるかをまとめています。

作成日：2026-12-24。

## 元資料の読み方

終わった作業の計画、作業指示、引き継ぎ、調査メモ、レビューは、2026-12-24 の整理でリポジトリから外しました。
外す直前の状態に、タグ `archive/dev-docs-2026-12-24` を付けてあります。

- GitHub で見る：[タグの時点の `.claude/docs/`](https://github.com/Yuulis/yamanote-line-sugoroku/tree/archive/dev-docs-2026-12-24/.claude/docs)
- v2.0.0 の計画（アイテムの見直し、鉄道会社の目標、1路線版の検討）は、タグ `v2.0.0` の `.claude/docs/plans/` と `.claude/docs/research/` にあります
- 1つだけ手元で読む：`git show archive/dev-docs-2026-12-24:<パス>`
- まとめて手元に取り出す：`git worktree add ../yamanote-archive archive/dev-docs-2026-12-24`

この文書で「（タグ）」と書いたパスは、このタグの中にあります。書いていないものは、いまのリポジトリにあります。

| 種類 | 場所 |
| --- | --- |
| 決めたことと、その理由・退けた案（日付順） | `.claude/docs/DESIGN.md` の Key Decisions |
| 各工程の計画・作業指示・引き継ぎ | `.claude/docs/plans/`（タグ） |
| 調査・計測・原因の分析 | `.claude/docs/research/`（タグ。データ生成の根拠はいまのリポジトリにも残る） |
| レビューの記録 | `.claude/docs/reviews/`（タグ） |
| 最初の仕様書 | `railway_sugoroku_mvp_spec.md`（タグ） |
| 旧版（23区版・1都3県版）の遊び方 | `docs/manual/jr-east-tokyo/`、`docs/manual/jr-east-capital-region/`（タグ） |
| 版ごとの変更と公開後の確認 | `docs/manual/public-launch/release-notes-*.md`、タグの時点の `docs/manual/public-launch/status.md` |
| 要望と議論の経緯 | GitHub の Issue と PR |

## 時系列

| 日付 | できごと |
| --- | --- |
| 2026-10-11 | 開発開始。同じ日に、山手線30駅だけの最初の版（MVP）を `master` に入れる |
| 2026-10-12 | 東京23区版。5系統・67駅。止まった駅で次の路線を抽選する仕組みが入る（PR #4） |
| 2026-10-15 | JR東日本 1都3県版。40系統・472駅（PR #26） |
| 2026-10-19 | 東京近郊版。私鉄と地下鉄を加え、135系統・1,586駅になる（PR #29） |
| 2026-10-22 | v0.9.0。ロゴ、クレジット、アクセス解析、結果の共有 |
| 2026-10-27 | v0.10.0。アイテム制 |
| 2026-11-03 | v0.11.0。画面をゲームらしく刷新 |
| 2026-11-07 | v0.12.0。サイコロ・到着・抽選・アイテムの演出 |
| 2026-11-10 | v0.13.0〜v0.13.1。テンポの設定、「おまかせで進む」、文字の折り返し |
| 2026-11-12 | v0.14.0。地図での進行方向と行き先の案内 |
| 2026-11-15〜19 | v0.15.0〜v0.17.0。前のターンの表示、進み具合、「遊び方」 |
| 2026-11-20〜22 | v0.17.1〜v0.18.1。抽選の着地位置の修正、初回の案内、読み上げの修正。「おまかせで進む」を廃止 |
| 2026-11-24〜26 | v0.19.0〜v0.21.0。経路の再生と画像の共有、抽選の順番、出目調整券 ±2・±3 |
| 2026-11-28〜12-02 | v0.22.0〜v0.24.0。地図の見やすさ、読み込みの信頼性、スマートフォンの配置 |
| 2026-12-18 | v0.25.0。赤丸を追いかけるカメラ |
| 2026-12-24 | v0.26.0〜v0.28.0。見た目の刷新、背景地図の配色、クリア画面と共有画像 |

過去の版の画面写真は残していません。必要になったら、版のタグ（`v0.10.0` 以降）を取り出してビルドし、撮り直します。
それより前の版は、上の表の PR のマージコミットから取り出せます。

## 題材の候補と元資料

### 路線データを作る

- 「山手線」という名前の線路だけでは一周できない。国の鉄道データでは、田端から品川までの東側が東北線と東海道線に分かれている。
  `.claude/docs/research/m0-data-spike.md`
- 駅の同一性をどう決めるか（公式の乗換案内と、600 m 以内の駅の組）。`.claude/docs/research/tokyo-suburban-r2.md`
- 5系統から135系統へ広げた工程。`.claude/docs/plans/tokyo-suburban-network-handoff.md`、`data/README.md`

### 路線を増やすと、ゲームが終わらなくなる

シミュレーションの中央値（クリアまでのターン数）が、そのまま話の軸になります。条件が違う値どうしは、直接は比べられません。

| 条件 | 中央値 |
| --- | ---: |
| 山手線だけ | 9 |
| 23区版（均等な抽選） | 52 |
| 1都3県版で、23区版と同じルールのまま | 572 |
| 東京近郊版の路線網で、均等な抽選、アイテムなし | 1,626 |
| 東京近郊版。山手線を2/3、近づく向きを2倍に重み付け | 55 |
| アイテム制（山手線1/2、近づく向き3:2）。目的に沿ってアイテムを使う方針 | 65 |
| 同上。アイテムを無作為に使う方針 | 109 |

- 23区版：`.claude/docs/research/jr-east-tokyo-expansion-design.md`（タグ）
- 1都3県版：`.claude/docs/research/jr-east-capital-region-expansion-design.md`（タグ）
- 東京近郊版とアイテム制：`.claude/docs/research/tokyo-suburban-r2.md`、`.claude/docs/research/item-system-simulation.md`
- アイテム制の値は v0.21.0 のルールのものです。v0.28.0 で運休のルールが変わったあとの、5,000ゲームでの測り直しはしていません。

### 抽選を気持ちよく見せる

- 結果を先に確定して保存し、演出はそれを見せるだけにする設計。`.claude/docs/plans/ui-pop-turn-moments-architecture.md`（タグ）
- パタパタ表示の着地が Safari で数 px ずれた原因。`.claude/docs/research/issue95-lottery-landing-root-cause.md`（タグ）
- 画面の見直しの出発点。`.claude/docs/research/ui-pop-overhaul-audit.md`（タグ）

### 地図を速く、見やすくする

- 地図に路線が出るまでの時間を、計測環境の PC 幅で 2,016 ms から 547 ms に縮めた。`.claude/docs/research/c1-map-performance-baseline.md`（タグ）
- 並走する路線を並べて描く方法と、その負荷。`.claude/docs/plans/map-readability-plan.md`（タグ）、`.claude/docs/plans/map-readability-perf.md`
- 色覚特性による路線色の見え方。`docs/manual/map-readability/colour-vision.md`

### 公式の表示と間違われないようにする

- 路線記号を独自の形のバッジにした理由。`.claude/docs/research/official-line-symbols-usage.md`、`.claude/docs/research/line-badge-codes.md`
- 名称とマークの確認。`.claude/docs/research/launch-name-mark-check.md`

### 地図を使うゲームを自動でテストする

- CI の Firefox だけ全滅した原因（画面のない環境での WebGL2）。`.claude/docs/research/ci-firefox-failure.md`（タグ）
- WebKit だけターンが進まないように見えた原因（テスト側の時計の進め方）。`.claude/docs/research/troubleshoot-webkit-first-turn-notice-turn-stall-context.md`（タグ）
- CI の時間短縮。`.claude/docs/research/c2-ci-speedup-analysis.md`、`.claude/docs/plans/ci-e2e-scope-handoff.md`（どちらもタグ）
- 増えすぎたテストの見直し。`.claude/docs/reviews/issue102-test-prune-inventory.md`（タグ）

### AI と進めた開発

- 役割の分担と、任せた結果の確かめ方。`AGENTS.md`、`.claude/rules/`
- 実際の作業指示。`.claude/docs/plans/*-prompts.md`（タグ）
- 工程ごとの引き継ぎと、手戻りの記録。`.claude/docs/plans/*-handoff.md`（タグ）
- 12月18日より前の Codex との対話記録は、手元から削除済みです。上の作業指示と引き継ぎが、残っている記録です。
