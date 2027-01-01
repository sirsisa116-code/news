// news/ の記事から一覧と検索用データを作り、公開用の dist/ を出力する。
// 使い方: node build.mjs [記事フォルダ] [出力先]
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { itemsOf, lead, numbersOf, parseArticle, parseName, plain, summaryOf, textLines } from './app/parse.js';
import { parseSchedule } from './app/schedule.js';
import { classify } from './app/topics.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const hash = (...parts) => {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('hex').slice(0, 12);
};

function readArticles(dir, sample) {
  const found = [];
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (name.startsWith('.') || name === 'schedule.md') continue;
    const info = name.endsWith('.md') ? parseName(name) : null;
    if (!info) {
      console.warn(`[スキップ] ファイル名が規則と違います: ${name}`);
      continue;
    }
    try {
      const md = readFileSync(join(dir, name), 'utf8');
      const entry = { id: info.id, hash: hash(md), created: '', lead: '' };
      if (sample) entry.sample = true;
      const item = { ...info, md, entry, summary: [], sections: [], topics: [], numbers: [] };
      try {
        const a = parseArticle(md);
        item.summary = summaryOf(a);
        item.sections = a.sections.map((s) => [s.title, textLines(s.blocks).map(plain).filter(Boolean)]);
        if (!info.digest) item.numbers = numbersOf(a);
        // まとめは元の記事と重複するので、分野別には載せない
        if (!info.digest) {
          item.topics = a.sections.flatMap((s, i) => itemsOf(s)
            .map((md) => [i, md, classify(s.title, lead(md))]).filter((x) => x[2].length));
        }
        if (info.digest) entry.summary = item.summary;
        entry.created = a.created;
        entry.lead = (item.summary[0] ?? '').slice(0, 80);
        if (!a.sections.length) console.warn(`[注意] 本文が空です: ${name}`);
      } catch (e) {
        console.warn(`[注意] 解析できないため原文のまま載せます: ${name}: ${e.message}`);
        item.sections = [['', md.split('\n').filter(Boolean)]];
      }
      found.push(item);
    } catch (e) {
      console.warn(`[スキップ] 読み込めません: ${name}: ${e.message}`);
    }
  }
  return found;
}

function readEvents(file) {
  try {
    return existsSync(file) ? parseSchedule(readFileSync(file, 'utf8')) : [];
  } catch (e) {
    console.warn(`[注意] 予定表を読めません: ${e.message}`);
    return [];
  }
}

export function build(newsDir = join(ROOT, 'news'), out = join(ROOT, 'dist'), samplesDir = join(ROOT, 'samples')) {
  // 本番の記事が1本でもあれば、サンプルは載せない
  let articles = readArticles(newsDir, false);
  if (!articles.length) articles = readArticles(samplesDir, true);
  articles.sort((a, b) => (a.sortKey < b.sortKey ? 1 : -1));

  rmSync(out, { recursive: true, force: true });
  cpSync(join(ROOT, 'app'), out, { recursive: true });
  mkdirSync(join(out, 'data'));
  mkdirSync(join(out, 'news'));

  // 検索用と分野別のデータは月ごとに分け、変わった月だけ読み直せるようにする
  const shards = (name, pick) => {
    const months = new Map();
    for (const a of articles) {
      const m = a.date.slice(0, 7);
      if (!months.has(m)) months.set(m, []);
      months.get(m).push({ id: a.id, s: pick(a) });
    }
    return [...months].map(([m, list]) => {
      const json = JSON.stringify(list);
      writeFileSync(join(out, 'data', `${name}-${m}.json`), json);
      return { m, hash: hash(json) };
    });
  };
  for (const a of articles) writeFileSync(join(out, 'news', `${a.id}.md`), a.md);
  const latest = articles.find((a) => !a.digest) ?? articles[0];
  const numbered = articles.find((a) => a.numbers.length);
  const index = {
    articles: articles.map((a) => a.entry),
    latest: latest?.id,
    summary: latest?.summary ?? [],
    numbers: numbered ? { id: numbered.id, rows: numbered.numbers } : null,
    events: readEvents(join(newsDir, 'schedule.md')),
    search: shards('search', (a) => a.sections),
    topics: shards('topics', (a) => a.topics),
  };
  writeFileSync(join(out, 'data', 'index.json'), JSON.stringify(index));

  // 画面側のファイルが変わったときだけ Service Worker を更新する
  const shell = readdirSync(join(ROOT, 'app'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .sort();
  const version = hash(...shell.map((f) => readFileSync(f)));
  const sw = join(out, 'sw.js');
  writeFileSync(sw, readFileSync(sw, 'utf8').replace('__VERSION__', version));
  console.log(`${articles.length}本の記事を出力しました${articles[0]?.entry.sample ? '(サンプル)' : ''}`);
  return index;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build(process.argv[2], process.argv[3]);
