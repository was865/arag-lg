"""scripts/infer.py の .env の書き換え（specs/047）。"""

from infer import read_var, set_var


def test_read_var_strips_quotes_and_missing_is_empty() -> None:
    text = "A=1\nARAG_INFERENCE_WIN_IP='100.1.2.3'\n"
    assert read_var(text, "ARAG_INFERENCE_WIN_IP") == "100.1.2.3"
    assert read_var(text, "ARAG_INFERENCE_IP") == ""


def test_set_var_replaces_in_place() -> None:
    text = "A=1\nARAG_INFERENCE_IP=100.1.2.3\nB=2\n"
    assert set_var(text, "ARAG_INFERENCE_IP", "100.9.9.9") == "A=1\nARAG_INFERENCE_IP=100.9.9.9\nB=2\n"


def test_set_var_appends_when_missing() -> None:
    assert set_var("A=1\n", "ARAG_INFERENCE_IP", "100.9.9.9") == "A=1\nARAG_INFERENCE_IP=100.9.9.9\n"


def test_set_var_empty_removes_line_back_to_host_gateway() -> None:
    text = "A=1\nARAG_INFERENCE_IP=100.1.2.3\nB=2\n"
    assert set_var(text, "ARAG_INFERENCE_IP", "") == "A=1\nB=2\n"


def test_set_var_does_not_touch_similar_keys() -> None:
    text = "ARAG_INFERENCE_WIN_IP=100.1.2.3\n"
    assert set_var(text, "ARAG_INFERENCE_IP", "") == text
