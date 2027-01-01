// 分野の一覧と仕分けの条件。言葉を足したいときは words に「|」区切りで追加する。
// section は見出し、words は本文の言葉で判定する。1つの項目が複数の分野に入ることもある。
export const TOPICS = [
  { id: 'jp', group: '市場・テーマ', label: '日本株', section: /東京市場|日本株/, words: /日経平均|TOPIX|大納会|大発会/ },
  { id: 'us', group: '市場・テーマ', label: '米国株', section: /米国市場|米国株/, words: /S&P ?500|ナスダック|NASDAQ|ダウ(?!ンロード)|米株|米国株/ },
  { id: 'fx', group: '市場・テーマ', label: '為替', section: /^為替/, words: /ドル円|ユーロ円|為替介入/ },
  { id: 'rates', group: '市場・テーマ', label: '金利・中銀', section: /金利|中銀/, words: /FOMC|日銀|\bECB\b|\bFRB\b|利上げ|利下げ|10年債/ },
  { id: 'politics', group: '市場・テーマ', label: '政治・地政学', section: /通商|外交|地政学|政治/, words: /関税|輸出規制|経済制裁|首脳会談/ },
  { id: 'data', group: '市場・テーマ', label: '指標・決算', section: /経済指標|決算/, words: /雇用統計|\bISM\b|\bCPI\b|\bHICP\b|\bGDP\b|決算/ },
  { id: 'semicon', group: '業種', label: '半導体・AI', words: /半導体|エヌビディア|NVIDIA|\bTSMC\b|\bASML\b|AI株|AI関連|生成AI|東京エレクトロン|アドバンテスト|ディスコ(?!ー)|レーザーテック|SCREEN|キオクシア|ルネサス|\bSOX\b|マイクロン|インテル|\bAMD\b|ブロードコム|ソフトバンク(?:G|グループ)/ },
  { id: 'tech', group: '業種', label: 'IT・通信', words: /ハイテク|ソフトウ[エェ]ア|クラウド|通信株|アップル|マイクロソフト|アルファベット|グーグル|アマゾン|メタ(?![ルンボバ])|\bNTT\b|\bKDDI\b|オラクル/ },
  { id: 'auto', group: '業種', label: '自動車', words: /自動車|トヨタ|ホンダ|日産|スズキ|マツダ|SUBARU|デンソー|テスラ|フォード|ゼネラル・モーターズ|\bEV\b/ },
  { id: 'bank', group: '業種', label: '銀行・金融', words: /銀行株|金融株|保険株|証券株|メガバンク|地銀|三菱UFJ(?:FG|フィナンシャル)|三井住友(?:FG|フィナンシャル)|みずほ(?:FG|フィナンシャル)/ },
  { id: 'resource', group: '業種', label: '資源・素材', words: /原油|\bWTI\b|ブレント|天然ガス|\bLNG\b|石油|INPEX|ENEOS|エクソン|シェブロン|金先物|金価格|銅|レアアース|非鉄|鉄鋼|日本製鉄|化学株|フリーポート/ },
  { id: 'trading', group: '業種', label: '商社', words: /商社|三菱商事|三井物産|伊藤忠|住友商事|丸紅|双日|豊田通商/ },
  { id: 'transport', group: '業種', label: '海運・空運・鉄道', words: /海運|日本郵船|商船三井|川崎汽船|航空株|航空会社|空運|\bANA\b|\bJAL\b|日本航空|ジェットブルー|デルタ航空|ユナイテッド航空|鉄道株|JR(?:東|西|九|東海)/ },
  { id: 'machine', group: '業種', label: '機械・電機・防衛', words: /防衛(?:関連|株|費|産業|大手)|三菱重工|川崎重工|\bIHI\b|機械株|工作機械|ファナック|キーエンス|日立|三菱電機|ソニー|電機株|電線株|フジクラ|ボーイング|ロッキード/ },
  { id: 'consumer', group: '業種', label: '小売・消費・ゲーム', words: /小売株|小売り?大手|ファーストリテイリング|ファストリ|セブン&アイ|イオン(?!ズ)|任天堂|百貨店|インバウンド|食品株|消費関連|内需株|ウォルマート|コストコ|ナイキ|スターバックス/ },
  { id: 'realestate', group: '業種', label: '不動産・建設', words: /不動産|三菱地所|建設株|ゼネコン|\bJ?-?REIT\b|住宅着工|住宅販売/ },
  { id: 'health', group: '業種', label: '医薬・ヘルスケア', words: /医薬|製薬|武田薬品|第一三共|ヘルスケア|イーライリリー|ファイザー|ノボノルディスク|アストラゼネカ|バイオ(?:株|テック)/ },
];

/** 項目の文(URLを除いたもの)と見出しから、当てはまる分野のidを返す */
export function classify(section, text) {
  const t = text.normalize('NFKC');
  const s = section.normalize('NFKC');
  return TOPICS.filter((x) => x.section?.test(s) || x.words.test(t)).map((x) => x.id);
}
