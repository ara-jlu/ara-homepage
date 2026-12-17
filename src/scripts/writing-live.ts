// 「最近書いたもの」を、ブラウザでもう一度 blog のフィードから作り直す。記事を公開してもサイトを作り直さないため。
// 失敗したときは何もせず、ビルドで作った一覧をそのまま残す。
import { MAX_BYTES, hasDtd, readCapped, sameItems, selectItems, type RawEntry, type WritingItem } from "../lib/writing-rules";

const FEED_URL = "https://blog.joifup.com/rss.xml";
const TIMEOUT_MS = 8_000;

function childText(parent: Element, name: string): string | null {
  // atom:link や dc:title など、接頭辞・名前空間つきの要素は拾わない
  for (const child of parent.children) if (child.localName === name && child.prefix === null && child.namespaceURI === null) return child.textContent;
  return null;
}

// fast-xml-parser はクライアントに入れない。ビルド側（writing-feed.ts の parseFeed）と同じく rss > channel > item を読む。
export function entriesFromDocument(doc: Document): RawEntry[] {
  const root = doc.documentElement;
  if (root === null || root.localName !== "rss" || doc.getElementsByTagName("parsererror").length > 0) throw new Error("invalid xml");
  const channel = [...root.children].find((el) => el.localName === "channel");
  if (channel === undefined) return [];
  return [...channel.children]
    .filter((el) => el.localName === "item")
    .map((el) => ({ title: childText(el, "title"), link: childText(el, "link"), pubDate: childText(el, "pubDate") }));
}

// ビルド時の Writing.astro の <a> と同じ作り。マークアップを変えるときは両方を直す（test/writing-live.test.ts が、ビルドの行と一致することを確かめる）。
function row(item: WritingItem): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = item.url;
  a.target = "_blank";
  a.rel = "noopener";
  a.setAttribute("data-hot", "");
  const time = document.createElement("time");
  time.textContent = item.date;
  const src = document.createElement("span");
  src.className = "src";
  src.textContent = "blog";
  const tt = document.createElement("span");
  tt.className = "tt";
  tt.textContent = item.title;
  const ar = document.createElement("span");
  ar.className = "ar";
  ar.textContent = "→";
  a.append(time, src, tt, ar);
  return a;
}

function shown(log: Element | null): WritingItem[] {
  if (log === null) return [];
  return [...log.querySelectorAll("a")].map((a) => ({
    title: a.querySelector(".tt")?.textContent ?? "",
    url: a.getAttribute("href") ?? "",
    date: a.querySelector("time")?.textContent ?? "",
  }));
}

export function render(section: Element, items: WritingItem[]): boolean {
  let log = section.querySelector(".log");
  const current = shown(log);
  // 一部だけ壊れたフィードで一覧が縮まないよう、表示中より少ない結果では置き換えない。何も出ていないときは1件で足りる。
  if (items.length === 0 || items.length < current.length || sameItems(current, items)) return false;
  if (log === null) {
    // ビルドで項目が取れず一覧の箱が無かったとき。observers() は読み込み時にある .reveal だけを見るので、後から作る箱は最初から表示した状態にする。
    log = document.createElement("div");
    log.className = "log reveal d1 on";
    const anchor = section.querySelector(".wlead") ?? section.querySelector(".more");
    if (anchor === null) return false;
    if (anchor.classList.contains("wlead")) anchor.after(log);
    else anchor.before(log);
  }
  log.replaceChildren(...items.map(row));
  return true;
}

async function refresh(section: Element): Promise<void> {
  const res = await fetch(FEED_URL, { credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return;
  const text = await readCapped(res, MAX_BYTES);
  if (text === null) return;
  if (hasDtd(text)) return;
  const items = selectItems(entriesFromDocument(new DOMParser().parseFromString(text, "application/xml")));
  render(section, items);
}

export function writingLive(): void {
  const section = document.getElementById("writing");
  if (section === null || typeof IntersectionObserver === "undefined") return;
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      // 失敗は握りつぶす（再試行しない）。ビルドの一覧が残る。
      refresh(section).catch(() => {});
    },
    { rootMargin: "400px 0px" },
  );
  io.observe(section);
}
