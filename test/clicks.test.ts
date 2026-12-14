import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DATASET, formatReport, parseRows, parseSince, reportSql } from "../scripts/clicks";

describe("読み出し", () => {
  it("データセットの名前が wrangler.jsonc と同じ", () => {
    expect(readFileSync(resolve(import.meta.dirname, "../wrangler.jsonc"), "utf8")).toContain(`"dataset": "${DATASET}"`);
  });

  it("SQL は view だけを日・印・ページごとに足す", () => {
    expect(reportSql("2026-12-01")).toBe(
      "SELECT formatDateTime(timestamp, '%Y-%m-%d') AS day, index1 AS r, blob2 AS path, SUM(_sample_interval) AS n FROM joifup_site_clicks WHERE blob1 = 'view' AND timestamp >= toDateTime('2026-12-01 00:00:00') GROUP BY day, r, path ORDER BY day FORMAT JSON",
    );
  });

  it("日付の形でない since は SQL に入れずに落とす", () => {
    expect(() => reportSql("2026-12-01'; DROP")).toThrow();
  });

  it("--since の値を取り出し、無ければ既定を使い、値が無ければ落とす", () => {
    expect(parseSince(["--since", "2026-12-01"], "x")).toBe("2026-12-01");
    expect(parseSince([], "2026-09-01")).toBe("2026-09-01");
    expect(() => parseSince(["--since"], "x")).toThrow();
    expect(() => parseSince(["--nope"], "x")).toThrow();
  });

  it("表にする。表を壊す文字はエスケープし、制御文字は除く", () => {
    expect(formatReport([])).toBe("まだ記録はありません。");
    expect(formatReport([{ day: "2026-12-14", r: "card", path: "/a|b\u0007", n: "2" }])).toBe(
      ["| 日（UTC） | 印 | ページ | 件数 |", "| --- | --- | --- | --- |", "| 2026-12-14 | card | /a\\|b | 2 |"].join("\n"),
    );
  });

  it("応答に data が無ければ落とす", () => {
    expect(parseRows('{"data":[{"n":1}]}')).toEqual([{ n: 1 }]);
    expect(() => parseRows("{}")).toThrow();
    expect(() => parseRows("not json")).toThrow();
  });
});
