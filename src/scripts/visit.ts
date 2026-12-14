// 名刺の QR（/?r=card）から来た数を数える印の形。ページの送る側（visit-beacon.ts）・Worker・読み出しのスクリプトがこの1つを使う。
// 設計は ~/Joifup/notes/document/054-joifup-site-as-card-landing-design.md 8.（fde の tasks/103 を小さく真似たもの）。

export const VISIT_PATH = "/api/v";
export const VISIT_PARAM = "r";
// 外から好きな値を書き込めないよう、受け付ける印を決め打ちにする。
export const VISIT_TOKENS = ["card"] as const;
export type VisitToken = (typeof VISIT_TOKENS)[number];

export const isVisitToken = (value: unknown): value is VisitToken => typeof value === "string" && (VISIT_TOKENS as readonly string[]).includes(value);

export function visitBody(search: string, pathname: string): string | null {
  const r = new URLSearchParams(search).get(VISIT_PARAM);
  if (!isVisitToken(r)) return null;
  return JSON.stringify({ r, path: pathname });
}

export type VisitStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

const sentKey = (r: string) => `visit-sent:${r}`;

// 事業のサイトや /projects に移ってから「戻る」で読み直されると二重に数えるので、同じタブでは1回だけ送る。
// sessionStorage が使えないときは数え過ぎの方を取る（数え漏らすより害が小さい）。
export function sendVisit(loc: { search: string; pathname: string }, storage: VisitStorage | null, beacon: (url: string, body: string) => boolean): boolean {
  const body = visitBody(loc.search, loc.pathname);
  if (body === null) return false;
  const key = sentKey(new URLSearchParams(loc.search).get(VISIT_PARAM)!);
  try {
    if (storage?.getItem(key) === "1") return false;
  } catch {
    // 読めなければ送る
  }
  const ok = beacon(VISIT_PATH, body);
  if (ok) {
    try {
      storage?.setItem(key, "1");
    } catch {
      // 書けなくても送ったことは変わらない
    }
  }
  return ok;
}
