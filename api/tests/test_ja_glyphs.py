"""OCR の字形の直し（specs/050）。"""

from pathlib import Path

from docling_core.types.doc import BoundingBox, DocItemLabel, DoclingDocument, ProvenanceItem, Size
from pypdf import PdfWriter

from arag.ingest.ja_glyphs import (
    JA_GLYPHS,
    fix_ocr_glyphs,
    fix_text,
    is_japanese,
    wants_japanese,
)
from arag.ingest.report import build_report

from .docling_fixtures import table


def test_table_only_maps_chars_outside_cp932_to_one_cp932_char() -> None:
    assert len(JA_GLYPHS) > 1000
    for src, dst in JA_GLYPHS.items():
        assert len(src) == 1 and len(dst) == 1
        try:
            src.encode("cp932")
            raise AssertionError(f"{src} は cp932 で書ける（直してはいけない）")
        except UnicodeEncodeError:
            pass
        dst.encode("cp932")


def test_table_has_the_seen_cases_and_skips_ambiguous_ones() -> None:
    for src, dst in {
        "值": "値",
        "压": "圧",
        "轴": "軸",
        "每": "毎",
        "查": "査",
        "证": "証",
        "爱": "愛",
        "换": "換",
    }.items():
        assert JA_GLYPHS[src] == dst
    for ambiguous in "发复获历钟":  # 発/髪・復/複・獲/穫・歴/暦・鐘/鍾
        assert ambiguous not in JA_GLYPHS
    for japanese in "値圧軸毎査証愛換発髪":  # 日本語の字は変えない
        assert japanese not in JA_GLYPHS


def test_fix_text_counts_changes() -> None:
    text, changes = fix_text("測定值 吐出压力 测定值")
    assert text == "測定値 吐出圧力 測定値"
    assert changes == {("值", "値"): 2, ("压", "圧"): 1, ("测", "測"): 1}
    assert fix_text("発送の髪") == ("発送の髪", {})


def test_is_japanese_needs_kana() -> None:
    assert is_japanese("点検項目 測定值 判定 シール部の漏れ なし 良。軸受の交換を推奨する。")
    assert not is_japanese("测定值为0.39兆帕，压力正常，建议更换轴承。设备运行良好。")
    assert not is_japanese("")


def test_wants_japanese() -> None:
    assert wants_japanese(["iso:ja"])
    assert wants_japanese(["ja"])
    assert wants_japanese(["iso:ja-Jpan"])
    assert not wants_japanese([])
    assert not wants_japanese(["iso:zh-Hans"])


# ---------------------------------------------------------------- 文書に掛ける


def _pdf(tmp_path: Path, texts: list[str | None]) -> Path:
    """頁ごとに文字の層を持たせた PDF（None は走査の頁 = 文字の層なし）。"""
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    w = PdfWriter()
    for text in texts:
        page = w.add_blank_page(width=600, height=800)
        if text is None:
            continue
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type0"),
                NameObject("/BaseFont"): NameObject("/HeiseiKakuGo-W5"),
                NameObject("/Encoding"): NameObject("/UniJIS-UCS2-H"),
            }
        )
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): w._add_object(font)})}
        )
        hexed = text.encode("utf-16-be").hex()
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 50 700 Td <{hexed}> Tj ET".encode())
        page[NameObject("/Contents")] = w._add_object(stream)
    p = tmp_path / "doc.pdf"
    with p.open("wb") as f:
        w.write(f)
    return p


def _prov(page: int) -> ProvenanceItem:
    return ProvenanceItem(page_no=page, bbox=BoundingBox(l=10, t=700, r=300, b=680), charspan=(0, 1))


def _doc(pages: int) -> DoclingDocument:
    doc = DoclingDocument(name="点検票")
    for p in range(1, pages + 1):
        doc.add_page(page_no=p, size=Size(width=600, height=800))
    return doc


def test_scanned_page_text_and_table_are_fixed_keeping_bbox_and_orig(tmp_path: Path) -> None:
    doc = _doc(1)
    item = doc.add_text(
        DocItemLabel.TEXT, "備考: 軸受温度が高めのため、交換を推奨する。吐出压力は良。", prov=_prov(1)
    )
    data, tprov = table([["点検項目", "測定值", "判定"], ["吐出压力", "0.39 MPa", "良"]], 1)
    doc.add_table(data=data, prov=tprov)
    before_bbox = (item.prov[0].bbox.model_dump(), doc.tables[0].prov[0].bbox.model_dump())

    fixes = fix_ocr_glyphs(doc, _pdf(tmp_path, [None]), "pdf", ["iso:ja"])

    assert item.text == "備考: 軸受温度が高めのため、交換を推奨する。吐出圧力は良。"
    assert item.orig.endswith("吐出压力は良。")  # OCR の生の文は orig に残す
    cells = [c.text for c in doc.tables[0].data.table_cells]
    assert cells == ["点検項目", "測定値", "判定", "吐出圧力", "0.39 MPa", "良"]
    assert doc.tables[0].data.num_rows == 2 and doc.tables[0].data.num_cols == 3
    assert (item.prov[0].bbox.model_dump(), doc.tables[0].prov[0].bbox.model_dump()) == before_bbox
    assert fixes["applied"] is True
    assert {(f["page"], f["from"], f["to"], f["count"]) for f in fixes["changes"]} == {
        (1, "压", "圧", 2),
        (1, "值", "値", 1),
    }
    assert fixes["source"].startswith("OpenCC@")


def test_text_layer_is_left_as_is(tmp_path: Path) -> None:
    # 文字の層のある頁で、その文が層にある（OCR ではない）なら変えない
    doc = _doc(1)
    item = doc.add_text(DocItemLabel.TEXT, "引用: 测定值の表記について説明する。", prov=_prov(1))
    fixes = fix_ocr_glyphs(doc, _pdf(tmp_path, ["引用: 测定值の表記について説明する。"]), "pdf", ["iso:ja"])
    assert item.text == "引用: 测定值の表記について説明する。"
    assert fixes["changes"] == []


def test_chinese_document_is_left_as_is(tmp_path: Path) -> None:
    doc = _doc(1)
    item = doc.add_text(DocItemLabel.TEXT, "测定值为0.39兆帕，压力正常，建议更换轴承。", prov=_prov(1))
    fixes = fix_ocr_glyphs(doc, _pdf(tmp_path, [None]), "pdf", ["iso:ja"])
    assert item.text == "测定值为0.39兆帕，压力正常，建议更换轴承。"
    assert fixes["applied"] is False and fixes["reason"] == "not_japanese"


def test_non_japanese_ocr_and_office_files_are_left_as_is(tmp_path: Path) -> None:
    doc = _doc(1)
    item = doc.add_text(DocItemLabel.TEXT, "測定值のとおり、交換を推奨する。", prov=_prov(1))
    assert fix_ocr_glyphs(doc, _pdf(tmp_path, [None]), "pdf", ["iso:zh-Hans"])["reason"] == "ocr_not_japanese"
    assert fix_ocr_glyphs(doc, tmp_path / "a.docx", "docx", ["iso:ja"])["reason"] == "no_ocr"
    assert item.text == "測定值のとおり、交換を推奨する。"


def test_image_file_is_all_ocr(tmp_path: Path) -> None:
    doc = _doc(1)
    item = doc.add_text(DocItemLabel.TEXT, "測定值のとおり、交換を推奨する。", prov=_prov(1))
    img = tmp_path / "a.png"
    img.write_bytes(b"")
    fixes = fix_ocr_glyphs(doc, img, "png", ["iso:ja"])
    assert item.text == "測定値のとおり、交換を推奨する。"
    assert fixes["applied"] is True


def test_report_lists_fixes_per_page() -> None:
    doc = _doc(2)
    meta = {
        "ocr_glyphs": {
            "applied": True,
            "source": "OpenCC@x",
            "changes": [
                {"page": 1, "from": "值", "to": "値", "count": 2, "sample": "測定值"},
                {"page": 1, "from": "压", "to": "圧", "count": 1, "sample": "吐出压力"},
            ],
        }
    }
    report = build_report(doc, [], parser="docling-serve@x", docling=meta)
    fixed = [w for w in report.warnings if w.code == "ocr_glyph_fixed"]
    assert len(fixed) == 1
    assert fixed[0].severity == "info" and fixed[0].page == 1
    assert "值→値 ×2" in fixed[0].message and "压→圧 ×1" in fixed[0].message
