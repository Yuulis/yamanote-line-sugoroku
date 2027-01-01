# 山手線すごろく

[![タイトル画面。東京の路線図の上に、新橋発・新橋着の切符が置かれている](docs/images/title.webp)](https://yamanote-line-sugoroku.vercel.app/)

**▶ いますぐ遊ぶ：<https://yamanote-line-sugoroku.vercel.app/>**

サイコロを振って、実際の地図の上を電車で進むすごろくです。1人でも、友達と2〜4人でも遊べます。
次に乗る路線は、止まった駅での抽選しだい。山手線を一周するつもりが、気づけば横須賀や秩父、ときには大阪にいるかもしれません。
PC でもスマートフォンでも、ブラウザだけで遊べます。無料で、登録もインストールも要りません。

| 寄り道の途中（PC） | あと1駅で山手線（スマートフォン） |
| :---: | :---: |
| <img src="docs/images/play-desktop.webp" alt="南海汐見橋線の木津川に止まり、大阪環状線まであと1駅と表示されているPCの画面" width="560"> | <img src="docs/images/play-phone.webp" alt="西武池袋線の椎名町に止まり、山手線まであと1駅と表示されているスマートフォンの画面" width="200"> |

## 遊び方

1. 新橋から、山手線の外回りで出発します。
2. サイコロを振り、出た目の数だけ駅を進みます。
3. 止まった駅で、次に乗る路線と向きが抽選で決まります。
4. 駅でアイテムを拾うことがあります。乗る路線を選べる券もあれば、遅延や運休もあります。
5. 山手線の全30区間を通って新橋に着けば、クリアです。

途中経過はブラウザに自動で保存され、続きから再開できます。クリアすると、たどった経路を地図で再生したり、画像にして共有したりできます。
クリアを重ねると、自己記録、乗った路線の制覇率、実績がたまっていきます。

「みんなで遊ぶ」でルームを作成して招待リンクを送ると、2〜4人で同時にサイコロを振り、だれが最初にクリアするかを競えます。目標はルームごとに選べます。

目標はタイトル画面で選びます。関西では、大阪環状線の一周と新快速の全区間踏破に挑めます。東西の環状線を両方とも乗りつくす目標や、東京メトロや東急など9つの鉄道会社の全区間踏破もあります。

確率やアイテムの一覧は[くわしい遊び方](docs/manual/tokyo-suburban/rules.md)にあります。

## 収録している路線

関東の1都6県と京阪神を走る JR・私鉄・地下鉄・モノレール・路面電車などを収録しています。65事業者・258路線、3,253駅です。東京と関西は、全駅に止まる東海道新幹線でつながっています。府県の境を越える路線は、終点まで乗れます。
路線の形は、国土交通省の「国土数値情報（鉄道データ）」（2025年度版）から作っています。時刻表や実際の運行状況は反映していません。

## ご意見・不具合の報告

[GitHub Issues](https://github.com/Yuulis/yamanote-line-sugoroku/issues) か、X の [@Yuulis04](https://x.com/Yuulis04) へお寄せください。

## 開発者向け

React、TypeScript、MapLibre GL JS で作った静的サイトです。サーバーを使うのは「みんなで遊ぶ」だけで、Cloudflare Workers と Durable Objects で動かしています。
Node.js 24 と npm があれば動かせます。

```bash
npm ci
npm run dev        # 開発サーバー
npm run typecheck  # 型チェック
npm test           # 単体テスト
npm run build      # 本番ビルド
```

| 知りたいこと | 文書 |
| --- | --- |
| 「みんなで遊ぶ」のサーバー | [マルチプレイのサーバー](docs/manual/development/multiplayer-server.md) |
| E2E テストと CI | [テストと CI](docs/manual/development/testing-and-ci.md) |
| 路線データの生成と検証 | [data/README.md](data/README.md)（英語） |
| いまの実装の範囲と制約 | [実装状況](docs/manual/tokyo-suburban/implementation-status.md) |
| 版ごとの変更 | [Releases](https://github.com/Yuulis/yamanote-line-sugoroku/releases) |
| そのほかの文書 | [文書の一覧](docs/manual/README.md) |

## ライセンスと出典

- ソースコード：[MIT License](LICENSE)
- 鉄道データ（`public/data/`）：「国土数値情報（鉄道データ）」（国土交通省）を加工して作成。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) で提供します。
- 背景地図（上の画像を含む）：[OpenFreeMap](https://openfreemap.org/) © [OpenMapTiles](https://www.openmaptiles.org/)、データは © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors（ODbL）
- ロゴの書体：Zen Maru Gothic（[SIL Open Font License 1.1](brand/OFL.txt)）
- 使用ライブラリ：本番ビルドが `dist/third-party-licenses.txt` に一覧を出力します。ゲームの「クレジット」からも開けます。

個人が作った非公式のファンメイド作品です。鉄道事業者各社および国土交通省とは関係ありません。
