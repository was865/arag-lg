"""評価の KB の札（specs/041 R19a）: 同じ eval set の文書を、解析を使い回さずに別の KB へ入れ直す。"""

import hashlib

from arag.eval.__main__ import kb_name
from arag.kb.uploads import reparse_hash


def test_kb_name_with_tag() -> None:
    assert kb_name("harukaze_mix") == "評価: harukaze_mix"
    assert kb_name("harukaze_mix", "mac") == "評価: harukaze_mix（mac）"


def test_reparse_hash_is_per_tag_and_stable() -> None:
    h = hashlib.sha256(b"x").hexdigest()
    a = reparse_hash(h, "mac")
    assert a == reparse_hash(h, "mac") and len(a) == 64
    assert a not in (h, reparse_hash(h, "other"))
