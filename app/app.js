import { inline, lead, parseArticle, parseName, splitHead, isKnown } from './parse.js';
import { eventTime, jstDate, missingEditions } from './schedule.js';
import { TOPICS } from './topics.js';

const $bar = document.getElementById('bar');
const $main = document.getElementById('main');
const PAGE_DAYS = 30;

/* ---------- 小道具 ---------- */

/** 要素を作る。子の文字列は必ずテキストとして入るので、HTMLとしては解釈されない */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

// 線画アイコン(24x24)
const ICONS = {
  morning: 'M3 18h18M7 18a5 5 0 0 1 10 0M12 5v4M4.5 10.5l2 2M19.5 10.5l-2 2M7 21.5h10',
  noon: 'M16.5 12a4.5 4.5 0 1 1-9 0a4.5 4.5 0 0 1 9 0M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  evening: 'M20 14.2A8.3 8.3 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2z',
  weekly: 'M5 5.5h14v14H5zM5 10h14M9 3.5v4M15 3.5v4M8.5 14.8h7',
  monthly: 'M5 5.5h14v14H5zM5 10h14M9 3.5v4M15 3.5v4M8.5 13h7M8.5 16.2h7',
  star: 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1L3.2 9.6l6.1-.8z',
  toc: 'M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4 6.5h.5M4 12h.5M4 17.5h.5',
  back: 'M14.5 5.5L8 12l6.5 6.5',
  go: 'M5 12h14M13 6l6 6-6 6',
  light: 'M16 12a4 4 0 1 1-8 0a4 4 0 0 1 8 0M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  dark: 'M20 14.2A8.3 8.3 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2z',
  refresh: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v4h-4',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// github.io では他のページと保存領域が共通なので、名前に接頭辞を付ける
function makeSet(name) {
  const key = `market-news:${name}`;
  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  let items = new Set(read());
  addEventListener('storage', (e) => { if (e.key === key) items = new Set(read()); });
  return {
    has: (id) => items.has(id),
    set(id, on) {
      if (on === items.has(id)) return;
      on ? items.add(id) : items.delete(id);
      try { localStorage.setItem(key, JSON.stringify([...items])); } catch { /* 保存できなくても閲覧は続ける */ }
    },
  };
}
const read = makeSet('read');
const stars = makeSet('stars');

/* ---------- データの取得と端末への保存 ---------- */

const openCache = () => caches.open('market-news-data').catch(() => null);

async function fetchOk(url, options) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), ...options });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** 内容の識別子(hash)付きで取得する。同じ内容が端末にあれば通信しない */
async function getVersioned(path, hash) {
  const url = `${path}?v=${hash}`;
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) return hit.text();
  try {
    const text = await (await fetchOk(url)).text();
    if (cache) {
      try {
        await cache.delete(path, { ignoreSearch: true });
        await cache.put(url, new Response(text));
      } catch { /* 容量不足などで保存できなくても表示はする */ }
    }
    return text;
  } catch (e) {
    const old = await cache?.match(path, { ignoreSearch: true });
    if (old) return old.text();
    throw e;
  }
}

let index = null; // 記事一覧。新しい順
let status = '';
let refreshing = null;
let synced = false; // 最新の一覧を取得できているか
const clock = () => new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

function setStatus(text) {
  status = text;
  const el = document.querySelector('.status');
  if (el) el.textContent = text;
}

const validIndex = (d) => ({
  summary: Array.isArray(d.summary) ? d.summary : [],
  search: Array.isArray(d.search) ? d.search : [],
  topics: Array.isArray(d.topics) ? d.topics : [],
  latest: d.latest,
  numbers: Array.isArray(d.numbers?.rows) && parseName(d.numbers.id) ? d.numbers : null,
  events: Array.isArray(d.events) ? d.events : [],
  articles: d.articles.filter((a) => parseName(a.id)).map((a) => ({ ...parseName(a.id), ...a })),
});

/** 一覧は毎回サーバーに問い合わせる。通信できないときだけ端末の控えが残る */
function refresh() {
  refreshing ??= (async () => {
    setStatus('更新を確認中');
    try {
      const text = await (await fetchOk(`data/index.json?t=${Date.now()}`, { cache: 'no-store' })).text();
      const next = validIndex(JSON.parse(text));
      const changed = JSON.stringify(next) !== JSON.stringify(index);
      index = next;
      const cache = await openCache();
      await cache?.put('data/index.json', new Response(text)).catch(() => {});
      synced = true;
      setStatus(`${clock()} 更新`);
      if (changed) onIndexChanged();
      showMissing();
    } catch {
      synced = false;
      showMissing();
      setStatus(navigator.onLine ? '更新できません' : 'オフライン');
      if (!index) {
        index = { articles: [], summary: [], search: [], topics: [], events: [], failed: true };
        render();
      }
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

function onIndexChanged() {
  const route = parseRoute();
  // 記事を読んでいる途中は本文を描き直さず、前後の便へのリンクだけ更新する
  if (route.name === 'article' && $main.querySelector('.article')) {
    $main.querySelector('.pager')?.replaceWith(pager(route.id));
  } else if (route.name === 'search' && $main.querySelector('#q')) runSearch();
  else render({ keepScroll: true });
}

/* ---------- 画面の切り替え ---------- */

const scrolls = new Map();
let current = '';
let lastList = '#/';
let renderId = 0;

function parseRoute() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = path.split('/');
  if (name === 'a' && id) return { name: 'article', id, section: new URLSearchParams(query).get('s') };
  if (name === 'topics') return { name, id: TOPICS.some((t) => t.id === id) ? id : undefined };
  return { name: ['search', 'saved', 'digest', 'events'].includes(name) ? name : 'home' };
}

function render({ keepScroll = false } = {}) {
  const route = parseRoute();
  const mine = ++renderId;
  document.body.classList.toggle('reading', route.name === 'article');
  const tab = { home: '#/', digest: '#/digest', topics: '#/topics', search: '#/search', saved: '#/saved', events: '#/' }[route.name];
  for (const a of document.querySelectorAll('#tabs a')) {
    a.getAttribute('href') === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  }
  const here = route.name === 'events' ? '#/events' : tab && route.id ? `${tab}/${route.id}` : tab;
  if (here) lastList = here;
  if (!index) {
    listBar('マーケットニュース');
    $main.replaceChildren(h('p', { class: 'note' }, '読み込み中です。'));
    return;
  }
  const y = keepScroll ? scrollY : route.name === 'article' ? 0 : scrolls.get(here) ?? 0;
  if (route.name === 'article') renderArticle(route, () => mine === renderId);
  else ({ home: renderHome, digest: renderDigest, topics: renderTopics, search: renderSearch, saved: renderSaved, events: renderEvents })[route.name](route, () => mine === renderId, y);
  scrollTo(0, y);
}

history.scrollRestoration = 'manual';
addEventListener('scroll', () => { scrolls.set(current, scrollY); }, { passive: true });
addEventListener('hashchange', () => {
  current = location.hash.split('?')[0] || '#/';
  render();
  $main.focus({ preventScroll: true });
});

/** ライト/ダークの切り替え。押すと選択肢を出す */
function themeButton() {
  const btn = h('button', { class: 'theme-btn', type: 'button', title: '画面の明るさ', 'aria-label': '画面の明るさ', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => {
    const had = document.getElementById('theme-menu');
    closeMenus();
    if (had) return;
    btn.setAttribute('aria-expanded', 'true');
    $bar.append(h('div', { id: 'theme-menu', role: 'menu', 'aria-label': '画面の明るさ' },
      [['light', 'ライト'], ['dark', 'ダーク'], ['auto', '端末に合わせる']].map(([v, label]) =>
        h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(window.theme.get() === v), onclick: () => {
          window.theme.set(v);
          closeMenus();
          btn.focus();
        } }, label))));
  } });
  btn.append(themeIcon());
  return btn;
}
const themeIcon = () => icon(document.documentElement.dataset.theme);
new MutationObserver(() => document.querySelector('.theme-btn')?.replaceChildren(themeIcon())).observe(document.documentElement, { attributeFilter: ['data-theme'] });

function listBar(title) {
  document.title = title;
  $bar.replaceChildren(h('div', { class: 'bar-row' },
    h('h1', {}, title),
    h('div', { class: 'bar-actions' },
      h('button', { class: 'refresh', type: 'button', title: '更新を確認', onclick: refresh },
        h('span', { class: 'status', 'aria-live': 'polite' }, status), icon('refresh')),
      themeButton())));
}

/* ---------- 一覧 ---------- */

const time = (a) => a.created?.slice(-5).replace(/^ /, '') ?? '';
const sampleTag = (a) => a.sample && h('span', { class: 'tag' }, 'サンプル');
const unread = (a) => !read.has(a.id) && h('span', { class: 'sr' }, '未読');

const badge = (a) => h('span', { class: `badge ${a.edition}` }, icon(a.edition), a.label);

function row(a, title = a.label) {
  return h('a', { class: `row${read.has(a.id) ? ' read' : ''}`, href: `#/a/${a.id}` },
    h('span', { class: `tile ${a.edition}` }, icon(a.edition)),
    h('span', { class: 'row-text' },
      h('span', { class: 'row-head' }, h('b', {}, title), time(a) && !a.digest && h('span', {}, time(a)),
        h('span', { class: 'dot' }), unread(a)),
      h('span', { class: 'lead' }, a.lead || '(サマリーなし)')));
}

function byDay(list) {
  const days = Map.groupBy ? Map.groupBy(list, (a) => a.date) : list.reduce(
    (m, a) => m.set(a.date, [...(m.get(a.date) ?? []), a]), new Map());
  return [...days.values()].map((items) => h('section', {},
    h('h2', { class: 'day' }, items[0].dayText, sampleTag(items[0])), h('div', { class: 'card' }, items.map((a) => row(a)))));
}

/** 大きく見せるカード。最新の便と、最新のまとめで使う */
function hero(a, summary) {
  return h('a', { class: 'latest', href: `#/a/${a.id}` },
    h('div', { class: 'latest-head' }, badge(a), !read.has(a.id) && h('span', { class: 'new' }, '未読'), sampleTag(a)),
    h('h2', {}, a.dateText, time(a) && !a.digest && h('span', {}, `${time(a)} 作成`)),
    summary?.length
      ? h('ol', {}, summary.map((s) => h('li', {}, h('span', {}, s))))
      : h('p', { class: 'note' }, 'サマリーを読み取れませんでした。本文を開いて確認してください。'),
    h('span', { class: 'more' }, a.digest ? 'まとめを読む' : '記事を読む', icon('go')));
}

/** 主要な数字。上げ下げの色分けはしない */
function numbersCard({ id, rows }) {
  const a = parseName(id);
  return h('section', { class: 'numbers', 'aria-label': '主要な数字' },
    h('dl', {}, rows.map(([name, value, change, at]) => h('div', {},
      h('dt', {}, name), h('dd', { class: 'val' }, value || '未確認'),
      change && h('dd', {}, change), at && h('dd', { class: 'at' }, at)))),
    h('p', { class: 'meta' }, `${a.dateText.replace(/^\d+年/, '')} ${a.label}の時点`));
}

/** 届くはずの便がないことを知らせる。古い一覧で判断しないよう、最新を取得できたときだけ出す */
function showMissing() {
  const el = document.getElementById('missing');
  if (!el) return;
  const list = synced ? missingEditions(Date.now(), index.articles) : [];
  el.replaceChildren(...(list.length ? [
    h('b', {}, `${list.map((m) => `${m.dayText.replace(/^\d+年/, '')}の${m.label}`).join('、')}が届いていません`),
    '要約メールが届いていれば、アプリへの保存で止まっています。メールもなければ、要約の作成で止まっています。',
  ] : []));
}

const shortDay = (date) => parseName(`${date}-noon`).dayText.replace(/^\d+年/, '');

function eventRow(e, when) {
  const figures = [e.forecast && `予想 ${e.forecast}`, e.previous && `前回 ${e.previous}`].filter(Boolean);
  const links = inline(e.src ?? '').filter((t) => t.k === 'link');
  return h('div', { class: 'event' }, h('span', { class: 'when' }, when),
    h('div', {}, h('b', {}, e.name), figures.map((f) => h('span', { class: 'meta' }, f)), tokens(links)));
}

/** ホームに出す直近の予定 */
function eventsCard() {
  const next = index.events.filter((e) => eventTime(e) >= Date.now());
  if (!next.length) return [];
  return [h('section', {}, h('h2', { class: 'day' }, '今後の予定'), h('div', { class: 'card events' },
    next.slice(0, 3).map((e) => eventRow({ ...e, src: '' }, [shortDay(e.date), e.time && h('br'), e.time])),
    h('a', { class: 'all', href: '#/events' }, `すべての予定(${next.length}件)`, icon('go'))))];
}

function renderEvents() {
  document.title = '今後の予定';
  $bar.replaceChildren(h('div', { class: 'bar-row' }, h('a', { href: '#/' }, icon('back'), 'ホーム'), h('h1', {}, '今後の予定'), themeButton()));
  const today = jstDate(Date.now());
  const days = new Map();
  for (const e of index.events) if (e.date >= today) days.set(e.date, [...(days.get(e.date) ?? []), e]);
  $main.replaceChildren(h('p', { class: 'note' }, days.size ? '日本時間。記事に出てきた予定をまとめたもので、変更されることがあります。' : '予定はまだありません。'),
    ...[...days].map(([date, list]) => h('section', {}, h('h2', { class: 'day' }, parseName(`${date}-noon`).dayText, date === today && h('span', { class: 'tag' }, '今日')),
      h('div', { class: 'card events' }, list.map((e) => eventRow(e, e.time))))));
}

let daysShown = PAGE_DAYS;
function renderHome() {
  listBar('マーケットニュース');
  const latest = index.articles.find((a) => a.id === index.latest) ?? index.articles[0];
  if (!latest) {
    $main.replaceChildren(h('p', { class: 'note' }, index.failed
      ? '記事一覧を取得できませんでした。通信できる場所で、右上の表示を押すと再取得します。'
      : '記事はまだありません。'));
    return;
  }
  const days = byDay(index.articles.filter((a) => a !== latest));
  $main.replaceChildren(h('div', { id: 'missing', role: 'status' }), ...(index.numbers ? [numbersCard(index.numbers)] : []), hero(latest, index.summary), ...eventsCard(), ...days.slice(0, daysShown));
  showMissing();
  if (days.length > daysShown) {
    $main.append(h('button', { class: 'wide', type: 'button', onclick: () => {
      daysShown += PAGE_DAYS;
      render({ keepScroll: true });
    } }, 'さらに前の記事を表示'));
  }
}

/** 1つだけ選べる横並びのボタン */
function segmented(name, legend, options, current, onpick) {
  return h('fieldset', { class: 'filter' }, h('legend', { class: 'sr' }, legend),
    options.map(([value, label]) => h('label', {},
      h('input', { type: 'radio', name, value, checked: current === value, onchange: () => onpick(value) }),
      h('span', {}, label))));
}

/* ---------- まとめ ---------- */

let digestKind = 'weekly';
function renderDigest() {
  listBar('まとめ');
  const [latest, ...rest] = index.articles.filter((a) => a.edition === digestKind);
  $main.replaceChildren(
    segmented('digest', 'まとめの期間', [['weekly', '1週間'], ['monthly', '1か月']], digestKind, (v) => {
      digestKind = v;
      renderDigest();
      $main.querySelector('input:checked').focus({ preventScroll: true });
    }),
    latest ? hero(latest, latest.summary) : h('p', { class: 'note' }, digestKind === 'weekly'
      ? '1週間のまとめはまだありません。毎週土曜の朝に作成されます。'
      : '1か月のまとめはまだありません。毎月1日の朝に、前の月の分が作成されます。'),
    rest.length > 0 && h('h2', { class: 'day' }, '過去のまとめ'),
    rest.length > 0 && h('div', { class: 'card' }, rest.map((a) => row(a, a.dateText))));
}

/* ---------- 分野別 ---------- */

let period = 7;
const PERIODS = [[7, '1週間'], [31, '1か月'], [0, 'すべて']];

async function loadTopicItems() {
  const newest = index.articles[0]?.date;
  const from = period && newest
    ? new Date(Date.parse(newest) - (period - 1) * 864e5).toISOString().slice(0, 10) : '';
  const byId = new Map(index.articles.map((a) => [a.id, a]));
  const wanted = index.topics.filter((t) => t.m >= from.slice(0, 7));
  const loaded = await Promise.all(wanted.map((t) => loadShard('topics', t).catch(() => null)));
  const items = loaded.flatMap((x) => x ?? []).flatMap(({ id, s }) => {
    const a = byId.get(id);
    return a && a.date >= from ? s.map(([section, md, topics]) => ({ a, section, md, topics })) : [];
  });
  return { items, missing: loaded.filter((x) => !x).length };
}

/** 分野別の1項目。見出しがあれば見出しだけ、なければ文章の先頭3行を見せる */
function topicItem({ a, section, md }) {
  const { head, body } = splitHead(md);
  const links = inline(body).filter((t) => t.k === 'link');
  const text = h('p', { class: head ? '' : 'clip', hidden: !!head }, lead(body));
  const labels = head ? ['詳しく', '閉じる'] : ['続きを表示', '閉じる'];
  let on = false;
  const open = h('button', { class: 'open', type: 'button', 'aria-expanded': 'false', onclick: () => {
    on = !on;
    if (head) text.hidden = !on;
    else text.classList.toggle('clip', !on);
    open.setAttribute('aria-expanded', String(on));
    open.textContent = labels[+on];
  } }, labels[0]);
  return h('div', { class: 'item' }, head && h('h3', {}, head), text,
    links.length > 0 && h('div', { class: 'srcs' }, tokens(links)),
    h('div', { class: 'acts' }, h('a', { class: 'from', href: `#/a/${a.id}?s=${section}` }, badge(a), '記事で読む'), open));
}

async function renderTopics({ id }, isCurrent, y) {
  const topic = TOPICS.find((t) => t.id === id);
  if (topic) {
    document.title = topic.label;
    $bar.replaceChildren(h('div', { class: 'bar-row' }, h('a', { href: '#/topics' }, icon('back'), '分野'), h('h1', {}, topic.label), themeButton()));
  } else listBar('分野別');
  const $out = h('div', {}, h('p', { class: 'note' }, '読み込み中です。'));
  $main.replaceChildren(segmented('period', '期間', PERIODS, period, (v) => { period = v; show(); }), $out);

  async function show(restoreY = 0) {
    const asked = period;
    const { items, missing } = await loadTopicItems();
    if (!isCurrent() || asked !== period) return;
    const warn = missing > 0 && h('p', { class: 'note' }, `${missing}か月分は取得できませんでした。`);
    if (topic) {
      const hits = items.filter((x) => x.topics.includes(id));
      const days = new Map();
      for (const x of hits) days.set(x.a.date, [...(days.get(x.a.date) ?? []), x]);
      const LIMIT = 60; // 日数
      $out.replaceChildren(...[
        h('p', { class: 'note', role: 'status' }, hits.length ? `${hits.length}件` : 'この期間に該当する項目はありません。'), warn,
        ...[...days.values()].slice(0, LIMIT).map((list) => h('section', {},
          h('h2', { class: 'day' }, list[0].a.dayText, sampleTag(list[0].a)),
          h('div', { class: 'card' }, list.map(topicItem)))),
        days.size > LIMIT && h('p', { class: 'note' }, `新しい${LIMIT}日分を表示しています。古いものは検索で探せます。`),
      ].filter(Boolean));
      // 3行に収まっているものには「続きを表示」を出さない
      for (const p of $out.querySelectorAll('.clip')) {
        if (p.scrollHeight <= p.clientHeight + 2) p.parentElement.querySelector('.open').remove();
      }
    } else {
      const count = (t) => items.filter((x) => x.topics.includes(t.id)).length;
      const groups = [...new Set(TOPICS.map((t) => t.group))];
      $out.replaceChildren(...[warn, ...groups.map((g) => h('section', {}, h('h2', { class: 'day' }, g),
        h('div', { class: 'grid' }, TOPICS.filter((t) => t.group === g).map((t) => {
          const n = count(t);
          return h('a', { class: `topic${n ? '' : ' none'}`, href: `#/topics/${t.id}` }, h('b', {}, t.label), h('span', {}, `${n}件`));
        }))))].filter(Boolean));
    }
    if (restoreY) scrollTo(0, restoreY);
  }
  await show(y);
}

function renderSaved() {
  listBar('保存した記事');
  const list = index.articles.filter((a) => stars.has(a.id));
  $main.replaceChildren(...(list.length ? byDay(list)
    : [h('p', { class: 'note' }, '保存した記事はありません。記事の右上にある星を押すと、ここに並びます。')]));
}

/* ---------- 記事 ---------- */

const tokens = (list) => list.map((t) => {
  if (t.k === 'text') return t.s;
  if (t.k === 'br') return h('br');
  if (t.k === 'code') return h('code', {}, t.s);
  if (t.k === 'b') return h('strong', {}, tokens(t.c));
  return h('a', { class: 'src', href: t.url, target: '_blank', rel: 'noopener noreferrer' }, t.s);
});
// 出典が続くときは1つずつ改行せず、横に並べる
const rich = (s) => tokens(inline(s).filter((t, i, all) =>
  !(t.k === 'br' && all[i - 1]?.k === 'link' && all[i + 1]?.k === 'link')));

function block(b) {
  if (b.t === 'h') return h('h3', {}, rich(b.s));
  if (b.t === 'code') return h('pre', {}, b.s);
  if (b.t === 'list') {
    return h(b.start ? 'ol' : 'ul', { start: b.start > 1 && b.start },
      b.items.map((i) => {
        const { head, body } = splitHead(i.s);
        return h('li', { class: isKnown(i.s) && 'known' }, head && h('strong', { class: 'hl' }, head), rich(body), i.sub.map(block));
      }));
  }
  if (b.t === 'table') {
    const [head, ...rows] = b.rows;
    return h('div', { class: 'scroll', tabindex: '0' }, h('table', {},
      h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, rich(c))))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { class: c.length <= 8 && 'short' }, rich(c))))))));
  }
  return h('p', {}, rich(b.s));
}

function pager(id) {
  // まとめは同じ種類どうし、通常の便は通常の便どうしで移動する
  const me = index.articles.find((a) => a.id === id);
  const list = index.articles.filter((a) => (me?.digest ? a.edition === me.edition : !a.digest));
  const i = list.indexOf(me);
  const link = (a, cls, text) => a && h('a', { class: cls, href: `#/a/${a.id}` },
    h('span', {}, text), `${a.dateText.replace(/^\d+年/, '')} ${a.label}`);
  return h('nav', { class: 'pager', 'aria-label': '前後の便' },
    link(list[i + 1], 'prev', me?.digest ? '前のまとめ' : '前の便'),
    i > 0 && link(list[i - 1], 'next', me?.digest ? '次のまとめ' : '次の便'));
}

function starButton(id) {
  const label = h('span', {});
  const btn = h('button', { class: 'star', type: 'button', onclick: () => { stars.set(id, !stars.has(id)); show(); } }, icon('star'), label);
  const show = () => {
    btn.setAttribute('aria-pressed', stars.has(id));
    label.textContent = stars.has(id) ? '保存済み' : '保存';
  };
  show();
  return btn;
}

function jump(el) {
  if (el.tagName === 'DETAILS') el.open = true;
  el.scrollIntoView();
}

function closeMenus() {
  for (const el of $bar.querySelectorAll('#toc, #theme-menu')) el.remove();
  for (const el of $bar.querySelectorAll('[aria-expanded]')) el.setAttribute('aria-expanded', 'false');
}
addEventListener('click', (e) => { if (!$bar.contains(e.target)) closeMenus(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

function articleBar(id, sections) {
  const toc = sections.length > 0 && h('button', { class: 'toc-btn', type: 'button', 'aria-expanded': 'false', onclick: (e) => {
    const had = document.getElementById('toc');
    closeMenus();
    if (had) return;
    e.currentTarget.setAttribute('aria-expanded', 'true');
    $bar.append(h('div', { id: 'toc' }, sections.map(({ title, el }) =>
      h('button', { type: 'button', onclick: () => { closeMenus(); jump(el); } }, title))));
  } }, icon('toc'), '目次');
  $bar.replaceChildren(h('div', { class: 'bar-row' },
    h('a', { href: lastList }, icon('back'), { '#/search': '検索', '#/saved': '保存', '#/digest': 'まとめ', '#/events': '予定' }[lastList] ?? (lastList.startsWith('#/topics') ? '分野' : '一覧')),
    h('div', { class: 'bar-actions' }, toc, id && starButton(id), themeButton())));
}

let hideKnown = false; // 記事を移っても選択を保つ
/** 前の便から変わっていない項目を隠すボタン。サマリーは隠さない */
function knownButton(article, n) {
  const btn = h('button', { class: 'known-btn', type: 'button', onclick: () => { hideKnown = !hideKnown; show(); } });
  const show = () => {
    article.classList.toggle('hide-known', hideKnown);
    btn.setAttribute('aria-pressed', String(hideKnown));
    btn.textContent = hideKnown ? `既報${n}件を隠しています` : `既報${n}件を隠す`;
  };
  show();
  return btn;
}

async function renderArticle({ id, section }, isCurrent) {
  const a = index.articles.find((x) => x.id === id);
  articleBar(a?.id, []);
  if (!a) {
    document.title = '記事が見つかりません';
    $main.replaceChildren(h('p', { class: 'note' }, 'この記事は見つかりませんでした。削除されたか、まだ一覧に届いていません。'));
    return;
  }
  document.title = `${a.label} ${a.dateText}`;
  $main.replaceChildren(h('p', { class: 'note' }, '読み込み中です。'));
  let md;
  try {
    md = await getVersioned(`news/${a.id}.md`, a.hash);
  } catch {
    if (!isCurrent()) return;
    $main.replaceChildren(
      h('p', { class: 'note' }, 'この記事を取得できませんでした。オフラインで読めるのは、一度開いた記事だけです。'),
      h('button', { class: 'wide', type: 'button', onclick: () => render() }, 'もう一度読み込む'), pager(a.id));
    return;
  }
  if (!isCurrent()) return;

  const toc = [];
  let body;
  try {
    body = parseArticle(md).sections.map((s) => {
      const content = h('div', { class: 'body' }, s.blocks.map(block));
      if (!s.title) return h('section', { class: 'plain' }, content);
      const el = h('details', { class: `sec${/サマリ|要約/.test(s.title) ? ' sum' : ''}`, open: true }, h('summary', {}, h('h2', {}, s.title)), content);
      toc.push({ title: s.title, el });
      return el;
    });
  } catch {
    body = [h('div', { class: 'body' }, h('pre', {}, md))];
  }
  if (!body.length) body = [h('p', { class: 'note' }, 'この記事は本文が空です。')];
  articleBar(a.id, toc);
  for (const el of body) {
    if (el.classList.contains('sum')) for (const li of el.querySelectorAll('.known')) li.classList.remove('known');
  }
  const article = h('article', { class: 'article' },
    h('header', {},
      h('div', { class: 'latest-head' }, badge(a), sampleTag(a)),
      h('h1', {}, a.dateText),
      h('p', { class: 'meta' }, a.created ? `作成 ${a.created}` : '作成時刻の記載なし')),
    body, pager(a.id));
  const known = article.querySelectorAll('li.known').length;
  for (const el of body) {
    // 中身がすべて既報の節は、見出しごと隠す
    const parts = [...el.querySelectorAll('.body > *')].flatMap((x) => (/^[UO]L$/.test(x.tagName) ? [...x.children] : [x]));
    el.classList.toggle('all-known', parts.length > 0 && parts.every((x) => x.classList.contains('known')));
  }
  // 検索や分野別から特定の節を開いたときは、隠さずに見せる
  if (section !== null) hideKnown = false;
  if (known) article.querySelector('header').append(knownButton(article, known));
  $main.replaceChildren(article);
  read.set(a.id, true);
  const target = section !== null && $main.querySelectorAll('.article > section, .article > details')[+section];
  if (target) jump(target);
}

/* ---------- 検索 ---------- */

const query = { text: '', edition: '' };
const shards = new Map(); // 月 -> { hash, items }
let searchId = 0;

const fold = (s) => s.normalize('NFKC');
function terms() {
  return fold(query.text).toLowerCase().split(/\s+/).filter(Boolean);
}

async function loadShard(name, { m, hash }) {
  const key = `${name}-${m}`;
  const have = shards.get(key);
  if (have?.hash === hash) return have.items;
  const items = JSON.parse(await getVersioned(`data/${key}.json`, hash));
  if (name === 'search') for (const it of items) it.s = it.s.map(([t, lines]) => [fold(t), lines.map(fold)]);
  shards.set(key, { hash, items });
  return items;
}

function highlight(text, words) {
  const low = text.toLowerCase();
  const first = Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0));
  const from = Math.max(0, first - 24);
  const cut = text.slice(from, from + 110);
  const out = [from > 0 ? '…' : ''];
  const lowCut = cut.toLowerCase();
  let pos = 0;
  while (pos < cut.length) {
    let at = -1;
    let len = 0;
    for (const w of words) {
      const i = lowCut.indexOf(w, pos);
      if (i >= 0 && (at < 0 || i < at || (i === at && w.length > len))) { at = i; len = w.length; }
    }
    if (at < 0) break;
    out.push(cut.slice(pos, at), h('mark', {}, cut.slice(at, at + len)));
    pos = at + len;
  }
  out.push(cut.slice(pos), from + 110 < text.length ? '…' : '');
  return out;
}

/** すべての語を含む記事を探し、語が出てくる行を2行まで抜き出す */
function match(item, words) {
  const all = item.s.flatMap(([t, l]) => [t, ...l]).join('\n').toLowerCase();
  if (!words.every((w) => all.includes(w))) return null;
  const lines = [];
  item.s.forEach(([title, body], section) => {
    for (const text of [title, ...body]) {
      const score = words.filter((w) => text.toLowerCase().includes(w)).length;
      if (score) lines.push({ section, title: text === title ? '' : title, text, score });
    }
  });
  return lines.sort((x, y) => y.score - x.score).slice(0, 2);
}

async function runSearch(restoreY = 0) {
  const mine = ++searchId;
  const $out = document.getElementById('results');
  if (!$out) return;
  const words = terms();
  if (!words.length) {
    $out.replaceChildren(h('p', { class: 'note' }, 'キーワードを空白で区切ると、すべてを含む記事に絞り込みます。'));
    return;
  }
  const byId = new Map(index.articles.map((a) => [a.id, a]));
  const loaded = await Promise.all(index.search.map((s) => loadShard('search', s).catch(() => null)));
  if (mine !== searchId || !$out.isConnected) return;
  const hits = loaded.flatMap((items) => items ?? [])
    .map((it) => ({ a: byId.get(it.id), it }))
    .filter(({ a }) => a && (!query.edition || (query.edition === 'digest' ? a.digest : a.edition === query.edition)))
    .map(({ a, it }) => ({ a, lines: match(it, words) }))
    .filter((x) => x.lines);
  const missing = loaded.filter((x) => !x).length;
  const LIMIT = 100;
  $out.replaceChildren(
    h('p', { class: 'note', role: 'status' },
      hits.length ? `${hits.length}件の記事` : '見つかりませんでした。',
      hits.length > LIMIT && `(新しい${LIMIT}件を表示)`,
      missing > 0 && ` ${missing}か月分は取得できず、検索の対象外です。`),
    ...hits.slice(0, LIMIT).map(({ a, lines }) => h('a', { class: 'hit', href: `#/a/${a.id}?s=${lines[0].section}` },
      h('span', { class: 'hit-head' }, badge(a), h('b', {}, a.dateText), sampleTag(a)),
      lines.map((l) => h('p', {}, l.title && h('span', {}, l.title), highlight(l.text, words))))));
  if (restoreY) scrollTo(0, restoreY);
}

function renderSearch() {
  listBar('検索');
  let timer;
  const search = () => runSearch();
  const options = [['', 'すべて'], ['morning', '朝刊'], ['noon', '昼報'], ['evening', '夕刊'], ['digest', 'まとめ']];
  const input = h('input', { id: 'q', type: 'search', placeholder: '記事の本文から探す', 'aria-label': 'キーワード',
    autocomplete: 'off', enterkeyhint: 'search',
    oninput: (e) => { query.text = e.target.value; clearTimeout(timer); timer = setTimeout(search, 200); },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); } });
  input.value = query.text;
  $main.replaceChildren(input,
    segmented('edition', '便で絞り込む', options, query.edition, (v) => { query.edition = v; search(); }),
    h('div', { id: 'results' }));
  runSearch(scrolls.get('#/search'));
}

/* ---------- 起動 ---------- */

let appUpdated = false;
function onReturn() {
  if (document.visibilityState !== 'visible') return;
  // アプリ自体が新しくなっていたら、記事を読んでいないときに入れ替える
  if (appUpdated && parseRoute().name !== 'article') return location.reload();
  refresh();
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
}
document.addEventListener('visibilitychange', onReturn);
addEventListener('pageshow', (e) => { if (e.persisted) onReturn(); });
addEventListener('online', onReturn);
addEventListener('offline', () => setStatus('オフライン'));

if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { appUpdated = had; });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});

current = location.hash.split('?')[0] || '#/';
render();
// 端末の控えがあれば先に表示し、並行して最新を取りに行く
const fresh = refresh();
openCache().then((c) => c?.match('data/index.json')).then((r) => r?.json()).then((d) => {
  if (d && (!index || index.failed)) {
    index = validIndex(d);
    render();
  }
}).catch(() => {});
await fresh;
