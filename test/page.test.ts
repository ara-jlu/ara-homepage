import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const built = parse(read("dist-test/index.html"));
const nofeed = parse(read("dist-test-nofeed/index.html"));
const mockSrc = read("mock/index.html");
const mock = parse(mockSrc);

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

// 本文のテキストの断片（テキストのノードごと）を集める。script と style は除く。
function texts(root: HTMLElement, skip: (el: HTMLElement) => boolean): string[] {
  const out: string[] = [];
  const walk = (node: HTMLElement) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const t = norm(child.text);
        if (t) out.push(t);
      } else if (child.nodeType === 1) {
        const el = child as HTMLElement;
        if (["script", "style"].includes(el.tagName?.toLowerCase())) continue;
        if (skip(el)) continue;
        walk(el);
      }
    }
  };
  walk(root.querySelector("body")!);
  return out;
}

describe("ビルドの CSS", () => {
  // すりガラスの見た目は backdrop-filter で作っている。Chromium は接頭辞の無い方しか読まないので、圧縮で落ちると透けすぎる。
  it("接頭辞の無い backdrop-filter がモックと同じ数だけ残る", () => {
    const css = readdirSync(resolve(ROOT, "dist-test/_astro"))
      .filter((f) => f.endsWith(".css"))
      .map((f) => read(`dist-test/_astro/${f}`))
      .join("\n");
    const inMock = (mockSrc.match(/[;{\s]backdrop-filter:/g) ?? []).length;
    expect(inMock).toBeGreaterThan(0);
    expect((css.match(/[;{]backdrop-filter:/g) ?? []).length).toBe(inMock);
  });
});

describe("ページの骨格", () => {
  it("全部の節がある", () => {
    for (const id of ["top", "work", "projects", "writing", "about", "contact"]) expect(built.querySelector(`#${id}`)).not.toBeNull();
  });

  it("h1 はちょうど1つで、軸の見出し", () => {
    const h1 = built.querySelectorAll("h1");
    expect(h1).toHaveLength(1);
    expect(norm(h1[0].text)).toBe("人生を楽しみ、一歩上へ。");
  });

  it("どのページにも src の無い script とインラインのイベントハンドラが無い（CSP の script-src 'self' で止まるため）", () => {
    for (const f of readdirSync(resolve(ROOT, "dist-test")).filter((n) => n.endsWith(".html"))) {
      const html = read(`dist-test/${f}`);
      for (const s of parse(html).querySelectorAll("script")) expect(s.getAttribute("src"), f).toBeTruthy();
      expect(html, f).not.toMatch(/\son[a-z]+\s*=/i);
    }
  });

  it("問い合わせの送信ボタンは、JS が使えるようにするまで押せない（JS が無いと静的なアセットへ POST されて内容が消えるため）", () => {
    expect(built.querySelector('#contact-form button[type="submit"]')!.hasAttribute("disabled")).toBe(true);
  });

  it("文言を CSS で隠す要素が無い", () => {
    expect(read("dist-test/index.html")).not.toMatch(/visually-hidden|sr-only/);
  });

  it("js-flag.js を head で同期に読む", () => {
    const s = built.querySelector('head script[src="/js-flag.js"]');
    expect(s).not.toBeNull();
    expect(s!.hasAttribute("async") || s!.hasAttribute("defer") || s!.getAttribute("type") === "module").toBe(false);
  });

  it("OGP と canonical がある", () => {
    const meta = (p: string) => built.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.getAttribute("content");
    expect(meta("og:title")).toBe("アラ | joifup.com");
    expect(meta("og:url")).toBe("https://joifup.com/");
    expect(meta("og:image")).toBe("https://joifup.com/og.png");
    expect(meta("twitter:card")).toBe("summary_large_image");
    expect(built.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://joifup.com/");
    const DESC = "IT エンジニア、アラのサイト。業務の自動化と、ホームページの制作・保守を受け付けています。システムの開発などのご相談もどうぞ。作ったものと書いたものも載せています。";
    expect(meta("description")).toBe(DESC);
    expect(meta("og:description")).toBe(DESC);
  });
});

describe("頼めることと作ったもの", () => {
  it("WORK のカードは2枚で、事業のサイトへ向く", () => {
    const cards = built.querySelectorAll("#work .svc > a.card");
    expect(cards.map((a) => a.getAttribute("href"))).toEqual(["https://fde.joifup.com", "https://web.joifup.com"]);
    expect(cards.map((a) => norm(a.querySelector("h3")!.text))).toEqual(["業務の自動化", "ホームページ制作と保守"]);
    expect(cards.map((a) => a.querySelector("img")!.getAttribute("src"))).toEqual(["/img/fde.webp", "/img/web.webp"]);
    for (const a of cards) expect(a.querySelector("img")!.getAttribute("alt")!.length).toBeGreaterThan(0);
    expect(built.querySelectorAll("#work .num")).toHaveLength(0);
  });

  it("システム開発は1行で、開発のご依頼を選ぶ問い合わせへのリンク", () => {
    const a = built.querySelector('#work a[data-kind="development"]')!;
    expect(a.getAttribute("href")).toBe("#contact");
  });

  it("PROJECTS は3枚と「全部見る」で、全部見るは /projects へ", () => {
    expect(built.querySelectorAll("#projects #htrack > .panel").filter((p) => !p.classList.contains("end")).map((p) => norm(p.querySelector("h3")!.text))).toEqual(["Joifup Blog", "joifup.com", "Joifup"]);
    expect(built.querySelector("#projects .panel.end a")!.getAttribute("href")).toBe("/projects");
    expect(norm(built.querySelector("#hnum")!.text)).toBe("01 / 04");
  });

  it("ナビは work・projects・writing・about・contact で、ロゴはページの先頭へ", () => {
    expect(built.querySelectorAll(".nav ul a").map((a) => a.getAttribute("href"))).toEqual(["#work", "#projects", "#writing", "#about", "#contact"]);
    expect(built.querySelector(".nav .logo")!.getAttribute("href")).toBe("#top");
  });

  it("ABOUT の名前はアラで、ROLE に2つの事業が入る", () => {
    expect(norm(built.querySelector("#about h3")!.text)).toBe("アラ");
    expect(built.querySelector("#about dd")!.text).toBe("Web エンジニア（約4年）／ 個人事業で業務の自動化とホームページ制作");
  });
});

describe("最近書いたもの", () => {
  it("フィードの上位3件を blog として並べる", () => {
    const rows = built.querySelectorAll("#writing .log a");
    expect(rows.map((a) => a.getAttribute("href"))).toEqual(["https://blog.joifup.com/qa", "https://blog.joifup.com/cdata", "https://blog.joifup.com/mid"]);
    expect(rows.map((a) => norm(a.querySelector(".tt")!.text))).toEqual(["Q&A の記事", "CDATA の記事 & 記号", "真ん中の記事"]);
    expect(rows.map((a) => a.querySelector("time")!.text)).toEqual(["2026-11-17", "2026-11-15", "2026-11-10"]);
    expect(rows.every((a) => a.querySelector(".src")!.text === "blog")).toBe(true);
  });

  it("フィードが取れないと一覧の箱を出さず、リンクのボタンは出す", () => {
    expect(nofeed.querySelector("#writing .log")).toBeNull();
    expect(nofeed.querySelectorAll("#writing .more a")).toHaveLength(3);
    expect(JSON.parse(read("writing-report.nofeed.json"))).toEqual({ count: 0, reason: "http 500" });
  });
});

describe("モックとの突き合わせ", () => {
  // モックの本文と、ビルドの出力の本文を、テキストの断片の集合として比べる。
  // 除外は3箇所だけ（件数を数えて確かめる）:
  //  1. 「最近書いたもの」の一覧（.log）— モックは X の記事の見本、本番は RSS から作る
  //  2. フォームの完了の文言（.done）— モックは「モックなので…」、本番は送信済みの案内
  //  3. ヒーローの #screen と流れる帯 — モックでは JS が出すので、下の別のテストで正解と比べる
  const EXCLUDE = (el: HTMLElement) =>
    el.classList?.contains("log") || el.classList?.contains("done") || el.id === "screen" || el.classList?.contains("mtrack");

  it("除外は3種類で、それ以外の文言はモックと一致する", () => {
    const kinds = new Set<string>();
    const skip = (el: HTMLElement) => {
      if (!EXCLUDE(el)) return false;
      kinds.add(el.id === "screen" || el.classList.contains("mtrack") ? "js" : el.classList.contains("log") ? "log" : "done");
      return true;
    };
    const fromMock = new Set(texts(mock, skip));
    const fromBuilt = new Set(texts(built, skip));
    expect([...kinds].sort()).toEqual(["done", "js", "log"]);
    expect([...fromBuilt].filter((t) => !fromMock.has(t))).toEqual([]);
    expect([...fromMock].filter((t) => !fromBuilt.has(t))).toEqual([]);
  });

  // モックのスクリプトの打鍵の台本（script の配列）と同じ文言。モックの側にあることも確かめる。
  const HERO = [
    "ara@joifup:~$ whoami",
    "ara — engineer / AI",
    "ara@joifup:~$ echo $MOTTO",
    "Enjoy Life, One Step Up.",
    "jo + if + up = joifup",
    "人生を楽しみ、一歩上へ。",
    "ara@joifup:~$ ls work/",
    "業務の自動化/ 転記や集計など、くり返しの手作業を自動に ホームページ制作と保守/ 制作から、公開後の更新と手直しまで",
    "ara@joifup:~$",
  ];

  it("ヒーローの文言が打ち込み終わった後の形で静的にある", () => {
    const lines = built.querySelectorAll("#screen > .ln").map((l) => norm(l.text));
    expect(lines).toEqual(HERO);
    for (const s of ["ara — engineer / AI", "転記や集計など、くり返しの手作業を自動に", "人生を楽しみ、<em>一歩上へ</em>。", "En<b>jo</b>y L<b>if</b>e, One Step <b>Up</b>."]) expect(mockSrc).toContain(s);
  });

  it("ヒーローの ls の出力が改行つきのまま出力にある（compressHTML: false の番人）", () => {
    expect(read("dist-test/index.html")).toContain('転記や集計など、くり返しの手作業を自動に\n<span class="hl">ホームページ制作と保守/</span>');
  });

  it("流れる帯の文言がモックの配列と同じで、静的にある", () => {
    const a = ["AUTOMATION", "DEVELOPMENT", "WRITING", "ENJOY LIFE, ONE STEP UP"];
    const b = ["TypeScript", "Python", "PHP", "Java", "Next.js", "Laravel", "PostgreSQL", "Google Cloud", "Cloudflare", "Terraform", "Docker", "n8n"];
    expect(built.querySelectorAll("#mq1 span").map((s) => s.text)).toEqual(a);
    expect(built.querySelectorAll("#mq2 span").map((s) => s.text)).toEqual(b);
    expect(mockSrc).toContain(a.map((x) => `'${x}'`).join(","));
    expect(mockSrc).toContain(b.map((x) => `'${x}'`).join(","));
  });
});

describe("404", () => {
  const page = parse(read("dist-test/404.html"));

  it("トップへのリンクがある", () => {
    expect(page.querySelector('a[href="/"]')).not.toBeNull();
  });

  it("src の無い script とインラインのイベントハンドラが無い", () => {
    for (const s of page.querySelectorAll("script")) expect(s.getAttribute("src")).toBeTruthy();
    expect(read("dist-test/404.html")).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it("本体のスクリプトと読み込みの幕を持たない", () => {
    expect(page.querySelectorAll("script")).toHaveLength(0);
    expect(page.querySelector("body")!.classList.contains("loading")).toBe(false);
  });

  it("検索に載せず、canonical と og:url を持たない", () => {
    expect(page.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    expect(page.querySelector('link[rel="canonical"]')).toBeNull();
    expect(page.querySelector('meta[property="og:url"]')).toBeNull();
  });
});

describe("/projects", () => {
  const page = parse(read("dist-test/projects.html"));
  const meta = (p: string) => page.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.getAttribute("content");

  it("6件をこの順で並べる", () => {
    expect(page.querySelectorAll(".plist > li h2").map((h) => norm(h.text))).toEqual(["業務の自動化", "ホームページ制作と保守", "Joifup Blog", "joifup.com", "Joifup", "Chrome 拡張（7本）"]);
  });

  it("title・説明文・canonical がある", () => {
    expect(norm(page.querySelector("title")!.text)).toBe("作ったもの | joifup.com");
    expect(meta("description")).toBe("IT エンジニア、アラが作ったものの一覧です。");
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://joifup.com/projects");
  });

  it("h1 はちょうど1つ", () => {
    expect(page.querySelectorAll("h1")).toHaveLength(1);
  });

  it("Chrome 拡張の項目は外へのリンクを持たず、7本の名前を並べる", () => {
    const ext = page.querySelector("#extensions")!;
    expect(ext.querySelectorAll("a")).toHaveLength(0);
    expect(ext.querySelectorAll(".pnames li")).toHaveLength(7);
  });

  it("ロゴはトップへ、ナビはトップの節へ向き、時計を出さない", () => {
    expect(page.querySelector(".nav .logo")!.getAttribute("href")).toBe("/");
    expect(page.querySelectorAll(".nav ul a").map((a) => a.getAttribute("href"))).toEqual(["/#work", "/#projects", "/#writing", "/#about", "/#contact"]);
    expect(page.querySelector("#clock")).toBeNull();
  });

  it("末尾に、頼めることと問い合わせへの導線がある", () => {
    expect(page.querySelectorAll(".pask a").map((a) => a.getAttribute("href"))).toEqual(["/#work", "/#contact"]);
  });

  it("最初から明るい地で、演出の印と読み込みの幕を持たない", () => {
    const body = page.querySelector("body")!;
    expect(body.classList.contains("light")).toBe(true);
    expect(body.classList.contains("fx")).toBe(false);
    expect(body.classList.contains("loading")).toBe(false);
  });
});

describe("本名を出さない", () => {
  // 守るのはリポジトリに書いた文言だけ。本番で取り込むブログのフィードはテストではフィクスチャなので対象の外（設計書 6.）。
  it("どのページの出力にも本名が無い", () => {
    for (const f of readdirSync(resolve(ROOT, "dist-test")).filter((n) => n.endsWith(".html"))) {
      expect(read(`dist-test/${f}`), f).not.toMatch(/新井|大己|daiki|arai/i);
    }
  });
});
