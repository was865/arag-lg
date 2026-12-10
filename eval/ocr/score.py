"""合成の走査セットを解析し、OCR の字形の直しの前と後を比べる（specs/050）。

    cd api && uv run python ../eval/ocr/score.py ../eval/.cache/ocr_scan [--docling http://127.0.0.1:5001]

ARag の解析器（DoclingServeParser、rapidocr・iso:ja）で解析し、直す前の文書を写しておいて、
CER・数字と ID の再現率・cp932 に無い字の数・表（数・行と列・bbox の IoU）・
項目の bbox が直しの前後で同じか・秒/頁を出す。
"""

import argparse
import asyncio
import json
import re
import time
from collections import Counter
from pathlib import Path
from typing import Any

from docling_core.types.doc.document import DoclingDocument

import arag.ingest.parser as parser_mod
from arag.ingest.ja_glyphs import fix_ocr_glyphs
from arag.ingest.parser import DoclingServeParser

_SPACE = re.compile(r"\s+")
_TOKEN = re.compile(r"[A-Z]{1,3}-\d+(?:-\d+)?|\d+(?:\.\d+)?")


def edit_distance(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
        prev = cur
    return prev[-1]


def truth_text(page: dict[str, Any]) -> str:
    segs = [(ln["bbox"][1], ln["text"]) for ln in page["lines"]]
    segs += [(t["bbox"][1], "".join(c for r in t["rows"] for c in r)) for t in page["tables"]]
    return _SPACE.sub("", "".join(s for _, s in sorted(segs)))


def page_items(doc: DoclingDocument, page: int) -> list[tuple[float, str]]:
    out = []
    for item, _ in doc.iterate_items():
        prov = getattr(item, "prov", None)
        if not prov or prov[0].page_no != page:
            continue
        top = prov[0].bbox.to_top_left_origin(doc.pages[page].size.height).t
        if hasattr(item, "data") and hasattr(item.data, "grid"):
            text = "".join(c.text for row in item.data.grid for c in row)
        else:
            text = getattr(item, "text", "")
        out.append((top, text))
    return out


def ocr_text(doc: DoclingDocument, page: int) -> str:
    return _SPACE.sub("", "".join(t for _, t in sorted(page_items(doc, page))))


def bboxes(doc: DoclingDocument) -> list[tuple[int, tuple[float, ...]]]:
    out = []
    for item, _ in doc.iterate_items():
        for p in getattr(item, "prov", None) or []:
            out.append((p.page_no, p.bbox.as_tuple()))
    return out


def iou(a: list[float], b: list[float]) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union else 0.0


def non_cp932(s: str) -> int:
    n = 0
    for ch in s:
        try:
            ch.encode("cp932")
        except UnicodeEncodeError:
            n += 1
    return n


async def parse(path: Path, url: str) -> tuple[DoclingDocument, DoclingDocument, dict[str, Any], float]:
    raw: list[DoclingDocument] = []
    real = parser_mod.fix_ocr_glyphs

    def spy(doc: DoclingDocument, *a: Any) -> dict[str, Any]:
        raw.append(doc.model_copy(deep=True))
        return real(doc, *a)

    parser_mod.fix_ocr_glyphs = spy  # type: ignore[assignment]
    try:
        p = DoclingServeParser(url, ocr_preset="rapidocr", ocr_lang=["iso:ja"], timeout_sec=1800)
        t0 = time.monotonic()
        r = await p.parse(path, path.name, "pdf")
        elapsed = time.monotonic() - t0
    finally:
        parser_mod.fix_ocr_glyphs = real  # type: ignore[assignment]
    assert r.meta is not None
    return raw[0], r.doc, r.meta, elapsed


def score(truth: list[dict[str, Any]], before: DoclingDocument, after: DoclingDocument) -> dict[str, Any]:
    rows = []
    for pg in truth:
        n = pg["page"]
        gt = truth_text(pg)
        b, a = ocr_text(before, n), ocr_text(after, n)
        gt_tok = Counter(_TOKEN.findall(gt))
        a_tok = Counter(_TOKEN.findall(a))
        hit = sum(min(c, a_tok[t]) for t, c in gt_tok.items())
        tables = [t for t in after.tables if t.prov and t.prov[0].page_no == n]
        ph = after.pages[n].size.height
        shape_ok = 0
        ious = []
        for gt_t in pg["tables"]:
            want = (len(gt_t["rows"]), len(gt_t["rows"][0]))
            k = pg["px_per_pt"]
            gb = [v / k for v in gt_t["bbox"]]
            best = None
            for t in tables:
                bb = t.prov[0].bbox.to_top_left_origin(ph)
                v = iou(gb, [bb.l, bb.t, bb.r, bb.b])
                if best is None or v > best[0]:
                    best = (v, (t.data.num_rows, t.data.num_cols))
            if best:
                ious.append(best[0])
                shape_ok += best[1] == want
        rows.append(
            {
                "page": n,
                "level": pg["level"],
                "chars": len(gt),
                "err_before": edit_distance(gt, b),
                "err_after": edit_distance(gt, a),
                "tok": sum(gt_tok.values()),
                "tok_hit": hit,
                "non_cp932_before": non_cp932(b),
                "non_cp932_after": non_cp932(a),
                "tables_truth": len(pg["tables"]),
                "tables_found": len(tables),
                "tables_shape_ok": shape_ok,
                "table_iou": ious,
            }
        )
    return {"pages": rows}


def summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    def agg(rs: list[dict[str, Any]]) -> dict[str, Any]:
        chars = sum(r["chars"] for r in rs)
        ious = [v for r in rs for v in r["table_iou"]]
        return {
            "pages": len(rs),
            "chars": chars,
            "cer_before": round(100 * sum(r["err_before"] for r in rs) / chars, 2),
            "cer_after": round(100 * sum(r["err_after"] for r in rs) / chars, 2),
            "num_id_recall": round(
                100 * sum(r["tok_hit"] for r in rs) / max(sum(r["tok"] for r in rs), 1), 2
            ),
            "non_cp932_before": sum(r["non_cp932_before"] for r in rs),
            "non_cp932_after": sum(r["non_cp932_after"] for r in rs),
            "tables": f"{sum(r['tables_found'] for r in rs)}/{sum(r['tables_truth'] for r in rs)}",
            "table_shape_ok": f"{sum(r['tables_shape_ok'] for r in rs)}/{sum(r['tables_truth'] for r in rs)}",
            "table_iou_mean": round(sum(ious) / len(ious), 3) if ious else None,
        }

    out = {"all": agg(rows)}
    for lv in ("light", "medium", "heavy"):
        rs = [r for r in rows if r["level"] == lv]
        if rs:
            out[lv] = agg(rs)
    return out


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("dir", type=Path)
    ap.add_argument("--docling", default="http://127.0.0.1:5001")
    args = ap.parse_args()
    report: dict[str, Any] = {}
    for name in ("ja", "zh"):
        truth = json.loads((args.dir / f"truth_{name}.json").read_text())
        before, after, meta, elapsed = await parse(args.dir / f"scan_{name}.pdf", args.docling)
        t0 = time.monotonic()
        fix_ocr_glyphs(before.model_copy(deep=True), args.dir / f"scan_{name}.pdf", "pdf", ["iso:ja"])
        fix_sec = time.monotonic() - t0
        s = score(truth, before, after)
        report[name] = {
            "summary": summary(s["pages"]),
            "sec_per_page": round(elapsed / len(truth), 2),
            "fix_sec": round(fix_sec, 3),
            "bbox_same": bboxes(before) == bboxes(after),
            "table_shape_same": [(t.data.num_rows, t.data.num_cols) for t in before.tables]
            == [(t.data.num_rows, t.data.num_cols) for t in after.tables],
            "ocr_glyphs": meta["ocr_glyphs"],
            "pages": s["pages"],
        }
        print(
            name,
            json.dumps(
                {k: v for k, v in report[name].items() if k not in ("pages",)}, ensure_ascii=False, indent=1
            ),
        )
    (args.dir / "score.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    asyncio.run(main())
