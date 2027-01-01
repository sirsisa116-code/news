// 記事Markdownの解析。ビルド(Node)と画面(ブラウザ)の両方から使う。
// HTML文字列は作らず、データ構造だけを返す。画面側は textContent で描画するため、
// 記事にHTMLやスクリプトが混ざっていても、ただの文字として表示される。

export const EDITIONS = { morning: '朝刊', noon: '昼報', evening: '夕刊', weekly: '週まとめ', monthly: '月まとめ' };
const ORDER = { morning: 1, noon: 2, evening: 3, weekly: 4, monthly: 5 };

/** ファイル名から日付と便を判定する。規則に合わなければ null */
export function parseName(name) {
  const m = /^(\d{4})-(\d{2})-(\d{2})-(morning|noon|evening|weekly|monthly)(?:\.md)?$/.exec(name);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const day = `${+m[1]}年${+m[2]}月${+m[3]}日`;
  const dayText = `${day}(${'日月火水木金土'[d.getUTCDay()]})`;
  let dateText = dayText;
  if (m[4] === 'monthly') dateText = `${+m[1]}年${+m[2]}月`;
  if (m[4] === 'weekly') {
    // ファイル名の日付を最終日とし、その週の月曜日から数える
    const from = new Date(d - ((d.getUTCDay() + 6) % 7) * 864e5);
    dateText = `${from.getUTCFullYear()}年${from.getUTCMonth() + 1}月${from.getUTCDate()}日〜${+m[2]}月${+m[3]}日`;
  }
  return {
    id: `${date}-${m[4]}`,
    date,
    edition: m[4],
    digest: m[4] === 'weekly' || m[4] === 'monthly',
    label: EDITIONS[m[4]],
    sortKey: `${date}-${ORDER[m[4]]}`,
    dayText, // 一覧の日付見出し
    dateText, // 記事の表題
  };
}

// 出典の表示名。ここにないサイトはドメイン名で表示する。
const SITES = {
  'reuters.com': 'ロイター', 'nikkei.com': '日経', 'bloomberg.co.jp': 'ブルームバーグ',
  'bloomberg.com': 'Bloomberg', 'cnbc.com': 'CNBC', 'marketwatch.com': 'MarketWatch',
  'minkabu.jp': 'みんかぶ', 'kabutan.jp': '株探', 'finance.yahoo.co.jp': 'Yahoo!ファイナンス',
  'finance.yahoo.com': 'Yahoo Finance', 'news.yahoo.co.jp': 'Yahoo!ニュース',
  'oanda.jp': 'OANDA', 'oanda.com': 'OANDA', 'zai.diamond.jp': 'ザイFX',
  'diamond.jp': 'ダイヤモンド', 'wsj.com': 'WSJ', 'ft.com': 'FT', 'investing.com': 'Investing.com',
  'jiji.com': '時事通信', 'nhk.or.jp': 'NHK', 'toyokeizai.net': '東洋経済', 'apnews.com': 'AP',
  'traders.co.jp': 'トレーダーズ・ウェブ', 'jpx.co.jp': '日本取引所', 'boj.or.jp': '日銀',
  'mof.go.jp': '財務省', 'federalreserve.gov': 'FRB', 'ecb.europa.eu': 'ECB',
  'treasury.gov': '米財務省', 'sec.gov': 'SEC', 'asahi.com': '朝日', 'yomiuri.co.jp': '読売',
  'mainichi.jp': '毎日', 'sankei.com': '産経',
};

export function siteName(url) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) {
    if (SITES[h]) return SITES[h];
  }
  return host;
}

function safeUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

const URL_CHARS = "[A-Za-z0-9\\-._~:/?#\\[\\]@!$&'()*+,;=%]";
const INLINE = new RegExp([
  '\\\\([\\\\`*_\\[\\]()#+\\-.!|~<>])',                                   // 1: エスケープ
  '`([^`]+)`',                                                            // 2: コード
  '\\[((?:[^\\[\\]]|\\[[^\\[\\]]*\\])*)\\]\\(\\s*<?((?:[^\\s()<>]|\\([^\\s()]*\\))+)>?(?:\\s+["\'][^)]*["\'])?\\s*\\)', // 3,4: リンク
  `<(https?://${URL_CHARS}+)>`,                                           // 5: <URL>
  `(https?://${URL_CHARS}+)`,                                             // 6: 裸のURL
  '(<br\\s*/?>|\\n)',                                                     // 7: 改行
  '\\*\\*(?=\\S)(.+?)\\*\\*',                                             // 8: 太字
  '__(?=\\S)(.+?)__',                                                     // 9: 太字
].join('|'), 'gi');

/** 裸のURLの末尾に付いた句読点や、対応の取れない閉じ括弧を本文側に戻す */
function trimUrl(url) {
  for (;;) {
    const last = url.at(-1);
    const unbalanced = (open, close) =>
      last === close && url.split(close).length > url.split(open).length;
    if (/[.,;:!?'*]/.test(last) || unbalanced('(', ')') || unbalanced('[', ']')) url = url.slice(0, -1);
    else return url;
  }
}

function linkTokens(raw, label) {
  const url = safeUrl(raw);
  if (!url) return [{ k: 'text', s: label ?? raw }];
  const text = (label ?? '').replace(/[*`]/g, '').trim();
  const generic = !text || /^(https?:\/\/|www\.)/i.test(text) || /^(出典|リンク|記事|ソース|source|link)\d*$/i.test(text);
  if (generic) return [{ k: 'link', url, s: siteName(url), auto: true }];
  // 短い名前はそのままリンクにし、長い見出しは本文として残してサイト名のリンクを添える
  if (text.length <= 16) return [{ k: 'link', url, s: text }];
  return [{ k: 'text', s: text + ' ' }, { k: 'link', url, s: siteName(url), auto: true }];
}

/** 1ブロック分の文字列を、文字・太字・リンクなどの並びに分解する */
export function inline(src) {
  const out = [];
  const re = new RegExp(INLINE);
  let pos = 0;
  let m;
  while ((m = re.exec(src))) {
    if (m.index > pos) out.push({ k: 'text', s: src.slice(pos, m.index) });
    pos = re.lastIndex;
    if (m[1]) out.push({ k: 'text', s: m[1] });
    else if (m[2]) out.push({ k: 'code', s: m[2] });
    else if (m[4]) out.push(...linkTokens(m[4], m[3]));
    else if (m[5]) out.push(...linkTokens(m[5]));
    else if (m[6]) {
      const url = trimUrl(m[6]);
      pos = re.lastIndex = m.index + url.length;
      out.push(...linkTokens(url));
    } else if (m[7]) out.push({ k: 'br' });
    else out.push({ k: 'b', c: inline(m[8] ?? m[9]) });
  }
  if (pos < src.length) out.push({ k: 'text', s: src.slice(pos) });
  return out;
}

const flat = (tokens) => tokens.flatMap((t) => (t.k === 'b' ? flat(t.c) : [t]));

/** 検索用の文字列。URLはサイト名に置き換える */
export const plain = (src) =>
  flat(inline(src)).map((t) => (t.k === 'br' ? ' ' : t.s)).join('').replace(/\s+/g, ' ').trim();

/** サマリー用の文字列。行末などに付いた出典は取り除く */
export function lead(src) {
  const marked = flat(inline(src))
    .map((t) => (t.k === 'br' ? ' ' : t.k === 'link' ? `\u0001${t.auto ? '' : t.s}\u0002` : t.s))
    .join('');
  const cites = '(?:(?:出典|ソース|source)\\s*[:\uFF1A]?\\s*)?(?:\u0001[^\u0002]*\u0002[\\s、,\uFF0C/・|]*)+';
  return marked
    .replace(new RegExp(`[(\uFF08\\[]\\s*${cites}[)\uFF09\\]]`, 'gi'), '')
    .replace(new RegExp(`[\\s、,\uFF0C—–-]*${cites}\\s*$`, 'i'), '')
    .replace(/[\u0001\u0002]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const HEAD = /^ {0,3}(?:(#)[ \t\u3000]+|(#{2,6})[ \t\u3000]*)(.+?)[ \t]*#*$/;
const ITEM = /^([ \t\u3000]*)(?:([-*+•])[ \t\u3000]+|(・)[ \t\u3000]*|(\d{1,3})[.)][ \t\u3000]+)(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const width = (s) => [...s].reduce((n, c) => n + (c === '\t' ? 4 : c === '\u3000' ? 2 : 1), 0);
const cells = (line) =>
  line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());

function parseBlocks(lines) {
  const blocks = [];
  let stack = []; // 入れ子になった箇条書き [{indent, list}]
  let open = null; // 続きの行を足せる段落または項目
  const endList = () => { stack = []; open = null; };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      open = null;
      continue;
    }
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      const code = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      endList();
      blocks.push({ t: 'code', s: code.join('\n') });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      endList();
      continue;
    }
    const head = HEAD.exec(line);
    if (head) {
      endList();
      blocks.push({ t: 'h', s: head[3] });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TABLE_SEP.test(lines[i + 1])) {
      endList();
      const rows = [cells(line)];
      i += 2;
      while (i < lines.length && lines[i].includes('|')) rows.push(cells(lines[i++]));
      i--;
      blocks.push({ t: 'table', rows });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      const indent = width(item[1]);
      while (stack.length > 1 && indent < stack.at(-1).indent) stack.pop();
      const top = stack.at(-1);
      const node = { s: item[5].replace(/^\[[ xX]\]\s+/, ''), sub: [] };
      if (top && indent >= top.indent + 2) {
        const list = { t: 'list', start: item[4] ? +item[4] : 0, items: [node] };
        top.list.items.at(-1).sub.push(list);
        stack.push({ indent, list });
      } else if (top && !!top.list.start === !!item[4]) {
        top.list.items.push(node);
      } else {
        const list = { t: 'list', start: item[4] ? +item[4] : 0, items: [node] };
        if (stack.length > 1) {
          stack.pop();
          stack.at(-1).list.items.at(-1).sub.push(list);
        } else {
          stack = [];
          blocks.push(list);
        }
        stack.push({ indent, list });
      }
      open = node;
      continue;
    }
    const text = line.trim().replace(/^>\s?/, '');
    if (open) {
      open.s += '\n' + text;
    } else if (stack.length && /^[ \t\u3000]{2,}/.test(line)) {
      open = stack.at(-1).list.items.at(-1);
      open.s += '\n' + text;
    } else {
      endList();
      open = { t: 'p', s: text };
      blocks.push(open);
    }
  }
  return blocks;
}

/** 項目の先頭にある【見出し】を本文と分ける。なければ head は空 */
export function splitHead(src) {
  const m = /^\s*【([^【】\n]{2,60})】\s*([\s\S]*)$/.exec(src);
  return m ? { head: m[1].trim(), body: m[2] } : { head: '', body: src };
}

/** 保存時に「既報：」と付けられた、前の便から変わっていない項目か */
export const isKnown = (src) => /^\s*【既報[:\uFF1A]/.test(src);

const NUMBERS = /主要な(数字|指標)/;

/** 「主要な数字」の表を [名前, 値, 前日比, 時点] の並びで返す */
export function numbersOf(article) {
  const sec = article.sections.find((s) => NUMBERS.test(s.title));
  const rows = (sec?.blocks ?? []).flatMap((b) => {
    if (b.t === 'table') return b.rows.slice(1);
    if (b.t === 'list') return b.items.map((i) => i.s.split(/[|\uFF5C]/));
    return [];
  });
  return rows.filter((r) => r.length >= 2 && r[0].trim()).slice(0, 9)
    .map((r) => [0, 1, 2, 3].map((i) => lead(r[i] ?? '')));
}

/** 記事全体を解析する。形式が崩れていても、読める範囲で必ず結果を返す */
export function parseArticle(md) {
  let lines = String(md).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '').split('\n');

  // 全体が ``` で囲まれて出力された場合は外す
  const first = lines.findIndex((l) => l.trim());
  if (first >= 0 && /^\s*```(markdown|md)?\s*$/i.test(lines[first])) {
    lines.splice(first, 1);
    const last = lines.findLastIndex((l) => l.trim());
    if (last >= 0 && lines[last].trim() === '```') lines.splice(last, 1);
  }

  // 閉じられていない ``` は無視し、以降の見出しやリンクを通常どおり読む
  const fences = lines.flatMap((l, i) => (/^\s*(```|~~~)/.test(l) ? [i] : []));
  if (fences.length % 2) lines.splice(fences.at(-1), 1);

  let title = '';
  let created = '';
  const sections = [{ title: '', lines: [] }];
  let fenced = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const h = fenced ? null : HEAD.exec(line);
    const level = h ? (h[1] ?? h[2]).length : 0;
    if (level === 1 && !title && sections.length === 1 && /マーケット|【|\d{4}-\d{2}-\d{2}/.test(h[3])) {
      title = h[3];
    } else if (level === 1 || level === 2) {
      sections.push({ title: plain(h[3]), lines: [] });
    } else {
      const c = !created && sections.length === 1
        && /^\s*作成\s*[:\uFF1A]\s*(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})/.exec(line);
      if (c) created = `${c[1]} ${c[2]}`;
      else sections.at(-1).lines.push(line);
    }
  }
  return {
    title,
    created,
    sections: sections
      .map((s) => ({ title: s.title, blocks: parseBlocks(s.lines) }))
      .filter((s) => s.title || s.blocks.length),
  };
}

/** ブロックを1行ずつの元テキストに展開する(検索とサマリーで使う) */
export function textLines(blocks) {
  return blocks.flatMap((b) => {
    if (b.t === 'list') return b.items.flatMap((i) => [i.s, ...textLines(i.sub)]);
    if (b.t === 'table') return b.rows.map((r) => r.join(' / '));
    return b.s.split('\n');
  });
}

/** 冒頭のサマリー(最大3行)。サマリーの見出しがなければ本文の先頭から取る */
export function summaryOf(article) {
  const named = article.sections.find((s) => /サマリ|要約|summary/i.test(s.title) && s.blocks.length);
  const pick = (blocks) => {
    const list = blocks.find((b) => b.t === 'list');
    const src = list ? list.items.map((i) => i.s) : textLines(blocks.filter((b) => b.t !== 'h'));
    return src.map((x) => splitHead(x).head || lead(x)).filter(Boolean).slice(0, 3);
  };
  if (named) {
    const lines = pick(named.blocks);
    if (lines.length) return lines;
  }
  for (const s of article.sections) {
    const lines = pick(s.blocks);
    if (lines.length) return lines;
  }
  return [];
}

/** 分野別の仕分けに使う項目(箇条書きの1項目、または表の1行)を取り出す */
export function itemsOf(section) {
  if (/サマリ|要約|summary/i.test(section.title) || NUMBERS.test(section.title)) return [];
  const whole = (i) => [i.s, ...textLines(i.sub)].join('\n');
  return section.blocks
    .flatMap((b) => (b.t === 'list' ? b.items.map(whole) : b.t === 'table' ? b.rows.slice(1).map((r) => r.join(' / ')) : []))
    .filter((s) => !(/特になし|未確認|該当なし/.test(s) && lead(s).length < 40));
}
