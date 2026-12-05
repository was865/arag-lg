/**
 * 社内システムの SQL を読みやすくする（specs/042 R12・R13）。
 * - formatSql: 句ごとに改行し、WHERE・HAVING の AND・OR を字下げする。括弧・文字列の中は触らない。
 * - sqlPurpose: 何をしている文かを一言で（社内システムが用途を返さないときの推し量り）。表と列の名前はそのまま使う。
 */

/** 行の頭に置く句（長いものを先に。照合は大文字小文字を問わない） */
const CLAUSES = [
  "LEFT OUTER JOIN",
  "RIGHT OUTER JOIN",
  "LEFT JOIN",
  "RIGHT JOIN",
  "INNER JOIN",
  "CROSS JOIN",
  "JOIN",
  "FROM",
  "WHERE",
  "GROUP BY",
  "HAVING",
  "ORDER BY",
  "LIMIT",
  "OFFSET",
  "UNION ALL",
  "UNION",
  "SET",
  "VALUES",
].map((k) => ({ k, re: new RegExp(`^${k.replace(/ /g, " ")}\\b`, "i") }));

/** 文字列の外の空白を 1 つにまとめる */
function squash(src: string): string {
  let out = "";
  let quote: string | null = null;
  for (const c of src) {
    if (quote) {
      out += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      out += c;
    } else if (/\s/.test(c)) {
      if (!out.endsWith(" ")) out += " ";
    } else out += c;
  }
  return out.trim();
}

export function formatSql(text: string): string {
  const src = text.trim();
  if (!/^(select|with|update|delete|insert)\b/i.test(src)) return text;
  const s = squash(src);
  let out = "";
  let depth = 0;
  let quote: string | null = null;
  // WHERE・HAVING の中か（AND・OR を字下げする）。BETWEEN の後の AND は分けない
  let cond = false;
  let between = false;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (quote) {
      out += c;
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && i > 0 && s[i - 1] === " " && /[A-Za-z]/.test(c)) {
      const rest = s.slice(i);
      const clause = CLAUSES.find(({ re }) => re.test(rest));
      if (clause) {
        out = `${out.trimEnd()}\n${rest.slice(0, clause.k.length)}`;
        cond = /^(WHERE|HAVING)$/.test(clause.k);
        between = false;
        i += clause.k.length;
        continue;
      }
      const m = /^(AND|OR|BETWEEN)\b/i.exec(rest);
      if (m) {
        const w = m[1].toUpperCase();
        if (w === "BETWEEN") between = true;
        else if (w === "AND" && between) between = false;
        else if (cond) {
          out = `${out.trimEnd()}\n  ${m[1]}`;
          i += m[1].length;
          continue;
        }
      }
    }
    out += c;
    i++;
  }
  return out;
}

const AGG: Record<string, string> = { max: "最大", min: "最小", avg: "平均" };

export function sqlPurpose(text: string): string | null {
  const s = squash(text);
  let m = /^update\s+(\w+)/i.exec(s);
  if (m) return `${m[1]} を書き換える`;
  m = /^insert\s+into\s+(\w+)/i.exec(s);
  if (m) return `${m[1]} に行を足す`;
  m = /^delete\s+from\s+(\w+)/i.exec(s);
  if (m) return `${m[1]} から行を消す`;
  m = /^select\s+(.*?)\s+from\s+(\w+)(.*)$/i.exec(s);
  if (!m) return null;
  const [, cols, table, tail] = m;
  const agg = /^(?:coalesce\(\s*)?(sum|count|max|min|avg)\(\s*([^)]*?)\s*\)/i.exec(cols);
  if (agg) {
    const f = agg[1].toLowerCase();
    if (f === "count") return `${table} の件数を数える`;
    if (f === "sum") return `${table} の ${agg[2]} を合計`;
    return `${table} の ${agg[2]} の${AGG[f]}`;
  }
  const lim = /order by\s+(\w+)(\s+desc)?.*?\blimit\s+(\d+)/i.exec(tail);
  if (lim) {
    const time = /date|time|_at$|日/i.test(lim[1]);
    const dir = lim[2] ? (time ? "新しい" : "大きい") : time ? "古い" : "小さい";
    return `${table} から ${lim[1]} の${dir}順に ${lim[3]} 件`;
  }
  if (/\bwhere\b/i.test(tail)) return `${table} から条件に合う行を探す`;
  return `${table} の行をすべて読む`;
}
