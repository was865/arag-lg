"""OCR の字形の対応表（`arag/ingest/ja_glyphs_table.py`）を OpenCC の辞書から作る（specs/050）。

使い方（OpenCC の辞書 2 つを先に取っておく。版は REVISION）:

    R=3c518094b40d5fe2a2761b5845b911b7943d4252
    for f in STCharacters.txt JPShinjitaiCharacters.txt; do
      curl -sSfL -o /tmp/opencc/$f \
        https://raw.githubusercontent.com/BYVoid/OpenCC/$R/data/dictionary/$f
    done
    uv run python scripts/gen_ja_glyphs.py /tmp/opencc > src/arag/ingest/ja_glyphs_table.py

作り方:
- STCharacters.txt（簡体字 → 繁体字の候補）と
  JPShinjitaiCharacters.txt（日本の新字体 → 旧字体・異体字）を使う。
- 字 c の日本語の字形の候補 = c の繁体字の候補（無ければ c 自身）それぞれを新字体に寄せたもの
  （新字体の表に旧字体・異体字として載っていればその新字体、載っていなければその字のまま）。
- c が cp932 で書けず、候補のうち cp932 で書けるものがちょうど 1 つのときだけ、c → その字 を表に入れる。
  候補が 2 つ以上（发 → 発・髪、获 → 獲・穫 など）や 0 のときは入れない（直さない）。
"""

import sys
from collections import defaultdict
from pathlib import Path

REVISION = "3c518094b40d5fe2a2761b5845b911b7943d4252"


def _read(path: Path) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "\t" not in line:
            continue
        key, values = line.split("\t", 1)
        out[key] = values.split()
    return out


def _cp932(ch: str) -> bool:
    try:
        ch.encode("cp932")
    except UnicodeEncodeError:
        return False
    return True


def build(st: dict[str, list[str]], jp: dict[str, list[str]]) -> dict[str, str]:
    # 旧字体・異体字 → 新字体（JPShinjitaiCharacters は 新字体 → 旧字体… の向き）
    to_shin: dict[str, set[str]] = defaultdict(set)
    for shin, olds in jp.items():
        for old in olds:
            if old != shin:
                to_shin[old].add(shin)

    def japanese_forms(ch: str) -> set[str]:
        return to_shin.get(ch) or {ch}

    table: dict[str, str] = {}
    for ch in sorted(set(st) | set(to_shin)):
        if len(ch) != 1 or _cp932(ch):
            continue
        cands: set[str] = set()
        for trad in st.get(ch, [ch]):
            if len(trad) == 1:
                cands |= japanese_forms(trad)
        cands |= {c for c in japanese_forms(ch) if c != ch}
        ok = sorted(c for c in cands if len(c) == 1 and _cp932(c))
        if len(ok) == 1:
            table[ch] = ok[0]
    return table


def main() -> None:
    src = Path(sys.argv[1])
    table = build(_read(src / "STCharacters.txt"), _read(src / "JPShinjitaiCharacters.txt"))
    pairs = "".join(k + v for k, v in sorted(table.items()))
    lines = [pairs[i : i + 80] for i in range(0, len(pairs), 80)]
    print('"""OCR の字形の対応表（生成物。手で直さない。作り方は api/scripts/gen_ja_glyphs.py・specs/050）。')
    print()
    print(f"元: OpenCC（Apache-2.0）{REVISION}")
    print("の STCharacters.txt・JPShinjitaiCharacters.txt。")
    print(f'{len(table)} 字。2 文字ずつ「直す前・直した後」の順に並べる。"""')
    print()
    print(f'SOURCE = "OpenCC@{REVISION[:12]}"')
    print("PAIRS = (")
    for chunk in lines:
        print(f'    "{chunk}"')
    print(")")


if __name__ == "__main__":
    main()
