import { beforeEach, describe, expect, it } from "vitest";
import worker, { type Env } from "../worker/index";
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

describe("POST /api/v", () => {
  type Point = { indexes?: string[]; blobs?: string[] };
  let points: Point[];
  const env = (write: (p: Point) => void = (p) => void points.push(p)): Env => ({
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) },
    NOTIFY: { send: async () => {} },
    CLICKS: { writeDataPoint: write },
  });
  const req = (body: string, method = "POST", cf?: { country: string }) => {
    const r = new Request("https://joifup.com/api/v", { method, body: method === "POST" ? body : undefined, headers: { "Content-Type": "text/plain;charset=UTF-8" } });
    if (cf) Object.defineProperty(r, "cf", { value: cf });
    return r;
  };

  beforeEach(() => {
    points = [];
  });

  it("card の印を、パスと国と一緒に1件書いて 204", async () => {
    const res = await worker.fetch(req(JSON.stringify({ r: "card", path: "/" }), "POST", { country: "JP" }), env());
    expect(res.status).toBe(204);
    expect(points).toEqual([{ indexes: ["card"], blobs: ["view", "/", "JP"] }]);
  });

  it("国が分からなければ空で書く", async () => {
    await worker.fetch(req(JSON.stringify({ r: "card", path: "/projects" })), env());
    expect(points).toEqual([{ indexes: ["card"], blobs: ["view", "/projects", ""] }]);
  });

  it("パスは / で始まるものだけで、制御文字を除き、200文字に丸める", async () => {
    await worker.fetch(req(JSON.stringify({ r: "card", path: "/a\u0000b" + "x".repeat(300) })), env());
    const path = points[0].blobs![1];
    expect(path.startsWith("/ab")).toBe(true);
    expect(path).not.toMatch(/\u0000/);
    expect(path.length).toBe(200);
  });

  it.each([
    ["一覧に無い印", JSON.stringify({ r: "tmexw5", path: "/" })],
    ["印が無い", JSON.stringify({ path: "/" })],
    ["パスが文字列でない", JSON.stringify({ r: "card", path: 1 })],
    ["パスが / で始まらない", JSON.stringify({ r: "card", path: "https://evil.example/" })],
    ["JSON でない", "card"],
    ["配列", "[]"],
    ["1KB を超える", JSON.stringify({ r: "card", path: "/" + "x".repeat(2000) })],
  ])("%s は書かずに 204", async (_n, body) => {
    const res = await worker.fetch(req(body), env());
    expect(res.status).toBe(204);
    expect(points).toEqual([]);
  });

  it("POST 以外は 405", async () => {
    const res = await worker.fetch(req("", "GET"), env());
    expect(res.status).toBe(405);
    expect(points).toEqual([]);
  });

  it("書き込みが失敗しても 204", async () => {
    const res = await worker.fetch(req(JSON.stringify({ r: "card", path: "/" }), "POST"), env(() => { throw new Error("down"); }));
    expect(res.status).toBe(204);
  });

  it("応答にもセキュリティのヘッダを付け、キャッシュさせない", async () => {
    const res = await worker.fetch(req(JSON.stringify({ r: "card", path: "/" })), env());
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
