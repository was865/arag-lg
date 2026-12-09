"""崩れたツールの引数を直す（Qwen4 + llama.cpp の空の引数。specs/046 の試走）。"""

from arag.agent.domain.tool_args import repair


def test_spilled_parameters_are_split_back() -> None:
    got, fixed = repair(
        {
            "part": "</parameter>\n<parameter=supplier>",
            "since": "</parameter>\n<parameter=until>\n2026-12-09",
            "status": "発注済み",
        }
    )
    assert fixed
    assert got == {"part": "", "since": "", "status": "発注済み", "supplier": "", "until": "2026-12-09"}


def test_clean_args_are_unchanged() -> None:
    args = {"part": "P-1043", "status": ""}
    assert repair(args) == (args, False)
