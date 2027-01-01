// 予定表(news/schedule.md)の読み取りと、届くはずの便の判定。ビルドと画面の両方から使う。
import { EDITIONS, lead, parseArticle, parseName } from './parse.js';

const DAY = 864e5;
const JST = 9 * 36e5;

/** 日本時間の日付 YYYY-MM-DD */
export const jstDate = (ms) => new Date(ms + JST).toISOString().slice(0, 10);
/** 予定の時刻。時刻が決まっていなければ、その日の終わりとして扱う */
export const eventTime = ({ date, time }) => Date.parse(`${date}T${time || '23:59'}:00+09:00`);

/** 表「日付|時刻|予定|予想|前回|出典」を、日時順の一覧にする。読めない行は飛ばす */
export function parseSchedule(md) {
  const seen = new Set();
  return parseArticle(md).sections.flatMap((s) => s.blocks).filter((b) => b.t === 'table')
    .flatMap((b) => b.rows.slice(1))
    .flatMap(([date = '', rawTime = '', name = '', forecast = '', previous = '', src = '']) => {
      const text = lead(name);
      if (!parseName(`${date.trim()}-noon`) || !text) return [];
      const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(rawTime.trim());
      const e = { date: date.trim(), time: m ? `${m[1].padStart(2, '0')}:${m[2]}` : '', name: text, forecast: lead(forecast), previous: lead(previous), src: src.trim() };
      const key = `${e.date} ${e.time} ${e.name}`;
      return seen.has(key) ? [] : (seen.add(key), [e]);
    })
    .sort((a, b) => eventTime(a) - eventTime(b));
}

// 保存の予定時刻に、再確認と公開にかかる時間の余裕を足したもの(日本時間)
const SLOTS = {
  morning: { due: '08:05', on: (d) => d.getUTCDay() >= 1 },
  noon: { due: '12:35', on: (d) => d.getUTCDay() >= 1 && d.getUTCDay() <= 5 },
  evening: { due: '21:35', on: (d) => d.getUTCDay() >= 1 && d.getUTCDay() <= 5 },
  weekly: { due: '09:00', on: (d) => d.getUTCDay() === 6 },
  monthly: { due: '09:20', on: (d) => d.getUTCDate() === 1, date: (d) => new Date(d - DAY) },
};

/** 直近24時間に届くはずだったのに一覧にない便。最初の記事より前は数えない */
export function missingEditions(now, articles) {
  const ids = new Set(articles.map((a) => a.id));
  const regular = articles.filter((a) => !a.digest).map((a) => a.id).sort();
  if (!regular.length) return [];
  const first = parseName(regular.reduce((x, y) => (parseName(x).sortKey < parseName(y).sortKey ? x : y)));
  const since = Date.parse(`${first.date}T${SLOTS[first.edition].due}:00+09:00`);
  const out = [];
  for (const day of [jstDate(now - DAY), jstDate(now)]) {
    const d = new Date(`${day}T00:00:00Z`);
    for (const [edition, slot] of Object.entries(SLOTS)) {
      const due = Date.parse(`${day}T${slot.due}:00+09:00`);
      const id = `${(slot.date?.(d) ?? d).toISOString().slice(0, 10)}-${edition}`;
      if (slot.on(d) && due > since && due <= now && due > now - DAY && !ids.has(id)) {
        out.push({ id, due, label: EDITIONS[edition], dayText: parseName(`${day}-noon`).dayText });
      }
    }
  }
  return out.sort((a, b) => a.due - b.due);
}
