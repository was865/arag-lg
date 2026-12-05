import { describe, expect, it } from "vitest";
import { formatSql, sqlPurpose } from "@/lib/chat/sql-format";

describe("formatSql（specs/042 R12）", () => {
  it("句ごとに改行し、WHERE の AND・OR を字下げする", () => {
    const sql = "SELECT * FROM parts WHERE part_no LIKE '%P-1042%' OR name LIKE '%P-1042%' ORDER BY part_no";
    expect(formatSql(sql)).toBe(
      ["SELECT *", "FROM parts", "WHERE part_no LIKE '%P-1042%'", "  OR name LIKE '%P-1042%'", "ORDER BY part_no"].join("\n"),
    );
  });
  it("括弧と文字列の中の語では切らない", () => {
    const sql = "SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE part_no = 'from where' AND date <= '2026-11-18'";
    expect(formatSql(sql)).toBe(
      ["SELECT COALESCE(SUM(qty), 0)", "FROM stock_moves", "WHERE part_no = 'from where'", "  AND date <= '2026-11-18'"].join("\n"),
    );
  });
  it("JOIN・GROUP BY・LIMIT も行を分ける。BETWEEN の AND は分けない", () => {
    const sql =
      "SELECT a.x, COUNT(*) FROM a LEFT JOIN b ON a.id = b.a_id WHERE a.d BETWEEN 1 AND 5 GROUP BY a.x HAVING COUNT(*) > 1 LIMIT 10";
    expect(formatSql(sql)).toBe(
      [
        "SELECT a.x, COUNT(*)",
        "FROM a",
        "LEFT JOIN b ON a.id = b.a_id",
        "WHERE a.d BETWEEN 1 AND 5",
        "GROUP BY a.x",
        "HAVING COUNT(*) > 1",
        "LIMIT 10",
      ].join("\n"),
    );
  });
  it("もとの空白・改行はまとめ、短い文はそのまま", () => {
    expect(formatSql("SELECT 1")).toBe("SELECT 1");
    expect(formatSql("select *\n  from t   where x = 1")).toBe(["select *", "from t", "where x = 1"].join("\n"));
  });
  it("SQL でない文（Odoo の RPC など）は変えない", () => {
    const rpc = "product.product.search_read([['default_code', '=', 'P-1042']], fields=['name'])";
    expect(formatSql(rpc)).toBe(rpc);
  });
});

describe("sqlPurpose（specs/042 R13）", () => {
  it("合計・件数・最大などの集計を言い表す", () => {
    expect(sqlPurpose("SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE part_no = 'P-1042'")).toBe("stock_moves の qty を合計");
    expect(sqlPurpose("SELECT COUNT(*) FROM purchase_orders WHERE status = '発注済み'")).toBe("purchase_orders の件数を数える");
    expect(sqlPurpose("SELECT MAX(date) FROM stock_moves")).toBe("stock_moves の date の最大");
  });
  it("条件で探す・並べて先頭を取る・全部読む", () => {
    expect(sqlPurpose("SELECT * FROM parts WHERE part_no LIKE '%P-1042%'")).toBe("parts から条件に合う行を探す");
    expect(sqlPurpose("SELECT date, kind, qty FROM stock_moves WHERE part_no = 'P-1042' ORDER BY date DESC LIMIT 1")).toBe(
      "stock_moves から date の新しい順に 1 件",
    );
    expect(sqlPurpose("SELECT * FROM parts ORDER BY part_no")).toBe("parts の行をすべて読む");
  });
  it("書き込み・分からない文", () => {
    expect(sqlPurpose("UPDATE parts SET reorder = 5 WHERE part_no = 'P-1'")).toBe("parts を書き換える");
    expect(sqlPurpose("PRAGMA table_info(parts)")).toBeNull();
  });
});
