// 「最近書いたもの」の規則のうち、純粋な部分。ビルドのとき（writing-feed.ts）とブラウザ（scripts/writing-live.ts）の両方が読む。
// ブラウザの束に入るので、node: の import や Node 専用の API（Buffer など）を置かない。
export type WritingItem = { title: string; url: string; date: string };
export type RawEntry = { title: unknown; link: unknown; pubDate: unknown };

export const BLOG_ORIGIN = "https://blog.joifup.com";
export const LIMIT = 3;
export const MAX_BYTES = 1_048_576;

// sv-SE の書式は YYYY-MM-DD になる。
const JST_DATE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });

export function formatJstDate(time: number): string {
  return JST_DATE.format(new Date(time));
}

// フィードの中身をそのままリンクにしない。blog の上のページだけを許す。
export function blogUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    if (url.username !== "" || url.password !== "") return null;
    return url.origin === BLOG_ORIGIN ? url.href : null;
  } catch {
    return null;
  }
}

// 取り出した題・リンク・日付から、使える項目を新しい順に LIMIT 件まで選ぶ。
export function selectItems(raw: readonly RawEntry[]): WritingItem[] {
  const items: { title: string; url: string; time: number }[] = [];
  for (const { title, link, pubDate } of raw) {
    const url = blogUrl(link);
    const time = typeof pubDate === "string" ? Date.parse(pubDate) : Number.NaN;
    if (typeof title !== "string" || title.trim() === "" || url === null || Number.isNaN(time)) continue;
    items.push({ title: title.trim(), url, time });
  }
  return items
    .sort((a, b) => b.time - a.time)
    .slice(0, LIMIT)
    .map(({ title, url, time }) => ({ title, url, date: formatJstDate(time) }));
}

// DTD（DOCTYPE・ENTITY）を持つフィードは読まない。エンティティの展開で本文が膨らむ攻撃と、見た目と中身が違うフィードを避ける。RSS には要らない。
export function hasDtd(xml: string): boolean {
  return /<!(?:DOCTYPE|ENTITY)/i.test(xml);
}

export function sameItems(a: readonly WritingItem[], b: readonly WritingItem[]): boolean {
  return a.length === b.length && a.every((x, i) => x.title === b[i].title && x.url === b[i].url && x.date === b[i].date);
}

// 本文を上限つきで読む。超えたら読むのをやめて取り消し、null を返す。
export async function readCapped(res: Response, maxBytes: number = MAX_BYTES): Promise<string | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (res.body === null) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
