import { describe, expect, it } from "vitest";
import { LIMIT, hasDtd, formatJstDate, readCapped, selectItems, sameItems } from "../src/lib/writing-rules";

const ok = (title: string, link: string, pubDate: string) => ({ title, link, pubDate });
const D = "Tue, 17 Nov 2026 00:00:00 +0900";

describe("selectItems（敵対的なフィード）", () => {
  it("blog 以外のオリジンのリンクを捨てる", () => {
    const raw = [
      ok("別ホスト", "https://evil.example/x", D),
      ok("ホストに見せかけ", "https://blog.joifup.com.evil.example/x", D),
      ok("サブドメイン", "https://a.blog.joifup.com/x", D),
      ok("http", "http://blog.joifup.com/x", D),
      ok("ポート違い", "https://blog.joifup.com:8443/x", D),
      ok("正しい", "https://blog.joifup.com/ok", D),
    ];
    expect(selectItems(raw).map((i) => i.title)).toEqual(["正しい"]);
  });

  it("javascript: ・data: ・相対・空のリンクを捨てる", () => {
    const raw = ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "/relative", "//blog.joifup.com/x", "", "   "].map((l) => ok("x", l, D));
    expect(selectItems(raw)).toEqual([]);
  });

  it("ユーザー情報つきのリンクを捨てる", () => {
    expect(selectItems([ok("x", "https://user:pw@blog.joifup.com/x", D), ok("y", "https://user@blog.joifup.com/x", D)])).toEqual([]);
  });

  it("題の HTML は文字列のまま返す（無害化は textContent に任せる）", () => {
    const [item] = selectItems([ok('<img src=x onerror=alert(1)> & "q"', "https://blog.joifup.com/a", D)]);
    expect(item.title).toBe('<img src=x onerror=alert(1)> & "q"');
  });

  it("日付が読めない・無い項目を捨てる", () => {
    const raw = [ok("a", "https://blog.joifup.com/a", "not a date"), ok("b", "https://blog.joifup.com/b", ""), ok("c", "https://blog.joifup.com/c", null as unknown as string), ok("d", "https://blog.joifup.com/d", D)];
    expect(selectItems(raw).map((i) => i.title)).toEqual(["d"]);
  });

  it("題が空・文字列でない項目を捨てる", () => {
    const raw = [ok("  ", "https://blog.joifup.com/a", D), ok(undefined as unknown as string, "https://blog.joifup.com/b", D)];
    expect(selectItems(raw)).toEqual([]);
  });

  it("新しい順に LIMIT 件まで", () => {
    const raw = [1, 2, 3, 4, 5].map((n) => ok(`t${n}`, `https://blog.joifup.com/${n}`, `Tue, ${10 + n} Nov 2026 00:00:00 +0900`));
    expect(LIMIT).toBe(3);
    expect(selectItems(raw).map((i) => i.title)).toEqual(["t5", "t4", "t3"]);
  });

  it("日付は JST（UTC では前の日でも）", () => {
    expect(selectItems([ok("朝", "https://blog.joifup.com/a", "Mon, 16 Nov 2026 16:30:00 GMT")])[0].date).toBe("2026-11-17");
    expect(formatJstDate(Date.parse("2026-11-16T14:59:59Z"))).toBe("2026-11-16");
  });

  it("空の入力は空", () => {
    expect(selectItems([])).toEqual([]);
  });
});

describe("sameItems", () => {
  const a = { title: "a", url: "https://blog.joifup.com/a", date: "2026-11-17" };
  it("同じ並びなら true、違えば false", () => {
    expect(sameItems([a], [{ ...a }])).toBe(true);
    expect(sameItems([a], [{ ...a, title: "b" }])).toBe(false);
    expect(sameItems([a], [])).toBe(false);
    expect(sameItems([a, a], [a])).toBe(false);
  });
});

describe("readCapped", () => {
  it("上限以内なら本文を返し、超えたら null", async () => {
    expect(await readCapped(new Response("あいう"), 100)).toBe("あいう");
    expect(await readCapped(new Response("x".repeat(11)), 10)).toBeNull();
    expect(await readCapped(new Response("x", { headers: { "content-length": "11" } }), 10)).toBeNull();
  });
});

describe("hasDtd", () => {
  it("DOCTYPE・ENTITY の宣言を見つける", () => {
    expect(hasDtd('<?xml version="1.0"?><!DOCTYPE rss><rss/>')).toBe(true);
    expect(hasDtd("<!doctype rss><rss/>")).toBe(true);
    expect(hasDtd('<rss><!ENTITY x "y"></rss>')).toBe(true);
    expect(hasDtd('<rss><channel><title>DOCTYPE の話</title></channel></rss>')).toBe(false);
  });
});
