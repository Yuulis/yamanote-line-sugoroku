import { contrastRatio, parseHexColor } from "./uiContrast";
import type { PresentationResolver } from "./presentationResolver";

export interface LineBadgeModel {
  groupId: string;
  code: string | null;
  color: string | null;
  name: string;
  textColor: "#000000" | "#ffffff" | null;
}

export const LINE_BADGE_CODES: Readonly<Record<string, string>> = {
  // 東日本旅客鉄道: https://www.jreast.co.jp/press/2016/20160402.pdf
  "jr-yamanote": "JY",
  "jr-keihin-tohoku": "JK",
  "jr-chuo-sobu-local": "JB",
  "jr-chuo-rapid": "JC",
  // jr-chuo-main: Multi-code. The service runs Takao–Shiojiri (and by way of Tatsuno): Takao–Ōtsuki is JC (JC24–32), Hatsukari–Shiojiri is CO (CO33–61). Tokyo-side JC chosen; CO noted.
  "jr-chuo-main": "JC",
  "jr-ome": "JC",
  "jr-itsukaichi": "JC",
  // jr-saikyo: Partial. Ōsaki–Ōmiya is JA (JA08–26); the service continues on the Kawagoe Line Nisshin–Kawagoe, which has no JA numbers.
  "jr-saikyo": "JA",
  // jr-sotetsu-direct: Multi-code. Service Shinjuku–Hazawa yokohama-kokudai: JA north of Ōsaki, JS Ōsaki–Musashi-Kosugi; Hazawa yokohama-kokudai carries only Sotetsu SO51. Tokyo-side JA chosen. The JA/JS split for through trains is stated by Wikipedia; the codes themselves are in the JR 2016 release.
  "jr-sotetsu-direct": "JA",
  // jr-keiyo: Partial. Tokyo–Chiba-minato is JE (JE01–17); the service terminus Soga is not JE-numbered.
  "jr-keiyo": "JE",
  // jr-musashino: Partial. The trains that go on to the Keiyō Line leave JM at Nishi-Funabashi (JM10); Ichikawa-shiohama is JE09 and Minami-Funabashi JE11.
  "jr-musashino": "JM",
  "jr-nambu": "JN",
  "jr-tsurumi": "JI",
  "jr-yokohama": "JH",
  "jr-tokaido": "JT",
  "jr-yokosuka": "JO",
  "jr-sobu-rapid": "JO",
  // jr-utsunomiya: Partial. JU covers Tokyo–Ōmiya only (JU01–07); Toro–Kuroiso has no JU numbers.
  "jr-utsunomiya": "JU",
  // jr-takasaki: Partial. JU covers Tokyo–Ōmiya only; Miyahara–Takasaki has no JU numbers. No separate Takasaki code exists.
  "jr-takasaki": "JU",
  // jr-shonan-shinjuku-local: Partial. Zushi–Ōmiya is JS (JS06–24); the Toro–Utsunomiya part of the service has no JS numbers.
  "jr-shonan-shinjuku-local": "JS",
  // jr-shonan-shinjuku-rapid-takasaki: Partial / multi-code. Service Takasaki–Odawara: Ōfuna–Ōmiya is JS, Ōfuna–Odawara stations are JT, north of Ōmiya is unnumbered. Central-Tokyo JS chosen.
  "jr-shonan-shinjuku-rapid-takasaki": "JS",
  // jr-joban-rapid: Partial. Service Shinagawa–Sendai: Ueno–Toride is JJ (JJ01–10); north of Toride is unnumbered; Shinagawa–Ueno stations carry JT/JU. JJ is the line's own code.
  "jr-joban-rapid": "JJ",
  "jr-joban-local": "JL",
  // jr-narita: Partial. Sakura–Narita–Narita Airport is JO (JO33–37); Narita–Matsugishi and Abiko–Narita are unnumbered.
  "jr-narita": "JO",
  // jr-sobu-main: Partial. Chiba–Sakura is JO (JO28–33); Minami-Shisui–Chōshi is unnumbered.
  "jr-sobu-main": "JO",
  "jr-ito": "JT",
  "jr-shinonoi": "SN",
  "jr-shinetsu-nagano": "SE",
  // 東海旅客鉄道: https://jr-central.co.jp/news/release/_pdf/000035928.pdf
  "jr-gotemba": "CB",
  // 東京地下鉄: https://www.tokyometro.jp/support/trademark/pdf/guideline.pdf
  "metro-ginza": "G",
  "metro-marunouchi": "M",
  "metro-hibiya": "H",
  "metro-tozai": "T",
  "metro-chiyoda": "C",
  "metro-yurakucho": "Y",
  "metro-hanzomon": "Z",
  "metro-namboku": "N",
  "metro-fukutoshin": "F",
  // 東京都交通局: https://www.kotsu.metro.tokyo.jp/subway/stations/
  "toei-asakusa": "A",
  "toei-mita": "I",
  "toei-shinjuku": "S",
  "toei-oedo": "E",
  // 横浜市交通局: https://navi.hamabus.city.yokohama.lg.jp/koutuu/pc/map/Top
  "yokohama-blue": "B",
  "yokohama-green": "G",
  // 東武鉄道: https://www.railforum.jp/ftrain/public/dl/opencontents/imagedata/tobu_120209_1.pdf
  // tobu-isesaki: Multi-code. Asakusa/Oshiage–Tōbu-dōbutsu-kōen is TS (TS01–30), Wado–Isesaki is TI (TI01–25). Tokyo-side TS chosen.
  "tobu-isesaki": "TS",
  "tobu-nikko": "TN",
  "tobu-kinugawa": "TN",
  "tobu-utsunomiya": "TN",
  "tobu-sano": "TI",
  "tobu-kiryu": "TI",
  "tobu-koizumi": "TI",
  "tobu-kameido": "TS",
  "tobu-daishi": "TS",
  "tobu-urban-park": "TD",
  "tobu-tojo": "TJ",
  "tobu-ogose": "TJ",
  // 西武鉄道: https://www.seiburailway.jp/railway/station/
  "seibu-ikebukuro": "SI",
  "seibu-chichibu": "SI",
  "seibu-yurakucho": "SI",
  "seibu-toshima": "SI",
  "seibu-sayama": "SI",
  "seibu-yamaguchi": "SY",
  "seibu-shinjuku": "SS",
  "seibu-haijima": "SS",
  "seibu-tamako": "ST",
  "seibu-kokubunji": "SK",
  "seibu-seibuen": "SK",
  "seibu-tamagawa": "SW",
  // 京成電鉄: https://www.keisei.co.jp/keisei/kouhou/news/22-034.pdf
  "keisei-main": "KS",
  "keisei-oshiage": "KS",
  "keisei-kanamachi": "KS",
  "keisei-chiba": "KS",
  "keisei-chihara": "KS",
  "keisei-higashi-narita": "KS",
  "keisei-matsudo": "KS",
  "keisei-narita-airport-access": "KS",
  // 首都圏新都市鉄道: https://www.mir.co.jp/route_map/akihabara/
  "tx": "TX",
  // 京浜急行電鉄: https://www.keikyu.co.jp/ride/kakueki/
  "keikyu-main": "KK",
  "keikyu-airport": "KK",
  "keikyu-daishi": "KK",
  "keikyu-zushi": "KK",
  "keikyu-kurihama": "KK",
  // 京王電鉄: https://www.keio.co.jp/global/howto/railwaymap/
  "keio-main": "KO",
  "keio-sagamihara": "KO",
  "keio-takao": "KO",
  "keio-keibajo": "KO",
  "keio-dobutsuen": "KO",
  "keio-inokashira": "IN",
  // 小田急電鉄: https://www.odakyu.jp/program/info/data.info/8052_1284200_.pdf
  "odakyu-odawara": "OH",
  "odakyu-enoshima": "OE",
  "odakyu-tama": "OT",
  // 東急電鉄: https://www.tokyu.co.jp/image/news/pdf/120126-1.pdf
  "tokyu-toyoko": "TY",
  "tokyu-meguro": "MG",
  "tokyu-shin-yokohama": "SH",
  "tokyu-den-en-toshi": "DT",
  "tokyu-oimachi": "OM",
  "tokyu-ikegami": "IK",
  "tokyu-tamagawa": "TM",
  "tokyu-setagaya": "SG",
  "tokyu-kodomonokuni": "KD",
  // 相模鉄道: https://www.sotetsu.co.jp/news_release/pdf/140225_01.pdf
  "sotetsu-main": "SO",
  "sotetsu-izumino": "SO",
  "sotetsu-shin-yokohama": "SO",
  // 横浜高速鉄道: https://www.mm21railway.co.jp/global/english/info/pdf/map.pdf?202403=
  "mm-minatomirai": "MM",
  // 北総鉄道: https://www.hokuso-railway.co.jp/railway/station/
  "hokuso-main": "HS",
  // The lines added in v3.0.0 (Issue #261), read from the station numbers in the station table of each line's article
  // on https://ja.wikipedia.org/wiki/ (the article is named in data/overrides/services/<id>/stops.csv).
  yurikamome: "U",
  "nippori-toneri": "NT",
  "toden-arakawa": "SA",
  "new-shuttle": "NS",
  "tokyo-monorail": "MO",
  "tama-monorail": "TT",
  "chiba-monorail": "CM",
  "shonan-monorail": "SMR",
  rinkai: "R",
  "toyo-rapid": "TR",
  "saitama-rapid": "SR",
  enoden: "EN",
  // shibayama: Multi-code. Shibayama-Chiyoda is SR01; Higashi-Narita carries the Keisei number KS44.
  shibayama: "SR",
  ryutetsu: "RN",
  "choshi-dentetsu": "CD",
  watarase: "WK",
  "chichibu-railway": "CR",
  "hakone-tozan": "OH",
  "hakone-tozan-cable": "OH",
  daiyuzan: "ID",
  // Kansai (Issue #238), read the same way from the station tables. JR West writes the numbers with the prefix "JR-".
  "jrw-osaka-loop": "O",
  // The A numbers run from A01 (Tsuruga) to A85 (Himeji). Trains show the letter beyond Himeji too (jrw-sanyo,
  // jrw-ako), where the stations have no numbers.
  "jrw-hokuriku": "A",
  "jrw-kyoto-kobe": "A",
  "jrw-sanyo": "A",
  "jrw-ako": "A",
  "jrw-special-rapid": "A",
  "jrw-kosei": "B",
  "jrw-gakkentoshi": "H",
  // jrw-takarazuka: Partial. Sasayamaguchi (G69) is the last numbered station on the way to Fukuchiyama.
  "jrw-takarazuka": "G",
  "jrw-nara": "D",
  "jrw-sagano": "E",
  "jrw-yamatoji": "Q",
  "jrw-hanwa": "R",
  "jrw-hagoromo": "R",
  "jrw-kansai-airport": "S",
  "jrw-osaka-higashi": "F",
  "jrw-yumesaki": "P",
  // These three have a letter for the line, but no station numbers.
  "jrw-wakayama": "T",
  "jrw-manyo": "U",
  "jrw-kakogawa": "I",
  "osaka-midosuji": "M",
  "osaka-tanimachi": "T",
  "osaka-yotsubashi": "Y",
  "osaka-chuo": "C",
  "osaka-sennichimae": "S",
  "osaka-sakaisuji": "K",
  "osaka-nagahori": "N",
  "osaka-imazatosuji": "I",
  // hankyu-kobe: Partial. Kosoku-Kobe and Shinkaichi carry the Hanshin numbers HS35 and HS36.
  "hankyu-kobe": "HK",
  "hankyu-takarazuka": "HK",
  "hankyu-kyoto": "HK",
  // hankyu-senri: Partial. Tenjimbashisuji-rokuchome has only the number of Osaka Metro (K11).
  "hankyu-senri": "HK",
  "hankyu-imazu-north": "HK",
  "hankyu-imazu-south": "HK",
  "hankyu-itami": "HK",
  "hankyu-koyo": "HK",
  "hankyu-minoo": "HK",
  "hankyu-arashiyama": "HK",
  "hanshin-main": "HS",
  "hanshin-namba": "HS",
  "hanshin-mukogawa": "HS",
  "keihan-main": "KH",
  "keihan-nakanoshima": "KH",
  "keihan-katano": "KH",
  "keihan-uji": "KH",
  // keihan-keishin: Partial. Misasagi has only the number of the Kyoto subway (T08).
  "keihan-keishin": "OT",
  "keihan-ishiyama": "OT",
  "keihan-cable": "KH",
  "kintetsu-osaka": "D",
  "kintetsu-nara": "A",
  "kintetsu-kyoto": "B",
  "kintetsu-minami-osaka": "F",
  "kintetsu-keihanna": "C",
  "kintetsu-ikoma": "G",
  "kintetsu-tenri": "H",
  "kintetsu-tawaramoto": "I",
  "kintetsu-shigi": "J",
  "kintetsu-domyoji": "N",
  "kintetsu-nagano": "O",
  "kintetsu-gose": "P",
  "kintetsu-ikoma-cable": "Y",
  "kintetsu-nishishigi-cable": "Z",
  "nankai-main": "NK",
  "nankai-koya": "NK",
  "nankai-shiomibashi": "NK",
  "nankai-senboku": "NK",
  "nankai-airport": "NK",
  "nankai-takashinohama": "NK",
  "nankai-tanagawa": "NK",
  "nankai-kada": "NK",
  "nankai-wakayamako": "NK",
  "nankai-cable": "NK",
  "sanyo-main": "SY",
  "sanyo-aboshi": "SY",
  "shintetsu-arima": "KB",
  "shintetsu-sanda": "KB",
  "shintetsu-koentoshi": "KB",
  "shintetsu-ao": "KB",
  "kobe-seishin": "S",
  "kobe-kaigan": "K",
  // kobe-portliner: Partial. The stations of the loop behind Shimin-hiroba are PL07–PL09.
  "kobe-portliner": "P",
  "kobe-rokkoliner": "R",
  "nose-myoken": "NS",
  "nose-nissei": "NS",
  "kita-osaka": "M",
  "osaka-newtram": "P",
  "hankai-hankai": "HN",
  "hankai-uemachi": "HN",
  "kyoto-karasuma": "K",
  "kyoto-tozai": "T",
  "randen-arashiyama": "A",
  "randen-kitano": "B",
  "eiden-main": "E",
  "eiden-kurama": "E",
};

export const NO_CODE_LINE_GROUP_IDS: ReadonlySet<string> = new Set([
  "jr-hachiko",
  "jr-kawagoe-west",
  "jr-sagami",
  "jr-kashima",
  "jr-sotobo",
  "jr-uchibo",
  "jr-kururi",
  "jr-togane",
  "jr-koumi",
  "jr-oito",
  "jr-shinetsu-yokokawa",
  "jr-joetsu",
  "jr-agatsuma",
  "jr-ryomo",
  "jr-mito",
  "jr-nikko",
  "jr-karasuyama",
  "jr-suigun",
  "jr-tohoku",
  // Numbered stations without letters.
  "yokohama-seaside",
  "utsunomiya-lrt",
  "osaka-monorail",
  "osaka-monorail-saito",
  // No station numbers.
  "yukarigaoka",
  "kominato",
  "isumi",
  "joso",
  "ryugasaki",
  "oarai-kashima",
  "hitachinaka",
  "moka",
  "joshin",
  "jomo",
  "yagan",
  "takao-cable",
  "jrw-wadamisaki",
  "tokaido-shinkansen",
  "mizuma",
  "eizan-cable",
]);

/**
 * Line names of at least this many characters are "long": on a narrow lottery board they are drawn in a smaller font so
 * they still fit two lines. Measured at 320px over every service (#63 F4): the names that overflow two lines are 19
 * characters or more.
 */
export const LONG_LINE_NAME_MIN_CHARS: number = 19;
/** Names of this length or more (24 characters: one of the lines) need a smaller step than the other long names. */
export const LONGEST_LINE_NAME_MIN_CHARS: number = 24;

/** Both predicates depend on the name alone, never on a draw, so the result, frames and sizers of a row always agree. */
export function isLongLineName(name: string): boolean {
  return [...name].length >= LONG_LINE_NAME_MIN_CHARS;
}

export function isLongestLineName(name: string): boolean {
  return [...name].length >= LONGEST_LINE_NAME_MIN_CHARS;
}

export function badgeTextColor(background: string): "#000000" | "#ffffff" {
  const blackContrast: number = contrastRatio("#000000", background);
  const whiteContrast: number = contrastRatio("#ffffff", background);
  return blackContrast >= whiteContrast ? "#000000" : "#ffffff";
}

function validColor(color: string | undefined): color is string {
  return color !== undefined && parseHexColor(color) !== null;
}

// Own-property lookup so inherited keys such as "constructor" never resolve to a code.
function codeForGroup(groupId: string): string | null {
  if (!Object.hasOwn(LINE_BADGE_CODES, groupId)) {
    return null;
  }
  return LINE_BADGE_CODES[groupId] ?? null;
}

export function lineBadgeFor(
  serviceId: string,
  presentation: PresentationResolver,
  fallbackColor?: string,
): LineBadgeModel {
  const groupId: string = presentation.lineGroupId(serviceId);
  const preferredColor: string | undefined = presentation.lineGroupColor(serviceId);
  const color: string | null = validColor(preferredColor)
    ? preferredColor
    : validColor(fallbackColor)
      ? fallbackColor
      : null;
  return {
    groupId,
    code: codeForGroup(groupId),
    color,
    name: presentation.serviceName(serviceId),
    textColor: color === null ? null : badgeTextColor(color),
  };
}
