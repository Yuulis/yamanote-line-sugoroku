import { REPOSITORY_URL } from "../game/contactLinks";

export const RELEASES_URL = `${REPOSITORY_URL}/releases`;

/** One published version, told briefly; the full text is on its GitHub release page. */
export interface ReleaseNote {
  readonly version: string;
  /** Day it went public in Japan, YYYY-MM-DD. Null only while the newest version is unreleased. */
  readonly date: string | null;
  readonly title: string;
  /** Whether a game saved in the version before can be resumed; left out when there is nothing to say. */
  readonly savesKept?: boolean;
  readonly items: readonly string[];
}

/** Newest first, from v1.0.0. Every version bump adds an entry (checked by tests/unit/release-notes.test.ts). */
export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: "3.0.0",
    date: null,
    title: "関西と東海道新幹線が加わり、3,253駅・258路線になりました",
    savesKept: false,
    items: [
      "京阪神を走る99路線と、東海道新幹線を加えました。東京から新幹線に乗れば、そのまま関西まで行けます。",
      "目標が3つ増えました。大阪環状線の一周、新快速の全区間踏破、東西の環状線（山手線と大阪環状線）の全区間踏破です。",
      "「みんなで遊ぶ」で、ルームのホストが目標を選べます。山手線一周・大阪環状線一周・新快速の3つです。",
      "関東の1都6県を中心に、36路線を加えました。ゆりかもめ、東京モノレール、都電荒川線、江ノ電、秩父鉄道、箱根登山電車などに乗れます。",
      "途中の駅で終わっていた路線を、本当の終点まで延ばしました。常磐線は仙台まで、水郡線は郡山まで行きます。",
      "大江戸線や武蔵野線など、分かれていた路線を1本にまとめました。枝分かれする路線では、行き先も抽選します。",
      "山手線の全30区間を踏破したあとは、ゆりかもめで新橋に着いても、出目が余っていてもクリアです。",
      "回送列車が、最短の経路を走って戻るようになりました。通った区間は、移動回数と制覇率に数えます。",
      "鉄道会社の目標のターン数の目安を、測り直しました。",
      "自己記録は、新しいルールで数え直します。乗った区間の記録と実績は引き継がれます。区間が増えたので、制覇率の数字はこれまでの半分ほどに下がります。",
    ],
  },
  {
    version: "2.1.0",
    date: "2027-01-01",
    title: "2〜4人で競う「みんなで遊ぶ」が加わりました",
    savesKept: true,
    items: [
      "2〜4人が同じルームに入り、だれが最初に山手線を一周するかを競えます。タイトル画面の「みんなで遊ぶ」でルームを作成し、招待リンクかルームコードを友達に送ります。",
      "全員が同時にサイコロを振ります。振り終わると、駒が一斉に進みます。ほかの人の駒・順位・持っている券も見られます。",
      "通信が切れても、いつでも戻れます。終わったら、同じメンバーでもう一度遊べます。",
      "結果の画像で、出発駅とクリアした駅の名前が重なることがあったのを直しました。",
      "画像を付けて X に投稿するとき、投稿画面を開く前に画像と貼り付け方を見られるようにしました。",
      "隠し実績の条件は、達成するまで見えないようにしました。",
      "プライバシーポリシーを書き直しました。「みんなで遊ぶ」で扱う情報と、アクセス解析の新しい項目、Google シグナルの利用を加えています。",
    ],
  },
  {
    version: "2.0.0",
    date: "2026-12-30",
    title: "9つの鉄道会社の「全区間踏破」と、新しい券が3つ加わりました",
    savesKept: false,
    items: [
      "タイトル画面で目標を選べます。「山手線一周」に、東京メトロや東急など9つの鉄道会社の全区間踏破が加わりました。",
      "鉄道会社の目標は、最後の区間に乗ったその場でクリアです。はじめての挑戦には、短い相鉄か横浜市営地下鉄がおすすめです。",
      "途中のゲームと自己記録は、目標ごとに残ります。",
      "アイテムを拾う確率を、30%から60%に上げました。",
      "「振り直し券」が加わりました。出目を見てから、サイコロを1回だけ振り直せます。",
      "「乗換案内」が加わりました。着いた駅に山手線があれば、次は必ず山手線に乗れます。",
      "「各停券」が加わりました。サイコロを振らずに、次の駅へ1駅だけ進みます。",
      "自己記録は、新しいルールで数え直します。制覇率と実績は引き継がれます。",
      "スマホを横向きにしたとき、捨てるアイテムの候補4枚を1画面で見比べられるようにしました。",
      "この「更新情報」の画面を加えました。",
      "アクセス解析に、選んだ目標と、クリア時の成績の範囲を加えました。",
    ],
  },
  {
    version: "1.1.1",
    date: "2026-12-27",
    title: "クリア画面の表示を直しました",
    savesKept: true,
    items: [
      "小さいスマホのクリア画面で、「もう一度遊ぶ」と「タイトルへ」が画面の外に出ることがあったのを直しました。",
      "クリア画面に、続いているアイテムの効果を出さないようにしました。",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-12-27",
    title: "自己記録・制覇率・実績が残るようになりました",
    savesKept: true,
    items: [
      "タイトル画面に「記録」が加わりました。最短ターン数とクリア回数、乗った区間の割合、23個の実績を見られます。",
      "実績の条件を満たすと、ゲーム中にその場でお知らせします。",
      "記録が残るのは、ゲームをクリアしたときです。遊んでいるブラウザの中だけに保存します。",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-25",
    title: "一般公開",
    items: ["「山手線すごろく 東京近郊版」を正式に公開しました。東京近郊の134路線、1,586駅を収録しています。"],
  },
];

export function releaseUrl(version: string): string {
  return `${RELEASES_URL}/tag/v${version}`;
}

/** "2026-12-27" as 2026年12月27日. */
export function formatReleaseDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${year}年${month}月${day}日`;
}
