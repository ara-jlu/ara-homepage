import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../worker/index";

// 送り方は ~/Joifup/notes/document/044-joifup-site-build-spec.md の 2026-12-04 の追記と、fde の notes/document/172-contact-to-cloudflare-email-sending-spec 判断1〜3。

const URL_ = "https://joifup.com/api/contact";
const ORIGIN = "https://joifup.com";

type Call = { url: string; init: RequestInit };
type Mail = { from: string; to: string; raw: string };

let mails: Mail[];
let sendImpl: (m: Mail) => Promise<void>;

function env(over: Partial<Env> = {}): Env {
  return {
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) },
    CLICKS: { writeDataPoint: () => {} },
    NOTIFY: {
      send: async (m: unknown) => {
        const { from, to, raw } = m as Mail;
        mails.push({ from, to, raw });
        await sendImpl({ from, to, raw });
      },
    },
    TURNSTILE_SECRET_KEY: "ts-secret",
    NOTIFY_TO: "owner@example.com",
    ...over,
  };
}

// 生の MIME を、ヘッダの値と base64 の本文に戻す。
const unfold = (raw: string): string => raw.replace(/\r\n[ \t]/g, "");
const decodeB64 = (b: string): string => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const decodeWords = (v: string): string => v.replace(/=\?UTF-8\?B\?([^?]+)\?=(?:\s+(?==\?UTF-8))?/g, (_m, b: string) => decodeB64(b));
const headerOf = (raw: string, name: string): string => {
  const line = unfold(raw.split("\r\n\r\n")[0]).split("\r\n").find((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`));
  return line ? line.slice(name.length + 1).trim() : "";
};
const mime = () => {
  const raw = mails[0].raw;
  return { raw, text: decodeB64(raw.split("\r\n\r\n")[1]), header: (n: string) => headerOf(raw, n) };
};
const subject = () => decodeWords(mime().header("Subject"));

const valid = { name: "田中 太郎", email: "taro@example.co.jp", kind: "automation", message: "請求書の転記を\n減らしたい", token: "tok" };

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(URL_, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
  });
}

let calls: Call[];
let turnstile: () => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  mails = [];
  sendImpl = async () => {};
  turnstile = () => Response.json({ success: true });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return turnstile();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/contact の検査", () => {
  it("POST 以外は 405", async () => {
    const res = await worker.fetch(new Request(URL_), env());
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("POST");
  });

  it("Origin が無い・違うと 403 origin で、外へ通信しない", async () => {
    const none = new Request(URL_, { method: "POST", body: JSON.stringify(valid), headers: { "Content-Type": "application/json" } });
    for (const req of [none, post(valid, { Origin: "https://evil.example" })]) {
      const res = await worker.fetch(req, env());
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "origin" });
    }
    expect(calls).toHaveLength(0);
  });

  it("JSON でない Content-Type は 415", async () => {
    const res = await worker.fetch(post(valid, { "Content-Type": "text/plain" }), env());
    expect(res.status).toBe(415);
  });

  it("16KB を超える本文は 413", async () => {
    const res = await worker.fetch(post(JSON.stringify({ ...valid, message: "あ".repeat(6000) })), env());
    expect(res.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["壊れた JSON", "{"],
    ["配列", "[]"],
    ["名前が空", { ...valid, name: " " }],
    ["名前が長すぎる", { ...valid, name: "あ".repeat(101) }],
    ["メールの形が違う", { ...valid, email: "taro" }],
    ["種類が3つの値以外", { ...valid, kind: "sales" }],
    ["種類が無い", { ...valid, kind: undefined }],
    ["内容が空", { ...valid, message: "  " }],
    ["内容が長すぎる", { ...valid, message: "あ".repeat(4001) }],
    ["トークンが無い", { ...valid, token: "" }],
  ])("%s は 400 invalid で、外へ通信しない", async (_label, body) => {
    const res = await worker.fetch(post(body), env());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid" });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["NOTIFY_TO", { NOTIFY_TO: undefined }],
    ["TURNSTILE_SECRET_KEY", { TURNSTILE_SECRET_KEY: undefined }],
    ["形の合わない NOTIFY_TO", { NOTIFY_TO: "not-an-address" }],
  ])("秘密 %s が無いか形が違えば 503 send で、外へ通信せず send も呼ばない", async (_n, over) => {
    const res = await worker.fetch(post(valid), env(over));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "send" });
    expect(calls).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it("Turnstile が落とすか通信に失敗すると 403 challenge で、send を呼ばない", async () => {
    for (const impl of [() => Response.json({ success: false, "error-codes": ["invalid-input-response"] }), () => { throw new Error("down"); }]) {
      calls = [];
      turnstile = impl as () => Response;
      vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await worker.fetch(post(valid), env());
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "challenge" });
      expect(mails).toHaveLength(0);
    }
  });

  it("send が例外を投げたら 502 send", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendImpl = async () => {
      throw new Error("smtp down");
    };
    const res = await worker.fetch(post(valid), env());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "send" });
  });
});

describe("送るメール", () => {
  it("成功で 200 を返し、fetch は siteverify の1回だけで、Resend を呼ばず、send を1回呼ぶ", async () => {
    const res = await worker.fetch(post(valid), env());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(calls.map((c) => c.url.includes("siteverify"))).toEqual([true]);
    expect(calls.some((c) => c.url.includes("api.resend.com"))).toBe(false);
    expect(mails).toHaveLength(1);
  });

  it("EmailMessage の from は form@joifup.com、to は NOTIFY_TO", async () => {
    await worker.fetch(post(valid), env());
    expect(mails[0].from).toBe("form@joifup.com");
    expect(mails[0].to).toBe("owner@example.com");
  });

  it("差出人・To・Reply-To・件名・本文が決めたとおりで、HTML を送らない", async () => {
    await worker.fetch(post(valid), env());
    const m = mime();
    expect(decodeWords(m.header("From"))).toBe("サイトの相談フォーム <form@joifup.com>");
    expect(m.header("To")).toBe("<arai@joifup.com>");
    expect(m.header("Reply-To")).toBe("<taro@example.co.jp>");
    expect(subject()).toBe("サイトからの相談（業務の自動化のご相談）: 田中 太郎");
    expect(m.header("Content-Type")).toBe("text/plain; charset=UTF-8");
    expect(m.header("Content-Transfer-Encoding")).toBe("base64");
    expect(m.header("Message-ID")).toMatch(/^<[^<>@\s]+@joifup\.com>$/);
    expect(m.header("Date")).not.toBe("");
    expect(m.raw).not.toMatch(/text\/html/i);
    expect(m.raw).not.toMatch(/multipart/i);
    expect(m.text).toBe("お名前: 田中 太郎\nメール: taro@example.co.jp\nご相談の種類: 業務の自動化のご相談\n\nご相談の内容:\n請求書の転記を\n減らしたい");
  });

  it("返信先が ASCII でなければ Reply-To を付けず、本文には載せて 200", async () => {
    const res = await worker.fetch(post({ ...valid, email: "たろう@例え.jp" }), env());
    expect(res.status).toBe(200);
    const m = mime();
    expect(m.raw.split("\r\n\r\n")[0].toLowerCase()).not.toContain("reply-to");
    expect(m.text).toContain("メール: たろう@例え.jp");
  });

  it("長い名前（末尾が絵文字）でも件名が崩れず、どのヘッダ行も998文字以内で、折った行は空白で始まる", async () => {
    const name = `${"業務の自動化を相談したい株式会社".repeat(2)}田中太郎😀`;
    expect(Array.from(name).length).toBeLessThanOrEqual(100);
    await worker.fetch(post({ ...valid, name }), env());
    expect(subject()).toBe(`サイトからの相談（業務の自動化のご相談）: ${name}`);
    const head = mime().raw.split("\r\n\r\n")[0].split("\r\n");
    for (const line of head) expect(line.length).toBeLessThanOrEqual(998);
    expect(head.filter((l) => /^[ \t]/.test(l)).length).toBeGreaterThan(0);
    for (const line of head) if (!/^[A-Za-z-]+:/.test(line)) expect(line.startsWith(" ")).toBe(true);
  });

  it("ホームページの相談の種類で送れて、件名にその種類が出る", async () => {
    const res = await worker.fetch(post({ ...valid, kind: "web" }), env());
    expect(res.status).toBe(200);
    expect(subject()).toContain("ホームページの制作・保守のご相談");
  });

  it("名前の改行と不可視の文字は件名と本文で取り除く", async () => {
    await worker.fetch(post({ ...valid, name: "田中\n太郎\u200b" }), env());
    expect(subject()).toBe("サイトからの相談（業務の自動化のご相談）: 田中太郎");
    expect(mime().text.startsWith("お名前: 田中太郎\n")).toBe(true);
  });

  it("件名の改行と制御文字を取り除く（ヘッダを注入できない）", async () => {
    await worker.fetch(post({ ...valid, name: "田中\r\nBcc: x\u200b" }), env());
    expect(subject()).toBe("サイトからの相談（業務の自動化のご相談）: 田中Bcc: x");
    expect(mime().header("Bcc")).toBe("");
  });

  it("自由記述は最後にあり、本文から上の行を偽装できない", async () => {
    await worker.fetch(post({ ...valid, message: "メール: forged@example.com" }), env());
    const text = mime().text;
    expect(text.indexOf("ご相談の種類:")).toBeLessThan(text.indexOf("ご相談の内容:"));
    expect(text.indexOf("メール: taro@example.co.jp")).toBeLessThan(text.indexOf("メール: forged@example.com"));
  });

  it("send の失敗はログに例外の中身も入力も出さない", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    sendImpl = async () => {
      throw new Error("smtp secret-detail owner@example.com");
    };
    await worker.fetch(post(valid), env());
    const printed = JSON.stringify([...error.mock.calls, ...log.mock.calls]);
    expect(printed).toContain("contact: send failed");
    for (const s of [valid.name, valid.email, valid.message, valid.token, "ts-secret", "secret-detail", "owner@example.com"]) {
      expect(printed).not.toContain(s);
    }
  });

  it("ログに入力の値とトークンと秘密が出ない", async () => {
    const logs: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a) => void logs.push(a.join(" ")));
    turnstile = () => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
    await worker.fetch(post(valid), env());
    const all = logs.join("\n");
    for (const secret of ["田中", "taro@example", "請求書", "tok", "ts-secret", "owner@example.com"]) expect(all).not.toContain(secret);
    expect(all).toContain("timeout-or-duplicate");
  });
});

describe("経路とヘッダ", () => {
  it("/api/contact 以外はアセットへ渡す", async () => {
    const res = await worker.fetch(new Request("https://joifup.com/nope"), env());
    expect(await res.text()).toBe("asset");
  });

  it("Worker が返す応答（404 と API）にもセキュリティのヘッダを付ける", async () => {
    for (const req of [new Request("https://joifup.com/nope"), post(valid)]) {
      const res = await worker.fetch(req, env());
      expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });
});
