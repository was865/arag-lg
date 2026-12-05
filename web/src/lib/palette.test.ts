/**
 * 危険色と朱の見分け（specs/042 R1）。globals.css の値を読み、色相の差とコントラストを確かめる。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCENT_TONES } from "@/lib/accent";

const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  return css.slice(start, css.indexOf("\n}", start));
}
function value(selector: string, name: string): string {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(block(selector));
  if (!m) throw new Error(`${selector} ${name} が見つからない`);
  return m[1].toLowerCase();
}
function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function hue(hex: string): number {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
function hueGap(a: string, b: string): number {
  const d = Math.abs(hue(a) - hue(b)) % 360;
  return Math.min(d, 360 - d);
}

const shu = ACCENT_TONES["#D2402B"];

describe("危険色（specs/042 R1）", () => {
  it("明るいテーマ: 朱から色相を 30° 以上離し、白と紙の地に 4.5:1 以上", () => {
    const danger = value(".theme-light", "--danger");
    expect(hueGap(danger, shu.ink)).toBeGreaterThanOrEqual(30);
    expect(contrast(danger, value(".theme-light", "--surface"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(danger, value(".theme-light", "--bg"))).toBeGreaterThanOrEqual(4.5);
  });
  it("暗いテーマ: 明るい朱から色相を 30° 以上離し、一番明るい面と地に 4.5:1 以上", () => {
    const danger = value(".theme-dark", "--danger");
    expect(hueGap(danger, shu.bright)).toBeGreaterThanOrEqual(30);
    expect(contrast(danger, value(".theme-dark", "--surface-elev"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(danger, value(".theme-dark", "--bg"))).toBeGreaterThanOrEqual(4.5);
  });
  it("塗りの危険色は両テーマとも朱から離れ、白い文字に 4.5:1 以上", () => {
    for (const theme of [".theme-light", ".theme-dark"]) {
      const fill = value(theme, "--danger-fill");
      expect(hueGap(fill, shu.ink)).toBeGreaterThanOrEqual(30);
      expect(contrast(fill, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    }
  });
});
