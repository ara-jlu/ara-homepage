// 名刺の QR から来た数を Workers Analytics Engine に1件ずつ書く。印・パス・国だけを書き、User-Agent と IP は取らない。
// 設計は ~/Joifup/notes/document/054-joifup-site-as-card-landing-design.md 8.。
import { isVisitToken } from "../src/scripts/visit";
import { readCapped } from "./shared";

type AnalyticsSink = { writeDataPoint(point: { indexes?: string[]; blobs?: string[] }): void };

export interface VisitEnv {
  CLICKS: AnalyticsSink;
}

const MAX_BODY = 1024;
const MAX_PATH = 200;
const PATH_STRIP = /[\p{C}\p{Zl}\p{Zp}]/gu;

// 計測の失敗も入力の誤りも、送った側に見せる理由が無いので、いつも 204 を返す。
const noContent = (): Response => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

function cleanPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/")) return null;
  return value.replace(PATH_STRIP, "").slice(0, MAX_PATH);
}

export async function handleVisit(request: Request, env: VisitEnv): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
  const text = await readCapped(request, MAX_BODY);
  if (text === null) return noContent();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return noContent();
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return noContent();
  const { r, path } = body as Record<string, unknown>;
  const cleaned = cleanPath(path);
  if (!isVisitToken(r) || cleaned === null) return noContent();
  const cf = (request as Request & { cf?: { country?: unknown } }).cf;
  const country = typeof cf?.country === "string" ? cf.country : "";
  try {
    env.CLICKS.writeDataPoint({ indexes: [r], blobs: ["view", cleaned, country] });
  } catch {
    // 書けなくても送った側には関係が無い
  }
  return noContent();
}
