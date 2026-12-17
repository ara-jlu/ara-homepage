import { resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../src/security-headers";
import { serveDir } from "./support/serve";

type Site = { url: string; close(): Promise<void> };
let browser: Browser;
let site: Site;
let nofeed: Site;
const contexts: BrowserContext[] = [];
const errors: Error[] = [];
const csp = { "Content-Security-Policy": SECURITY_HEADERS["Content-Security-Policy"] };

beforeAll(async () => {
  browser = await chromium.launch();
  site = await serveDir(resolve(import.meta.dirname, "../dist-test"), csp);
  nofeed = await serveDir(resolve(import.meta.dirname, "../dist-test-nofeed"), csp);
});
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  errors.length = 0;
});
afterAll(async () => {
  await browser.close();
  await site.close();
  await nofeed.close();
});

const rss = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items}</channel></rss>`;
const item = (title: string, link: string, date: string) => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`;
const NEW = item("新しい記事", "https://blog.joifup.com/new", "Mon, 23 Nov 2026 00:00:00 +0900");
// ビルドに使ったフィクスチャ（test/fixtures/feed.xml）のうち、表に出る3件と同じ内容
const SAME = rss(
  item("Q&amp;A の記事", "https://blog.joifup.com/qa", "Tue, 17 Nov 2026 00:00:00 +0900") +
    item("CDATA の記事 &amp; 記号", "https://blog.joifup.com/cdata", "Sun, 15 Nov 2026 00:00:00 +0900") +
    item("真ん中の記事", "https://blog.joifup.com/mid", "Tue, 10 Nov 2026 00:00:00 +0900"),
);

type Feed = { status?: number; body?: string; abort?: boolean };

// ページを開いてフィードの要求を差し替える。外への通信は止める。戻り値の requests は、フィードへの要求の数と中身。
async function open(base: Site, feed: Feed, size = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport: size, reducedMotion: "reduce" });
  contexts.push(ctx);
  // credentials: "omit" が外れたら Cookie が付くように、blog のオリジンに Cookie を仕込んでおく
  await ctx.addCookies([{ name: "seed", value: "1", domain: "blog.joifup.com", path: "/", secure: true, sameSite: "None" }]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e));
  const requests: { credentials: string | null; origin: string | null }[] = [];
  // 既定の credentials（same-origin）でもクロスオリジンには Cookie が付かないので、Cookie だけでは省略を検出できない。fetch に渡された値を直接記録する。
  await page.addInitScript(() => {
    const w = window as unknown as { __creds: unknown[] };
    w.__creds = [];
    const orig = window.fetch.bind(window);
    window.fetch = (input, init) => (w.__creds.push(init?.credentials ?? null), orig(input, init));
  });
  await page.route(/^https:\/\//, (r) => r.abort());
  await page.route("https://blog.joifup.com/rss.xml", async (r) => {
    const h = await r.request().allHeaders();
    requests.push({ credentials: h["cookie"] ?? null, origin: h["origin"] ?? null });
    if (feed.abort) return r.abort();
    await r.fulfill({ status: feed.status ?? 200, contentType: "application/rss+xml", headers: { "access-control-allow-origin": base.url }, body: feed.body ?? "" });
  });
  await page.goto(base.url + "/");
  return { page, requests };
}

const scrollToWriting = (page: Page) => page.evaluate(() => document.getElementById("writing")!.scrollIntoView());
const rows = (page: Page) => page.$$eval("#writing .log a", (as) => as.map((a) => ({ href: a.getAttribute("href"), tt: a.querySelector(".tt")!.textContent, date: a.querySelector("time")!.textContent })));
const html = (page: Page) => page.$$eval("#writing .log a", (as) => as.map((a) => a.outerHTML));
const settle = (page: Page) => page.waitForTimeout(600);

describe("最近書いたもの（ブラウザでの更新）", () => {
  it("新しい記事があれば3件を置き換え、行のマークアップはビルドのものと同じ", async () => {
    const { page, requests } = await open(site, { body: rss(NEW + SAME.slice(SAME.indexOf("<item>"), SAME.indexOf("</channel>"))) });
    const before = await html(page);
    expect(before).toHaveLength(3);
    await scrollToWriting(page);
    await page.waitForFunction(() => document.querySelector("#writing .log a")!.getAttribute("href") === "https://blog.joifup.com/new");
    expect((await rows(page)).map((r) => r.href)).toEqual(["https://blog.joifup.com/new", "https://blog.joifup.com/qa", "https://blog.joifup.com/cdata"]);
    const after = await html(page);
    // 変わらない記事の行は、ビルドの行と1文字も違わない（クラス・属性・target/rel・data-hot）
    expect(after.slice(1)).toEqual(before.slice(0, 2));
    expect(after[0]).toBe(before[0].replace("https://blog.joifup.com/qa", "https://blog.joifup.com/new").replace("Q&amp;A の記事", "新しい記事").replace("2026-11-17", "2026-11-23"));
    expect(requests).toHaveLength(1);
    expect(requests[0].credentials).toBeNull();
    expect(await page.evaluate(() => (window as unknown as { __creds: unknown[] }).__creds)).toEqual(["omit"]);
    expect(requests[0].origin).toBe(site.url);
    expect(errors).toEqual([]);
  });

  it("画面に近づくまでは要求しない", async () => {
    const { page, requests } = await open(site, { body: SAME });
    await settle(page);
    expect(requests).toHaveLength(0);
    await scrollToWriting(page);
    await page.waitForFunction(() => true);
    await expect.poll(() => requests.length).toBe(1);
  });

  it("同じ内容なら DOM に触れない", async () => {
    const { page, requests } = await open(site, { body: SAME });
    await page.evaluate(() => {
      (document.querySelector("#writing .log") as unknown as { __mark: number }).__mark = 1;
      document.querySelectorAll("#writing .log a").forEach((a, i) => ((a as unknown as { __mark: number }).__mark = i));
    });
    await scrollToWriting(page);
    await expect.poll(() => requests.length).toBe(1);
    await settle(page);
    expect(await page.evaluate(() => [...document.querySelectorAll("#writing .log a")].map((a) => (a as unknown as { __mark?: number }).__mark))).toEqual([0, 1, 2]);
  });

  const unchanged: [string, Feed][] = [
    ["通信の失敗（今の本番と同じ）", { abort: true }],
    ["HTTP のエラー", { status: 503, body: "x" }],
    ["壊れた XML", { body: "<rss><channel><item><title>x" }],
    ["XML でない本文", { body: "<html><body>hi</body></html>" }],
    ["項目が0件", { body: rss("") }],
    ["全部が不正な項目", { body: rss(item("x", "https://evil.example/x", "Mon, 23 Nov 2026 00:00:00 +0900") + item("y", "javascript:alert(1)", "Mon, 23 Nov 2026 00:00:00 +0900")) }],
    ["上限（1MB）を超える本文", { body: rss(NEW) + " ".repeat(1_048_577) }],
  ];
  it.each(unchanged)("%s のときは、ビルドの一覧のまま・再試行しない・例外を出さない", async (_label, feed) => {
    const { page, requests } = await open(site, feed);
    const before = await html(page);
    await scrollToWriting(page);
    await expect.poll(() => requests.length).toBe(1);
    await settle(page);
    expect(await html(page)).toEqual(before);
    expect(requests).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("接頭辞つきの要素（atom:link・dc:title）は読まない", async () => {
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><item><dc:title>偽の題</dc:title><atom:link>https://blog.joifup.com/atom</atom:link><pubDate>Mon, 23 Nov 2026 00:00:00 +0900</pubDate></item><item><title>本物</title><link>https://blog.joifup.com/real</link><atom:link>https://blog.joifup.com/atom2</atom:link><dc:title>別の題</dc:title><pubDate>Mon, 23 Nov 2026 00:00:00 +0900</pubDate></item></channel></rss>`;
    const { page } = await open(nofeed, { body: xml });
    await scrollToWriting(page);
    await page.waitForSelector("#writing .log a");
    expect(await rows(page)).toEqual([{ href: "https://blog.joifup.com/real", tt: "本物", date: "2026-11-23" }]);
  });

  it("DOCTYPE や ENTITY を含むフィードは無視する", async () => {
    const body = `<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY x "展開">]><rss version="2.0"><channel>${NEW.replace("新しい記事", "&x;")}</channel></rss>`;
    const { page, requests } = await open(nofeed, { body });
    await scrollToWriting(page);
    await expect.poll(() => requests.length).toBe(1);
    await settle(page);
    expect(await page.$("#writing .log")).toBeNull();
  });

  it("有効な項目が表示中より少ないフィードでは置き換えない（一部が壊れたフィード）", async () => {
    const { page, requests } = await open(site, { body: rss(NEW + item("x", "https://evil.example/x", "Mon, 23 Nov 2026 00:00:00 +0900")) });
    const before = await html(page);
    await scrollToWriting(page);
    await expect.poll(() => requests.length).toBe(1);
    await settle(page);
    expect(await html(page)).toEqual(before);
  });

  it("敵対的なフィードでも、blog の正しい項目だけを、文字として入れる", async () => {
    const hostile = rss(
      item("&lt;img src=x onerror=&quot;window.__pwned=1&quot;&gt;", "https://blog.joifup.com/xss", "Tue, 24 Nov 2026 00:00:00 +0900") +
        item("偽ホスト", "https://blog.joifup.com.evil.example/x", "Tue, 24 Nov 2026 00:00:00 +0900") +
        item("js", "javascript:window.__pwned=1", "Tue, 24 Nov 2026 00:00:00 +0900") +
        item("資格情報", "https://u:p@blog.joifup.com/x", "Tue, 24 Nov 2026 00:00:00 +0900") +
        item("日付が壊れた", "https://blog.joifup.com/bad", "yesterday") +
        item("a", "https://blog.joifup.com/a", "Mon, 23 Nov 2026 00:00:00 +0900") +
        item("b", "https://blog.joifup.com/b", "Sun, 22 Nov 2026 00:00:00 +0900") +
        item("c", "https://blog.joifup.com/c", "Sat, 21 Nov 2026 00:00:00 +0900") +
        item("d", "https://blog.joifup.com/d", "Fri, 20 Nov 2026 00:00:00 +0900"),
    );
    const { page } = await open(site, { body: hostile });
    await scrollToWriting(page);
    await page.waitForFunction(() => document.querySelector("#writing .log a")!.getAttribute("href") === "https://blog.joifup.com/xss");
    expect(await rows(page)).toEqual([
      { href: "https://blog.joifup.com/xss", tt: '<img src=x onerror="window.__pwned=1">', date: "2026-11-24" },
      { href: "https://blog.joifup.com/a", tt: "a", date: "2026-11-23" },
      { href: "https://blog.joifup.com/b", tt: "b", date: "2026-11-22" },
    ]);
    expect(await page.$$eval("#writing .log img", (e) => e.length)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("新しい行にもホバーのリングが効く（data-hot）", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    contexts.push(ctx);
    const page = await ctx.newPage();
    await page.route(/^https:\/\//, (r) => r.abort());
    await page.route("https://blog.joifup.com/rss.xml", (r) => r.fulfill({ status: 200, contentType: "application/rss+xml", headers: { "access-control-allow-origin": site.url }, body: rss(NEW + item("b", "https://blog.joifup.com/b", "Sun, 22 Nov 2026 00:00:00 +0900") + item("c", "https://blog.joifup.com/c", "Sat, 21 Nov 2026 00:00:00 +0900")) }));
    await page.goto(site.url + "/");
    // 読み込みの幕が外れるまでは、幕がポインターを受ける
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready") && document.getElementById("boot") === null, null, { timeout: 20_000 });
    await scrollToWriting(page);
    await page.waitForFunction(() => document.querySelector("#writing .log a")!.getAttribute("href") === "https://blog.joifup.com/new");
    const box = (await page.locator("#writing .log a").first().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2 + 1);
    await expect.poll(() => page.$eval("#ring", (el) => el.classList.contains("hot"))).toBe(true);
    await page.mouse.move(2, 2);
    await expect.poll(() => page.$eval("#ring", (el) => el.classList.contains("hot"))).toBe(false);
  });

  it("置き換えで、節と文書の高さが変わらない（3行を3行に）", async () => {
    for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 800 }]) {
      const { page, requests } = await open(site, { body: rss(NEW + item("b", "https://blog.joifup.com/b", "Sun, 22 Nov 2026 00:00:00 +0900") + item("c", "https://blog.joifup.com/c", "Sat, 21 Nov 2026 00:00:00 +0900")) }, size);
      await scrollToWriting(page);
      const h = () => page.evaluate(() => [document.getElementById("writing")!.offsetHeight, document.documentElement.scrollHeight]);
      const before = await h();
      await page.waitForFunction(() => document.querySelector("#writing .log a")!.getAttribute("href") === "https://blog.joifup.com/new");
      expect(requests).toHaveLength(1);
      expect(await h()).toEqual(before);
    }
  });
});

describe("ビルドで項目が取れなかったページ", () => {
  it("一覧の箱が無く、取れたら箱を作って見える", async () => {
    const { page } = await open(nofeed, { body: rss(NEW) });
    expect(await page.$("#writing .log")).toBeNull();
    await scrollToWriting(page);
    await page.waitForSelector("#writing .log a");
    expect(await rows(page)).toEqual([{ href: "https://blog.joifup.com/new", tt: "新しい記事", date: "2026-11-23" }]);
    // 見出しの下・ボタンの上に入り、すぐに見える（.reveal の透明のままにならない）
    expect(await page.$eval("#writing .wlead + .log + .more", () => true).catch(() => false)).toBe(true);
    expect(await page.$eval("#writing .log", (el) => getComputedStyle(el).opacity)).toBe("1");
  });

  it("取れなければ、今のまま箱は出ない", async () => {
    const { page, requests } = await open(nofeed, { abort: true });
    await scrollToWriting(page);
    await expect.poll(() => requests.length).toBe(1);
    await settle(page);
    expect(await page.$("#writing .log")).toBeNull();
    expect(errors).toEqual([]);
  });
});
