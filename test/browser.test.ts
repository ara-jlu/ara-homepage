import { resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../src/security-headers";
import { serveDir } from "./support/serve";

const DIST = resolve(import.meta.dirname, "../dist-test");
let browser: Browser;
let site: { url: string; close(): Promise<void> };
// テストごとに開いたコンテキストは、そのテストの後に閉じる（次のテストへ持ち越さない）。
const contexts: BrowserContext[] = [];
// ページの中で投げられた例外（pageerror）を集める。テストごとに空にする。
const errors: Error[] = [];

beforeAll(async () => {
  browser = await chromium.launch();
  site = await serveDir(DIST, { "Content-Security-Policy": SECURITY_HEADERS["Content-Security-Policy"] });
});
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  errors.length = 0;
});
afterAll(async () => {
  await browser.close();
  await site.close();
});

// 外の通信（書体・Turnstile）は止めて、テストを手元だけで完結させる。
async function open(opts: { js?: boolean; reduce?: boolean; blockMain?: boolean; width?: number; height?: number; mobile?: boolean; path?: string; before?: (page: Page) => Promise<unknown> } = {}): Promise<Page> {
  const ctx = await browser.newContext({
    javaScriptEnabled: opts.js ?? true,
    reducedMotion: opts.reduce ? "reduce" : "no-preference",
    viewport: { width: opts.width ?? 1440, height: opts.height ?? 900 },
    isMobile: opts.mobile ?? false,
    hasTouch: opts.mobile ?? false,
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e));
  await page.route(/^https:\/\//, (r) => r.abort());
  if (opts.blockMain) await page.route(/\/_astro\/.*\.js$/, (r) => r.fulfill({ status: 404, body: "" }));
  await opts.before?.(page);
  await page.goto(site.url + (opts.path ?? "/"));
  return page;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const visible = (page: Page, sel: string) =>
  page.$eval(sel, (el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.opacity === "1" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
  });

async function readable(page: Page) {
  expect(await visible(page, "#headline")).toBe(true);
  expect(await visible(page, "#win")).toBe(true);
  for (const id of ["work", "projects", "writing", "about"]) {
    expect(await page.$eval(`#${id} .mask > span`, (el) => getComputedStyle(el).transform)).toBe("none");
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // 横に流れる展示の全部のパネルが、画面の幅の中に縦に並ぶ
  const boxes = await page.$$eval("#htrack > .panel", (els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
  expect(boxes.length).toBe(3);
  for (const b of boxes) {
    expect(b.left).toBeGreaterThanOrEqual(0);
    expect(b.right).toBeLessThanOrEqual(1440);
  }
}

describe("JS が無い・失敗したとき", () => {
  it("JS を切っても、見出し・窓・各節が見え、下までスクロールでき、作ったものの全部が見える", async () => {
    const page = await open({ js: false });
    await readable(page);
  });

  it("本体のスクリプトだけが動かなくても、5秒後には同じように読める", async () => {
    const page = await open({ blockMain: true });
    await page.waitForFunction(() => !document.documentElement.classList.contains("js"), null, { timeout: 8000 });
    await readable(page);
  });

  it("本体のスクリプトが4秒の戻しより後に動いても、縦に積んだ作ったものの展示が後ろの節に重ならず、ヒーローは静的なまま", async () => {
    const page = await open({ before: (p) => p.route(/\/_astro\/.*\.js$/, (r) => delay(5500).then(() => r.continue())) });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"), null, { timeout: 12_000 });
    expect(await page.evaluate(() => document.documentElement.classList.contains("js"))).toBe(false);
    // 本体の中で遅れて走る処理（高さの測り直しや打鍵の開始）を待つ
    await page.waitForTimeout(1000);
    const lastBottom = await page.$eval("#htrack > .panel:last-child", (el) => el.getBoundingClientRect().bottom);
    const writingTop = await page.$eval("#writing", (el) => el.getBoundingClientRect().top);
    expect(writingTop).toBeGreaterThanOrEqual(lastBottom);
    expect(await page.$$eval("#screen > .ln", (els) => els.length)).toBe(9);
    expect(await visible(page, "#headline")).toBe(true);
    await readable(page);
  });

  it("本体のスクリプトが3秒を過ぎて動き始めても、幕は CSS の止めで途中で切られない", async () => {
    const page = await open({ before: (p) => p.route(/\/_astro\/.*\.js$/, (r) => delay(2500).then(() => r.continue())) });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"), null, { timeout: 10_000 });
    await page.waitForFunction(() => performance.now() > 3400);
    expect(await page.$eval("#boot", (el) => getComputedStyle(el).visibility)).toBe("visible");
  });
});

describe("JS が動くとき", () => {
  it("本体が data-ready を付け、打鍵が終わると見出しが同じ文言で見える", async () => {
    const page = await open();
    expect(await page.evaluate(() => document.documentElement.classList.contains("js"))).toBe(true);
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    // 打鍵の途中でも h1 は DOM から消えない
    expect(await page.$$eval("h1", (els) => els.length)).toBe(1);
    // 打ち直しの途中で、見出しが透明になっていることを確かめる（静的な中身のままではない）
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#headline")!).opacity === "0", null, { timeout: 10_000 });
    await page.waitForSelector("#screen[data-typed]", { timeout: 20_000 });
    expect(await visible(page, "#headline")).toBe(true);
    expect(await page.$eval("#headline", (el) => el.textContent)).toBe("人生を楽しみ、一歩上へ。");
    expect(await page.$$eval("#screen > .ln", (els) => els.length)).toBe(9);
  });

  it("窓が開いてから、打ち込み終わった後の静的な行が一度に見えることは無い", async () => {
    // 窓の .pre が外れた後の毎フレームで、打ち終わる前に #screen に9行が揃っていないかを記録する
    const page = await open({
      before: (p) =>
        p.addInitScript(() => {
          const w = window as unknown as { __flash: number; __popped: boolean };
          w.__flash = 0;
          w.__popped = false;
          const tick = () => {
            const win = document.getElementById("win");
            const screen = document.getElementById("screen");
            if (win && screen && !win.classList.contains("pre")) {
              w.__popped = true;
              if (!("typed" in screen.dataset) && screen.querySelectorAll(":scope > .ln").length === 9) w.__flash++;
            }
            if (!screen || !("typed" in screen.dataset)) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    });
    await page.waitForSelector("#screen[data-typed]", { timeout: 20_000 });
    expect(await page.evaluate(() => (window as unknown as { __popped: boolean }).__popped)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __flash: number }).__flash)).toBe(0);
  });

  it("演出が途中で失敗しても、幕や透明な窓のまま止まらない", async () => {
    // 窓を開く演出（Element.animate）を失敗させる
    const page = await open({
      before: (p) =>
        p.addInitScript(() => {
          Element.prototype.animate = () => {
            throw new Error("animate failed");
          };
        }),
    });
    // js-flag.js の4秒の戻しより前に、本体の側で片付くこと
    await page.waitForFunction(() => !document.getElementById("win")!.classList.contains("pre"), null, { timeout: 8000 });
    expect(await page.evaluate(() => document.body.classList.contains("loading"))).toBe(false);
    expect(await page.$("#boot")).toBeNull();
    expect(await page.evaluate(() => document.documentElement.classList.contains("js"))).toBe(true);
  });

  it("問い合わせの送信ボタンは、本体が動くと押せるようになる", async () => {
    const page = await open();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    expect(await page.$eval('#contact-form button[type="submit"]', (el) => (el as HTMLButtonElement).disabled)).toBe(false);
  });

  it("流れる帯は JS が中身を複製して流す", async () => {
    const page = await open();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    expect(await page.$$eval("#mq1 span", (els) => els.length)).toBe(8);
  });
});

describe("動きを減らす設定", () => {
  it("幕を出さず、作ったものの盤面のカードが見える", async () => {
    const page = await open({ reduce: true });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    expect(await page.$("#boot")).toBeNull();
    for (const sel of [".jf-card"]) {
      expect(await page.$$eval(sel, (els) => els.every((e) => getComputedStyle(e).opacity === "1"))).toBe(true);
    }
    expect(await visible(page, "#headline")).toBe(true);
  });
});

describe("404", () => {
  it("例外を投げず、読み込みの幕もスクロールの止めも無い", async () => {
    const page = await open({ path: "/404" });
    await page.waitForTimeout(300);
    expect(errors.map((e) => e.message)).toEqual([]);
    expect(await page.evaluate(() => document.body.classList.contains("loading"))).toBe(false);
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe("hidden");
  });
});

// 横に流れる展示の節は、節の id に依らないよう class で探す。
const pinnedTop = (page: Page) =>
  page.evaluate(async () => {
    const wrap = document.querySelector<HTMLElement>(".hwrap")!;
    window.scrollTo(0, wrap.offsetTop + 600);
    await new Promise((r) => setTimeout(r, 400));
    return Math.round(document.getElementById("hpin")!.getBoundingClientRect().top);
  });

describe("横のはみ出しとスクロール", () => {
  // 傾けて拡大した流れる帯が画面の幅を超え、スマホのブラウザがレイアウトの幅を広げていた（設計書 7.）
  for (const width of [360, 390, 430]) {
    it(`スマホの幅 ${width} で、下まで送ってもページが画面の幅を超えない`, async () => {
      const page = await open({ mobile: true, width, height: 844 });
      await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
      // 幕の間は html:has(body.loading){overflow:hidden} がはみ出しを隠すので、幕が上がってから測る
      await page.waitForFunction(() => !document.body.classList.contains("loading"), null, { timeout: 10_000 });
      const sizes = await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 30));
        }
        return { scroll: document.documentElement.scrollWidth, inner: window.innerWidth };
      });
      expect(sizes.inner).toBe(width);
      expect(sizes.scroll).toBeLessThanOrEqual(width);
    });
  }

  it("スマホの幅 360 で、打ち終わったヒーローの最後のプロンプトの行がヒーローの中に見えている", async () => {
    const page = await open({ mobile: true, width: 360, height: 844 });
    await page.waitForSelector("#screen[data-typed]", { timeout: 20_000 });
    const m = await page.evaluate(() => {
      const lines = document.querySelectorAll<HTMLElement>("#screen .ln");
      const screen = document.getElementById("screen")!;
      return {
        last: lines[lines.length - 1].getBoundingClientRect().bottom,
        win: document.getElementById("win")!.getBoundingClientRect().bottom,
        top: document.getElementById("top")!.getBoundingClientRect().bottom,
        scrollHeight: screen.scrollHeight,
        clientHeight: screen.clientHeight,
      };
    });
    expect(m.last).toBeLessThanOrEqual(m.win);
    expect(m.last).toBeLessThanOrEqual(m.top);
    expect(m.scrollHeight).toBeLessThanOrEqual(m.clientHeight + 1);
  });

  it("スマホの幅 360 で、ヒーローの ls work/ の出力の4行が折り返さない", async () => {
    const page = await open({ mobile: true, width: 360, height: 844 });
    await page.waitForSelector("#screen[data-typed]", { timeout: 20_000 });
    const m = await page.evaluate(() => {
      const ln = [...document.querySelectorAll<HTMLElement>("#screen .ln.out")].find((l) => l.textContent!.includes("業務の自動化/"))!;
      return { h: ln.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(ln).lineHeight) };
    });
    expect(m.h).toBeLessThanOrEqual(m.lh * 4 + 1);
  });

  for (const width of [360, 390, 430]) {
    it(`/projects もスマホの幅 ${width} で画面の幅を超えない`, async () => {
      const page = await open({ mobile: true, width, height: 844, path: "/projects" });
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => window.innerWidth)).toBe(width);
    });
  }

  it("PC の幅で、作ったものの展示が画面の上に止まって横に送られる", async () => {
    const page = await open({ width: 1440 });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    // 幕の間は body.loading の overflow:hidden で body 自体がスクロール容器になり sticky が効かないので、幕が上がるのを待つ
    await page.waitForFunction(() => !document.body.classList.contains("loading"));
    await page.waitForTimeout(800);
    expect(await pinnedTop(page)).toBe(0);
    expect(await page.$eval("#htrack", (el) => getComputedStyle(el).transform)).not.toBe("none");
  });

  for (const mobile of [false, true]) {
    it(`読み込みの幕が出ている間は、ホイールで動かしてもスクロールしない（${mobile ? "スマホ" : "PC"}）`, async () => {
      const page = await open({ mobile, width: mobile ? 390 : 1440, height: 844 });
      await page.waitForSelector("body.loading");
      await page.mouse.move(100, 100);
      await page.mouse.wheel(0, 800);
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.body.classList.contains("loading"))).toBe(true);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  }
});

describe("頼めることの節", () => {
  it("システム開発の「相談する」を押すと、問い合わせの種類が開発のご依頼になる", async () => {
    const page = await open();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    await page.$eval('#work a[data-kind="development"]', (a) => (a as HTMLAnchorElement).click());
    expect(await page.$eval('#contact-form input[name="kind"]:checked', (el) => (el as HTMLInputElement).value)).toBe("development");
  });
});

describe("カーソル", () => {
  it("トップでは描くカーソルを使うので、本来のカーソルを隠す", async () => {
    const page = await open();
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe("none");
  });

  it("演出の無いページ（404）では本来のカーソルが出る", async () => {
    const page = await open({ path: "/404" });
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).not.toBe("none");
  });

  it("/projects では本来のカーソルが出て、例外を投げない", async () => {
    const page = await open({ path: "/projects" });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).not.toBe("none");
    expect(errors.map((e) => e.message)).toEqual([]);
  });

  it("動きを減らす設定では、描くカーソルが出ないので本来のカーソルが出る", async () => {
    const page = await open({ reduce: true });
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-ready"));
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).not.toBe("none");
  });
});

describe("名刺から来た数を送る", () => {
  const beacons = (page: Page) => {
    const got: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/v") got.push(r.postData() ?? "");
    });
    return got;
  };

  it("/?r=card で開くと、本番と同じ CSP の下で /api/v に1回送る", async () => {
    let got: string[] = [];
    const page = await open({ path: "/?r=card", before: async (p) => void (got = beacons(p)) });
    await page.waitForTimeout(1000);
    expect(got).toEqual([JSON.stringify({ r: "card", path: "/" })]);
  });

  it("同じタブで読み直しても、2回目は送らない", async () => {
    let got: string[] = [];
    const page = await open({ path: "/?r=card", before: async (p) => void (got = beacons(p)) });
    await page.waitForTimeout(800);
    await page.reload();
    await page.waitForTimeout(800);
    expect(got).toHaveLength(1);
  });

  it("印が無ければ送らない", async () => {
    let got: string[] = [];
    const page = await open({ path: "/", before: async (p) => void (got = beacons(p)) });
    await page.waitForTimeout(800);
    expect(got).toEqual([]);
  });

  it("/projects?r=card でも送る", async () => {
    let got: string[] = [];
    const page = await open({ path: "/projects?r=card", before: async (p) => void (got = beacons(p)) });
    await page.waitForTimeout(800);
    expect(got).toEqual([JSON.stringify({ r: "card", path: "/projects" })]);
  });

  it("演出の本体（main.ts）だけが動かなくても送る", async () => {
    let got: string[] = [];
    const page = await open({
      path: "/?r=card",
      before: async (p) => {
        got = beacons(p);
        // 送る側（visit-beacon の本体と、それを読み込むだけの小さな入口）は通し、演出の本体だけを止める
        await p.route(/\/_astro\/.*\.js$/, async (r) => {
          const res = await r.fetch();
          const body = await res.text();
          if (body.includes("sendBeacon") || body.includes("visit-beacon")) await r.fulfill({ response: res, body });
          else await r.fulfill({ status: 404, body: "" });
        });
      },
    });
    await page.waitForTimeout(1000);
    expect(got).toHaveLength(1);
  });
});

describe("テスト用のサーバー", () => {
  it("壊れたパーセントの符号には 400 を返す", async () => {
    const res = await fetch(site.url + "/%E0%A4%A", { signal: AbortSignal.timeout(3000) });
    expect(res.status).toBe(400);
  });
});
