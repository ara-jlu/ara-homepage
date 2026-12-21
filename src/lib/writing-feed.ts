// ビルドのときに blog の RSS を読み、「最近書いたもの」に並べる項目を作る。
// 取れなくてもビルドは止めない。代わりに件数と理由を報告のファイルに書き、デプロイの通知で気づけるようにする。
import { writeFileSync } from "node:fs";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { hasDtd, readCapped, selectItems, type RawEntry, type WritingItem } from "./writing-rules";

export type { WritingItem };
export type WritingResult = { items: WritingItem[]; reason: string | null };

const DEFAULT_FEED_URL = "https://blog.joifup.com/rss.xml";
const TIMEOUT_MS = 10_000;

export function parseFeed(xml: string): WritingItem[] {
  if (hasDtd(xml) || XMLValidator.validate(xml) !== true) throw new Error("invalid xml");
  const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, isArray: (name) => name === "item" });
  const doc = parser.parse(xml) as { rss?: { channel?: { item?: unknown[] } } };
  const raw = doc.rss?.channel?.item ?? [];
  const entries = raw.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null);
  return selectItems(entries as RawEntry[]);
}

async function fetchItems(url: string): Promise<WritingResult> {
  let res: Response;
  let text: string | null;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return { items: [], reason: `http ${res.status}` };
    text = await readCapped(res);
  } catch {
    return { items: [], reason: "fetch failed" };
  }
  if (text === null) return { items: [], reason: "too large" };
  let items: WritingItem[];
  try {
    items = parseFeed(text);
  } catch {
    return { items: [], reason: "invalid xml" };
  }
  return items.length === 0 ? { items, reason: "no items" } : { items, reason: null };
}

export async function loadWriting(options: { url?: string; reportPath?: string } = {}): Promise<WritingResult> {
  const url = options.url ?? process.env.WRITING_FEED_URL ?? DEFAULT_FEED_URL;
  const reportPath = options.reportPath ?? process.env.WRITING_REPORT_PATH ?? "writing-report.json";
  const result = await fetchItems(url);
  try {
    writeFileSync(reportPath, JSON.stringify({ count: result.items.length, reason: result.reason }));
  } catch {
    console.warn("writing: 報告のファイルを書けなかった");
  }
  if (result.reason !== null) console.warn(`writing: 最近書いたものを出さない (${result.reason})`);
  return result;
}
