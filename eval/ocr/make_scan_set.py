"""OCR の比べ用の合成の走査セットを作る（specs/050）。

日本語の文（評価用の docx の本文）・表・点検票の形の頁を画像に描き、劣化（軽・中・重）を掛けて
文字の層の無い PDF にする。正解（頁ごとの行の文と表のセル）は JSON に出す。
乱数は固定で、同じものが毎回できる。

    cd api && uv run python ../eval/ocr/make_scan_set.py ../eval/.cache/ocr_scan

出力: scan_ja.pdf・truth_ja.json（日本語 40 頁）、
scan_zh.pdf・truth_zh.json（中国語 2 頁。直しを掛けないことの確かめ）
フォントは macOS のヒラギノ（角ゴ W3・W6・明朝）と Hiragino Sans GB（中国語）。
"""

import io
import json
import random
import re
import sys
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "eval/assets/harukaze_mix/docs"
DPI = 200
W, H = int(8.27 * DPI), int(11.69 * DPI)
MARGIN = int(0.8 * DPI)
FONTS = {
    "gothic": "/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc",
    "bold": "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc",
    "mincho": "/System/Library/Fonts/ヒラギノ明朝 ProN.ttc",
    "zh": "/System/Library/Fonts/Hiragino Sans GB.ttc",
}
LEVELS = ("light", "medium", "heavy")

# 前の比較で読み違えの多かった字（かな ↔ 漢字、日本語の字形 ↔ 簡体字の字形）を含む文
TRICKY = [
    "測定値と判定を点検票に記入する。吐出圧力は 0.39 MPa で良。",
    "軸受温度が毎回高めのため、検査の結果を証明書に添えて交換を推奨する。",
    "ハルカゼ精工のカタログに載るトルクとカップリングの値を確かめる。",
    "愛知の協力会社へ換気扇の点検を依頼し、査定の結果を報告する。",
    "パッキン・メカニカルシール・ドレンバルブの漏れを毎月確かめる。",
]
ITEMS = [
    "振動速度",
    "軸受温度",
    "吐出圧力",
    "吸込圧力",
    "シール部の漏れ",
    "電流値",
    "絶縁抵抗",
    "異音",
    "流量",
    "回転数",
]
UNITS = [("mm/s", 1), ("℃", 0), ("MPa", 2), ("A", 1), ("MΩ", 0), ("m³/h", 1), ("rpm", 0)]
JUDGE = ["良", "要注意", "不良", "良", "良"]
NAMES = ["小野寺 健", "高梨 真理", "佐々木 翔", "村田 恵", "加藤 誠一"]
EQUIP = ["冷却水ポンプ", "給水ポンプ", "空気圧縮機", "排水ポンプ", "送風機"]


def docx_paragraphs(path: Path) -> list[str]:
    xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    out = []
    for para in re.findall(r"<w:p[ >].*?</w:p>", xml, flags=re.S):
        text = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", para)).strip()
        if len(text) >= 12:
            out.append(text)
    return out


def corpus() -> list[str]:
    paras: list[str] = []
    for name in sorted(DOCS.glob("w0*.docx")):
        paras += docx_paragraphs(name)
    return [p for p in paras if _cp932(p)]


def _cp932(s: str) -> bool:
    try:
        s.encode("cp932")
    except UnicodeEncodeError:
        return False
    return True


def font(kind: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONTS[kind], size)


def wrap(text: str, f: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines, cur = [], ""
    for ch in text:
        if f.getlength(cur + ch) > width and cur:
            lines.append(cur)
            cur = ch
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


class Page:
    def __init__(self) -> None:
        self.img = Image.new("L", (W, H), 255)
        self.draw = ImageDraw.Draw(self.img)
        self.lines: list[dict] = []
        self.tables: list[dict] = []
        self.y = MARGIN

    def text(self, s: str, f: ImageFont.FreeTypeFont, x: int | None = None, gap: float = 0.55) -> None:
        x = MARGIN if x is None else x
        self.draw.text((x, self.y), s, font=f, fill=20)
        box = self.draw.textbbox((x, self.y), s, font=f)
        self.lines.append({"text": s, "bbox": list(box)})
        self.y += int(f.size * (1 + gap))

    def para(self, s: str, f: ImageFont.FreeTypeFont) -> None:
        for line in wrap(s, f, W - 2 * MARGIN):
            if self.y > H - MARGIN - f.size * 2:
                return
            self.text(line, f)
        self.y += int(f.size * 0.6)

    def table(self, rows: list[list[str]], f: ImageFont.FreeTypeFont, widths: list[int]) -> None:
        row_h = int(f.size * 2.0)
        x0, y0 = MARGIN, self.y
        xs = [x0]
        for w in widths:
            xs.append(xs[-1] + w)
        for i, row in enumerate(rows):
            y = y0 + i * row_h
            for j, cell in enumerate(row):
                self.draw.text((xs[j] + 12, y + row_h * 0.22), cell, font=f, fill=20)
        for i in range(len(rows) + 1):
            self.draw.line([(x0, y0 + i * row_h), (xs[-1], y0 + i * row_h)], fill=40, width=2)
        for x in xs:
            self.draw.line([(x, y0), (x, y0 + len(rows) * row_h)], fill=40, width=2)
        self.tables.append({"rows": rows, "bbox": [x0, y0, xs[-1], y0 + len(rows) * row_h]})
        self.y = y0 + len(rows) * row_h + int(f.size * 1.5)


def degrade(img: Image.Image, level: str, rng: random.Random) -> Image.Image:
    a = np.asarray(img, dtype=np.float32)
    nprng = np.random.default_rng(rng.randrange(1 << 30))
    if level == "light":
        a += nprng.normal(0, 6, a.shape)
        angle, blur, scale, q = rng.uniform(-0.2, 0.2), 0.0, 1.0, 85
    elif level == "medium":
        a += nprng.normal(0, 12, a.shape)
        angle, blur, scale, q = rng.uniform(-0.6, 0.6), 0.6, 0.8, 60
    else:
        a += nprng.normal(0, 18, a.shape)
        speck = nprng.random(a.shape)
        a[speck < 0.003] = 0
        a[speck > 0.997] = 255
        grad = np.linspace(0, 35, a.shape[1])[None, :]  # 片側が暗い（コピー機のむら）
        a -= grad
        angle, blur, scale, q = rng.uniform(-1.0, 1.0), 1.0, 0.65, 40
    out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    out = out.rotate(angle, resample=Image.Resampling.BILINEAR, fillcolor=245)
    if blur:
        out = out.filter(ImageFilter.GaussianBlur(blur))
    if scale != 1.0:
        out = out.resize((int(W * scale), int(H * scale)), Image.Resampling.BILINEAR).resize((W, H))
    buf = io.BytesIO()
    out.save(buf, "JPEG", quality=q)
    return Image.open(io.BytesIO(buf.getvalue())).convert("L")


def prose_page(rng: random.Random, paras: list[str]) -> Page:
    pg = Page()
    kind = rng.choice(["gothic", "gothic", "mincho"])
    pg.text(
        rng.choice(["設備保全規程（抜粋）", "分解手順書 第3版", "品質会議 議事録"]), font("bold", 46), gap=1.0
    )
    body = font(kind, rng.choice([30, 32, 34]))
    pg.para(rng.choice(TRICKY), body)
    while pg.y < H - MARGIN - 200:
        pg.para(rng.choice(paras), body)
    return pg


def num(rng: random.Random, digits: int) -> str:
    v = rng.uniform(0.1, 120)
    return f"{v:.{digits}f}"


def table_page(rng: random.Random) -> Page:
    pg = Page()
    pg.text(f"保守記録 2026年{rng.randint(1, 12)}月", font("bold", 44), gap=1.0)
    f = font("gothic", 30)
    rows = [["設備ID", "部品番号", "点検項目", "測定値", "判定"]]
    for _ in range(rng.randint(10, 16)):
        item = rng.choice(ITEMS)
        unit, d = rng.choice(UNITS)
        rows.append(
            [
                f"PM-{rng.randint(1, 40):02d}",
                f"SK-{rng.choice([300, 320, 450])}-{rng.randint(1, 99):02d}",
                item,
                f"{num(rng, d)} {unit}",
                rng.choice(JUDGE),
            ]
        )
    pg.table(rows, f, [200, 270, 330, 270, 170])
    pg.para(rng.choice(TRICKY), font("gothic", 30))
    return pg


def form_page(rng: random.Random, paras: list[str]) -> Page:
    pg = Page()
    pg.text("月次点検票（様式 MR-7）", font("gothic", 50), gap=0.8)
    f = font("gothic", 34)
    pg.text("株式会社ハルカゼ精工 浜松第二工場 保全課", font("gothic", 30), gap=1.2)
    eq = rng.choice(EQUIP)
    pg.text(f"設備ID: PM-{rng.randint(1, 40):02d}　設備名: {eq}（HP-{rng.choice([300, 320])}）", f)
    pg.text(
        f"点検日: 2026年{rng.randint(1, 12)}月{rng.randint(1, 28)}日　点検者: {rng.choice(NAMES)}", f, gap=1.2
    )
    rows = [["点検項目", "測定値", "判定"]]
    for item in rng.sample(ITEMS, 6):
        unit, d = rng.choice(UNITS)
        rows.append([item, f"{num(rng, d)} {unit}", rng.choice(JUDGE)])
    pg.table(rows, f, [420, 360, 260])
    pg.para("備考: " + rng.choice(TRICKY), f)
    pg.para(rng.choice(paras), f)
    pg.text(f"確認: 保全課長 {rng.choice(NAMES)}", f)
    return pg


ZH = [
    "设备点检记录：测定值为 0.39 兆帕，压力正常，轴承温度偏高，建议更换。",
    "检查人员每月对冷却水泵进行检验，并将结果报告给质量部门。",
    "本规程适用于浜松第二工厂所有设备的维护与保养工作，负责人须签字确认。",
]


def zh_page(rng: random.Random) -> Page:
    pg = Page()
    pg.text("月度点检表", font("zh", 46), gap=1.0)
    f = font("zh", 32)
    for _ in range(8):
        pg.para(rng.choice(ZH), f)
    return pg


def save(pages: list[Page], levels: list[str], out: Path, name: str, rng: random.Random) -> None:
    imgs = [degrade(p.img, lv, rng) for p, lv in zip(pages, levels, strict=True)]
    imgs[0].save(out / f"scan_{name}.pdf", save_all=True, append_images=imgs[1:], resolution=DPI)
    truth = [
        {"page": i + 1, "level": lv, "lines": p.lines, "tables": p.tables, "px_per_pt": DPI / 72}
        for i, (p, lv) in enumerate(zip(pages, levels, strict=True))
    ]
    (out / f"truth_{name}.json").write_text(json.dumps(truth, ensure_ascii=False, indent=1))


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(20261210)
    paras = corpus()
    pages: list[Page] = []
    for i in range(40):
        kind = ("prose", "table", "form", "prose")[i % 4]
        pages.append(
            prose_page(rng, paras)
            if kind == "prose"
            else table_page(rng)
            if kind == "table"
            else form_page(rng, paras)
        )
    save(pages, [LEVELS[(i // 4) % 3] for i in range(40)], out, "ja", rng)
    save([zh_page(rng), zh_page(rng)], ["light", "medium"], out, "zh", rng)
    chars = sum(len(ln["text"]) for p in pages for ln in p.lines) + sum(
        len(c) for p in pages for t in p.tables for r in t["rows"] for c in r
    )
    print(f"{len(pages)} 頁・{chars} 字 → {out}")


if __name__ == "__main__":
    main()
