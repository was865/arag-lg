"""OCR が出した中国語の字形を日本語の字形に直す（specs/050）。

日本語の OCR（PP-OCRv6 など）は「測定値」を「測定值」、「吐出圧力」を「吐出压力」と読むことがある。
直すのは次の条件をすべて満たす字だけ:
- OCR の言語に日本語を名指ししている（`ocr_lang`）
- 文書が日本語（ひらがなを含む。中国語の文書は変えない）
- その字が OCR の文（走査の頁・画像の文字認識）にある。PDF の文字の層にある文は変えない
- 対応表（`ja_glyphs_table`）にある = cp932 で書けず、日本語の字形が 1 つに決まる字

文の中の字を差し替えるだけで、項目・表の構造・bbox（prov）には触れない。OCR の生の文は
`TextItem.orig` に残り、直した字は戻り値（ingest の記録 `parse_report.json` の `docling.ocr_glyphs`）に残す。
"""

import re
from collections import Counter
from pathlib import Path
from typing import Any

from docling_core.types.doc.document import DoclingDocument

from arag.ingest.ja_glyphs_table import PAIRS, SOURCE

JA_GLYPHS: dict[str, str] = {PAIRS[i]: PAIRS[i + 1] for i in range(0, len(PAIRS), 2)}

IMAGE_EXTS = frozenset({"png", "jpg", "jpeg", "tif", "tiff", "webp", "bmp"})
HIRAGANA_MIN = 5
HIRAGANA_RATIO = 0.05
WINDOW = 2  # 文字の層と突き合わせるときの前後の字数
SAMPLE = 4  # 記録に残す前後の字数

_HIRA = re.compile(r"[ぁ-ゟ]")
_HAN = re.compile(r"[㐀-䶿一-鿿豈-﫿]")
_SPACE = re.compile(r"\s+")


def fix_text(text: str) -> tuple[str, dict[tuple[str, str], int]]:
    """対応表の字をすべて直す。戻り値は（直した文, {(前, 後): 回数}）。"""
    changes: Counter[tuple[str, str]] = Counter()
    out = []
    for ch in text:
        dst = JA_GLYPHS.get(ch)
        if dst is None:
            out.append(ch)
        else:
            out.append(dst)
            changes[(ch, dst)] += 1
    return "".join(out), dict(changes)


def is_japanese(text: str) -> bool:
    """ひらがなが一定以上あれば日本語とみなす（中国語の文にひらがなは出ない）。"""
    hira = len(_HIRA.findall(text))
    han = len(_HAN.findall(text))
    return hira >= HIRAGANA_MIN and hira / max(hira + han, 1) >= HIRAGANA_RATIO


def wants_japanese(ocr_lang: list[str]) -> bool:
    """OCR の言語に日本語を名指ししているか（`iso:ja`・`iso:ja-Jpan`・`ja` など）。"""
    for lang in ocr_lang:
        code = lang.strip().lower().removeprefix("iso:")
        if code == "ja" or code.startswith("ja-") or code in ("jpn", "japan", "japanese"):
            return True
    return False


def _text_layers(path: Path) -> dict[int, str]:
    """PDF の頁ごとの文字の層（空白を除く）。読めなければ空（= すべて OCR とみなす）。"""
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        return {i: _SPACE.sub("", page.extract_text() or "") for i, page in enumerate(reader.pages, start=1)}
    except Exception:
        return {}


def _page(item: Any) -> int | None:
    prov = getattr(item, "prov", None)
    return prov[0].page_no if prov else None


class _Fixer:
    def __init__(self, layers: dict[int, str]) -> None:
        self.layers = layers
        self.counts: Counter[tuple[int | None, str, str]] = Counter()
        self.samples: dict[tuple[int | None, str, str], str] = {}

    def fix(self, text: str, page: int | None) -> str:
        if not any(ch in JA_GLYPHS for ch in text):
            return text
        layer = self.layers.get(page or 0, "")
        out = list(text)
        for i, ch in enumerate(text):
            dst = JA_GLYPHS.get(ch)
            if dst is None:
                continue
            if layer:
                window = _SPACE.sub("", text[max(0, i - WINDOW) : i + WINDOW + 1])
                if window in layer:
                    continue  # PDF の文字の層にある文（OCR ではない）
            out[i] = dst
            key = (page, ch, dst)
            self.counts[key] += 1
            self.samples.setdefault(key, text[max(0, i - SAMPLE) : i + SAMPLE + 1].strip())
        return "".join(out)

    def changes(self) -> list[dict[str, Any]]:
        keys = sorted(self.counts, key=lambda k: (k[0] or 0, -self.counts[k], k[1]))
        return [
            {
                "page": p,
                "from": a,
                "to": b,
                "count": self.counts[(p, a, b)],
                "sample": self.samples[(p, a, b)],
            }
            for p, a, b in keys
        ]


def fix_ocr_glyphs(doc: DoclingDocument, path: Path, ext: str, ocr_lang: list[str]) -> dict[str, Any]:
    """文書の OCR の文に対応表を掛ける（文書をその場で直す）。戻り値は記録に残す要約。"""
    ext = ext.lower()
    result: dict[str, Any] = {"applied": False, "reason": None, "source": SOURCE, "changes": []}
    if ext != "pdf" and ext not in IMAGE_EXTS:
        result["reason"] = "no_ocr"
        return result
    if not wants_japanese(ocr_lang):
        result["reason"] = "ocr_not_japanese"
        return result
    all_text = "".join(
        [t.text for t in doc.texts] + [c.text for tb in doc.tables for c in tb.data.table_cells]
    )
    if not is_japanese(all_text):
        result["reason"] = "not_japanese"
        return result

    fixer = _Fixer(_text_layers(path) if ext == "pdf" else {})
    for t in doc.texts:
        new = fixer.fix(t.text, _page(t))
        if new != t.text:
            t.text = new  # orig は OCR の生の文のまま残す
    for tb in doc.tables:
        page = _page(tb)
        for cell in tb.data.table_cells:
            cell.text = fixer.fix(cell.text, page)
    result["applied"] = True
    result["changes"] = fixer.changes()
    return result


def describe_changes(changes: list[dict[str, Any]]) -> str:
    """「值→値 ×2、压→圧 ×1」の形にまとめる。"""
    return "、".join(f"{c['from']}→{c['to']} ×{c['count']}" for c in changes)
