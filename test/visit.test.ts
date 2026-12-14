import { describe, expect, it } from "vitest";
import { isVisitToken, sendVisit, visitBody, VISIT_PATH } from "../src/scripts/visit";

describe("送る本文", () => {
  it("?r=card のときだけ、印とパスの JSON を作る", () => {
    expect(visitBody("?r=card", "/")).toBe(JSON.stringify({ r: "card", path: "/" }));
    expect(visitBody("?x=1&r=card", "/projects")).toBe(JSON.stringify({ r: "card", path: "/projects" }));
  });

  it.each(["", "?r=", "?r=CARD", "?r=card2", "?r=tmexw5", "?q=card"])("%s では作らない", (search) => {
    expect(visitBody(search, "/")).toBeNull();
  });

  it("許可の一覧は card だけ", () => {
    expect(isVisitToken("card")).toBe(true);
    expect(isVisitToken("x")).toBe(false);
    expect(isVisitToken(1)).toBe(false);
  });
});

describe("同じタブで1回だけ送る", () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const loc = { search: "?r=card", pathname: "/" };

  it("1回目は送り、2回目は送らない", () => {
    const sent: [string, string][] = [];
    const beacon = (u: string, b: string) => (sent.push([u, b]), true);
    const s = memory();
    expect(sendVisit(loc, s, beacon)).toBe(true);
    expect(sendVisit(loc, s, beacon)).toBe(false);
    expect(sent).toEqual([[VISIT_PATH, JSON.stringify({ r: "card", path: "/" })]]);
  });

  it("送れなかったら印を残さず、次の読み込みで送り直す", () => {
    const s = memory();
    expect(sendVisit(loc, s, () => false)).toBe(false);
    expect(sendVisit(loc, s, () => true)).toBe(true);
  });

  it("sessionStorage が使えない・例外を投げるときも、送る", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(sendVisit(loc, null, () => true)).toBe(true);
    expect(sendVisit(loc, broken, () => true)).toBe(true);
  });

  it("印が無ければ送らない", () => {
    expect(sendVisit({ search: "", pathname: "/" }, memory(), () => true)).toBe(false);
  });
});
