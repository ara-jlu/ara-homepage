import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROJECTS, WORK } from "../src/data/projects";

describe("頼めること（WORK）", () => {
  it("名刺の裏と同じ2つが、同じ並びで、それぞれの事業のサイトへ向く", () => {
    expect(WORK.map((w) => w.name)).toEqual(["業務の自動化", "ホームページ制作と保守"]);
    expect(WORK.map((w) => w.link.href)).toEqual(["https://fde.joifup.com", "https://web.joifup.com"]);
    expect(WORK.every((w) => w.status === "受付中")).toBe(true);
  });

  it("カードの画像は public/ に実在し、代替テキストを持つ", () => {
    for (const w of WORK) {
      expect(existsSync(`public${w.image.src}`)).toBe(true);
      expect(w.image.alt.length).toBeGreaterThan(0);
    }
  });
});

describe("作ったもの（PROJECTS）", () => {
  it("受付中 → 公開中 → 非公開 → 公開終了 の順に6件", () => {
    expect(PROJECTS.map((p) => p.slug)).toEqual(["automation", "web", "blog", "site", "joifup", "extensions"]);
  });

  it("トップに出すのは Joifup Blog・joifup.com・Joifup の3件", () => {
    expect(PROJECTS.filter((p) => p.top).map((p) => p.slug)).toEqual(["blog", "site", "joifup"]);
  });

  it("Chrome 拡張は7本の名前を持ち、外へのリンクを持たず、理由や売上を書かない", () => {
    const ext = PROJECTS.find((p) => p.slug === "extensions")!;
    expect(ext.items).toHaveLength(7);
    expect(ext.link).toBeUndefined();
    expect(ext.status).toBe("公開終了 · 2026年3〜11月");
    expect(`${ext.body}${ext.status}`).not.toMatch(/理由|売上|\$|ドル|円|失敗|ドメイン/);
  });

  it("リンクは https の自分のサイトだけ", () => {
    for (const p of PROJECTS) if (p.link) expect(p.link.href).toMatch(/^https:\/\/[a-z]+\.joifup\.com$/);
  });
});
