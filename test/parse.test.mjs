import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from '../build.mjs';
import { missingEditions, parseSchedule } from '../app/schedule.js';
import { itemsOf, inline, lead, numbersOf, parseArticle, parseName, plain, splitHead, isKnown, summaryOf } from '../app/parse.js';
import { classify } from '../app/topics.js';

const links = (s) => inline(s).filter((t) => t.k === 'link').map((t) => [t.s, t.url]);

test('ファイル名から日付と便を判定する', () => {
  assert.equal(parseName('2027-01-04-morning.md').dateText, '2027年1月4日(月)');
  for (const bad of ['2027-02-30-noon.md', '2027-01-04-night.md', 'memo.md']) assert.equal(parseName(bad), null);
});

test('裸のURLとリンクをサイト名にする', () => {
  assert.deepEqual(links('続伸 https://jp.reuters.com/a/b_(c)。次'), [['ロイター', 'https://jp.reuters.com/a/b_(c)']]);
  assert.deepEqual(links('(https://www.nikkei.com/x?a=1&b=2)'), [['日経', 'https://www.nikkei.com/x?a=1&b=2']]);
  assert.deepEqual(links('(https://www.example.com/x)です'), [['example.com', 'https://www.example.com/x']]);
  assert.deepEqual(links('[みんかぶ](https://fx.minkabu.jp/n/1)'), [['みんかぶ', 'https://fx.minkabu.jp/n/1']]);
  assert.deepEqual(links('[https://www.cnbc.com/a](https://www.cnbc.com/a)'), [['CNBC', 'https://www.cnbc.com/a']]);
  assert.deepEqual(links('<https://kabutan.jp/>'), [['株探', 'https://kabutan.jp/']]);
  assert.equal(links('https://a.example/1 https://b.example/2').length, 2);
});

test('http(s)以外のリンクは無効にする', () => {
  assert.deepEqual(links('[x](javascript:alert(1)) [y](data:text/html,1)'), []);
});

test('サマリーから出典だけを取り除く', () => {
  const u = 'https://example.com/a';
  for (const s of [`円安 ${u}`, `円安(出典: ${u})`, `円安\uFF08出典\uFF1A${u}\uFF09`, `円安 [ロイター](${u})`,
    `円安 出典: [ロイター](${u})、[日経](${u})`, `**円安** (${u})`, `円安\n出典: ${u}`]) assert.equal(lead(s), '円安', s);
  assert.equal(lead(`[日銀](${u})が据え置き`), '日銀が据え置き');
  assert.equal(plain(`円安 ${u}`), '円安 example.com');
});

test('入れ子の箇条書き、表、続きの行を読む', () => {
  const a = parseArticle('## 為替\n- A\n  続き\n  - B\n  - C\n- D\n\n|時刻|指標|\n|---|---|\n|22:30|雇用|\n');
  const [list, table] = a.sections[0].blocks;
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].s, 'A\n続き');
  assert.equal(list.items[0].sub[0].items.length, 2);
  assert.deepEqual(table.rows[1], ['22:30', '雇用']);
});

test('作成時刻は全角コロンでも読む', () => {
  assert.equal(parseArticle('# 【マーケット朝刊】\n作成\uFF1A2027-01-04 07:31\n').created, '2027-01-04 07:31');
});

test('崩れた記事でも読める範囲で返す', () => {
  assert.deepEqual(parseArticle('').sections, []);
  assert.deepEqual(summaryOf(parseArticle('見出しのない文章だけ')), ['見出しのない文章だけ']);
  assert.equal(parseArticle('```markdown\n# 【マーケット朝刊】\n##為替\n・円安\n```').sections[0].title, '為替');
  assert.equal(parseArticle('## A\n```\n- x\n## B\n- y').sections.length, 2);
  const broken = parseArticle('## \n| a | b\n- **閉じない\n[x](http://\n```\n途中');
  assert.ok(broken.sections.length);
});

test('ビルドは崩れた記事で止まらず、本番があればサンプルを外す', () => {
  const dir = mkdtempSync(join(tmpdir(), 'news-'));
  const src = join(dir, 'news');
  const out = join(dir, 'dist');
  mkdirSync(src);
  assert.ok(build(src, out).articles.every((a) => a.sample));
  writeFileSync(join(src, '2027-01-04-noon.md'), Buffer.from([0xff, 0xfe, 0x00, 0x23]));
  writeFileSync(join(src, '2027-01-04-morning.md'), '');
  writeFileSync(join(src, 'メモ.md'), 'x');
  mkdirSync(join(src, '2027-01-05-noon.md'));
  const index = build(src, out);
  assert.deepEqual(index.articles.map((a) => a.id), ['2027-01-04-noon', '2027-01-04-morning']);
  assert.ok(!readFileSync(join(out, 'sw.js'), 'utf8').includes('__VERSION__'));
});

test('まとめのファイル名から期間を出す', () => {
  assert.equal(parseName('2027-01-02-weekly.md').dateText, '2026年12月28日〜1月2日');
  assert.equal(parseName('2027-01-31-monthly.md').dateText, '2027年1月');
});

test('項目を分野に仕分ける', () => {
  assert.deepEqual(classify('東京市場の大引け', '自動車が買われ、海運・商社へ資金が移った'), ['jp', 'auto', 'trading', 'transport']);
  assert.deepEqual(classify('特集', 'メタルとディスコード'), []);
  assert.deepEqual(classify('特集', 'エヌビディアとAMDが高い'), ['semicon']);
  const [sum, fx] = parseArticle('## サマリー\n- ドル円\n## 為替\n- 特になし\n- ドル円は上昇\n  - 補足 https://example.com/a').sections;
  assert.deepEqual(itemsOf(sum), []);
  assert.deepEqual(itemsOf(fx), ['ドル円は上昇\n補足 https://example.com/a']);
});

test('まとめは最新の便として扱わず、分野別にも入れない', () => {
  const dir = mkdtempSync(join(tmpdir(), 'news-'));
  const src = join(dir, 'news');
  const out = join(dir, 'dist');
  mkdirSync(src);
  for (const n of ['2027-01-02-morning', '2027-01-02-weekly']) writeFileSync(join(src, `${n}.md`), `## サマリー\n- ${n}\n## 為替\n- ドル円は上昇\n`);
  const index = build(src, out);
  assert.equal(index.latest, '2027-01-02-morning');
  assert.deepEqual(index.summary, ['2027-01-02-morning']);
  assert.deepEqual(index.articles[0].summary, ['2027-01-02-weekly']);
  const shard = JSON.parse(readFileSync(join(out, 'data', 'topics-2027-01.json')));
  assert.deepEqual(shard.map((x) => x.s.length), [0, 1]);
});

test('項目の見出しと主要な数字を読む', () => {
  assert.deepEqual(splitHead('【円安が進む】ドル円は…'), { head: '円安が進む', body: 'ドル円は…' });
  assert.equal(splitHead('普通の文【注】').head, '');
  const a = parseArticle('## サマリー\n- 【円安が進む】長い説明\n## 主要な数字\n| 指標 | 値 | 前日比 | 時点 |\n|---|---|---|---|\n| ドル円 | 162.97円 | +0.54円 | 12/31終値 |\n| VIX | 未確認 | | |\n');
  assert.deepEqual(summaryOf(a), ['円安が進む']);
  assert.deepEqual(numbersOf(a), [['ドル円', '162.97円', '+0.54円', '12/31終値'], ['VIX', '未確認', '', '']]);
  assert.deepEqual(numbersOf(parseArticle('## 主要な数字\n- ドル円 | 162円 | +1円\n')), [['ドル円', '162円', '+1円', '']]);
  assert.deepEqual(numbersOf(parseArticle('## 為替\n- x')), []);
  assert.deepEqual(itemsOf(a.sections[1]), []);
});

test('予定表を日時順に読み、読めない行は飛ばす', () => {
  const md = '# x\n\n| 日付 | 時刻 | 予定 | 予想 | 前回 | 出典 |\n|---|---|---|---|---|---|\n| 2027-01-08 | 22:30 | 雇用統計 | 7万人 | | https://a.example/ |\n| 2027-01-08 | 9:05 | 指標 | | | |\n| 2027-01-08 | | 会合 | | | |\n| 2027-02-30 | | 存在しない日 | | | |\n| 来週 | | 日付なし | | | |\n| 2027-01-08 | 9:05 | 指標 | | | |\n';
  assert.deepEqual(parseSchedule(md).map((e) => [e.time, e.name]), [['09:05', '指標'], ['22:30', '雇用統計'], ['', '会合']]);
  assert.deepEqual(parseSchedule('こわれた予定表'), []);
});

test('届いていない便だけを数える', () => {
  const at = (s) => Date.parse(`${s}:00+09:00`);
  const list = (...ids) => ids.map((id) => parseName(id));
  const ids = (now, ...have) => missingEditions(at(now), list(...have)).map((m) => m.id);
  // 2027-01-01は金曜。最初の記事より前の便は数えない
  assert.deepEqual(ids('2027-01-01T23:00', '2027-01-01-evening'), []);
  assert.deepEqual(ids('2027-01-02T08:00', '2027-01-01-evening'), []);
  assert.deepEqual(ids('2027-01-02T08:10', '2027-01-01-evening'), ['2027-01-02-morning']);
  assert.deepEqual(ids('2027-01-02T10:00', '2027-01-01-evening', '2027-01-02-morning'), ['2027-01-02-weekly']);
  assert.deepEqual(ids('2027-01-03T20:00', '2027-01-01-evening'), []); // 日曜は休み
  assert.deepEqual(ids('2027-01-05T07:00', '2027-01-04-morning', '2027-01-04-evening'), ['2027-01-04-noon']);
  assert.deepEqual(ids('2027-02-01T10:00', '2027-01-29-evening', '2027-02-01-morning'), ['2027-01-31-monthly']);
  assert.deepEqual(ids('2027-01-02T10:00'), []);
});

test('既報の印を見分ける', () => {
  assert.ok(isKnown('【既報：介入額は0円】本文'));
  assert.ok(!isKnown('【続報：介入額は0円】本文'));
  assert.ok(!isKnown('【既報道の整理】本文'));
});
