// 問い合わせの受け口。Turnstile で判定してから、send_email の束ねでメールを1通送る。内容は保存しない。
// ログには固定の文字列と Turnstile の理由のコードだけを出し、入力・宛先・例外の中身は出さない。
// 設計の置き場所: ~/Joifup/notes/document/044-joifup-site-build-spec.md の 2026-12-04 の追記、fde の notes/document/172-contact-to-cloudflare-email-sending-spec 判断1〜3。
import { CONTACT_LIMITS, isContactEmail, isContactKind } from "../src/scripts/contact-api";
import { FROM_ADDRESS, buildNotification, type Inquiry } from "./notification";
import { oneLine, readCapped } from "./shared";

export type SendMail = (from: string, to: string, raw: string) => Promise<void>;

export interface ContactEnv {
  TURNSTILE_SECRET_KEY?: string;
  NOTIFY_TO?: string;
}

const MAX_BODY = 16 * 1024;
const MAX_TOKEN = 4096;
const TIMEOUT_MS = 10_000;
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const within = (value: string, limit: number): boolean => Array.from(value).length <= limit;

const reply = (status: number, body: object): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

function parse(body: unknown): (Inquiry & { token: string }) | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { name, email, kind, message, token } = body as Record<string, unknown>;
  if (typeof name !== "string" || oneLine(name).trim() === "" || !within(name, CONTACT_LIMITS.name)) return null;
  if (!isContactEmail(email)) return null;
  if (!isContactKind(kind)) return null;
  if (typeof message !== "string" || message.trim() === "" || !within(message, CONTACT_LIMITS.message)) return null;
  if (typeof token !== "string" || token === "" || token.length > MAX_TOKEN) return null;
  return { name: oneLine(name).trim(), email, kind, message: message.trim(), token };
}

async function verified(token: string, secret: string): Promise<boolean> {
  try {
    const res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json()) as { success?: unknown; "error-codes"?: unknown };
    if (data.success === true) return true;
    const codes = Array.isArray(data["error-codes"]) ? data["error-codes"].filter((c): c is string => typeof c === "string") : [];
    console.error("contact: siteverify failed", codes);
    return false;
  } catch {
    console.error("contact: siteverify request failed");
    return false;
  }
}

const defaultMeta = () => ({ date: new Date(), messageId: crypto.randomUUID() });

export async function handleContact(request: Request, env: ContactEnv, sendMail: SendMail, meta = defaultMeta): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return reply(403, { error: "origin" });
  if (!(request.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) return reply(415, { error: "invalid" });
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY) return reply(413, { error: "invalid" });

  let text: string | null;
  try {
    text = await readCapped(request, MAX_BODY);
  } catch {
    return reply(400, { error: "invalid" });
  }
  if (text === null) return reply(request.body === null ? 400 : 413, { error: "invalid" });

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { error: "invalid" });
  }
  const inquiry = parse(body);
  if (inquiry === null) return reply(400, { error: "invalid" });

  if (!env.TURNSTILE_SECRET_KEY || !isContactEmail(env.NOTIFY_TO)) return reply(503, { error: "send" });
  if (!(await verified(inquiry.token, env.TURNSTILE_SECRET_KEY))) return reply(403, { error: "challenge" });
  try {
    await sendMail(FROM_ADDRESS, env.NOTIFY_TO, buildNotification(inquiry, env.NOTIFY_TO, meta()));
  } catch {
    // 例外の文には宛先や入力が入りうるので出さない。
    console.error("contact: send failed");
    return reply(502, { error: "send" });
  }
  return reply(200, { ok: true });
}
