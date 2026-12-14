// 名刺の QR から来た数を、Analytics Engine から日・印・ページごとに読み出す。
//
//   npm run clicks -- [--since YYYY-MM-DD]
//
// 環境変数 CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_ANALYTICS_TOKEN（権限は Account Analytics: Read だけ）を読む。
// 書き込みの形は worker/visit.ts、設計は ~/Joifup/notes/document/054-joifup-site-as-card-landing-design.md 8.。fde の site/scripts/clicks.ts を縮めたもの。

export const DATASET = "joifup_site_clicks";

export function reportSql(since: string): string {
  // SQL に文字列で埋め込むので、日付の形だけを通す
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error(`--since は YYYY-MM-DD で渡す: ${since}`);
  return `SELECT formatDateTime(timestamp, '%Y-%m-%d') AS day, index1 AS r, blob2 AS path, SUM(_sample_interval) AS n FROM ${DATASET} WHERE blob1 = 'view' AND timestamp >= toDateTime('${since} 00:00:00') GROUP BY day, r, path ORDER BY day FORMAT JSON`;
}

export function parseSince(args: string[], fallback: string): string {
  for (const a of args) if (a.startsWith("--") && a !== "--since") throw new Error(`知らないオプション: ${a}`);
  const index = args.indexOf("--since");
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error("--since の後に YYYY-MM-DD を渡す");
  return value;
}

export type Row = { day: unknown; r: unknown; path: unknown; n: number | string };

// 表を壊す・端末を操作する文字を外から来た値から除き、表の区切りの | をエスケープする。
const STRIP = /[\p{C}\p{Zl}\p{Zp}]/gu;
const cell = (value: unknown): string => String(value).replace(STRIP, "").replaceAll("|", "\\|");

export function formatReport(rows: Row[]): string {
  if (rows.length === 0) return "まだ記録はありません。";
  return ["| 日（UTC） | 印 | ページ | 件数 |", "| --- | --- | --- | --- |", ...rows.map((x) => `| ${cell(x.day)} | ${cell(x.r)} | ${cell(x.path)} | ${Number(x.n)} |`)].join("\n");
}

export function parseRows<T>(text: string): T[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Analytics Engine の応答が JSON でない: ${text}`);
  }
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new Error(`Analytics Engine の応答に data が無い: ${text}`);
  return data as T[];
}

async function querySql(sql: string): Promise<string> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_ANALYTICS_TOKEN;
  if (!accountId || !token) throw new Error("CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_ANALYTICS_TOKEN を設定する");
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: sql,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Analytics Engine の SQL API が ${res.status} を返した: ${text}`);
  return text;
}

async function main(args: string[]): Promise<void> {
  // 既定は Analytics Engine の保持期間（3か月）ぶん
  const since = parseSince(args, new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10));
  console.log(formatReport(parseRows<Row>(await querySql(reportSql(since)))));
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
