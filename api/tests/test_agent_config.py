"""エージェント挙動設定とモデル目録（specs/005-agent R24・R28・R29）。"""

import pytest

from arag.agent.config import AgentCfg, ModelCatalog, ModelNotFound, ModelSpec


def test_agent_cfg_defaults_and_clamp() -> None:
    d = AgentCfg()
    assert (d.max_steps, d.top_k, d.candidate_k, d.verify, d.require_citations) == (12, 6, 30, False, True)
    c = AgentCfg.clamped(
        {"max_steps": 99, "parallel_tools": 0, "top_k": 30, "candidate_k": 5, "grade_threshold": 2, "x": 1}
    )
    assert (c.max_steps, c.parallel_tools, c.top_k, c.grade_threshold) == (20, 1, 20, 1.0)
    assert c.candidate_k == 20  # top_k 以上に引き上げる
    assert AgentCfg.clamped(None) == AgentCfg()
    assert AgentCfg.clamped({"max_steps": "abc", "verify": "yes"}) == AgentCfg()


def test_agent_cfg_review_off() -> None:
    # 知らない種類は捨て、確認の並びの順にそろえる。all は全部（specs/048）
    off = AgentCfg.clamped({"review_off": ["language", "nope", "table", 3]}).review_off
    assert off == ("table", "language")
    assert "table" in AgentCfg.clamped({"review_off": ["all"]}).review_off
    assert AgentCfg.clamped({"review_off": "gap"}).review_off == ()


CATALOG = [
    {"id": "local", "label": "社内", "model": "openai:qwen3-8b", "base_url": "http://gpu:8090/v1"},
    {"id": "ds", "label": "DeepSeek", "model": "deepseek:deepseek-v4-pro", "tags": ["高精度"]},
    {"id": "claude", "label": "Claude", "model": "anthropic:claude-haiku-5-5"},
]


def test_catalog_availability_default_and_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "k")
    cat = ModelCatalog.from_raw(CATALOG)
    assert [(m.id, m.available) for m in cat.models] == [("local", True), ("ds", False), ("claude", True)]
    assert cat.default().id == "local"
    assert cat.resolve(None).id == "local"
    assert cat.resolve("claude").id == "claude"
    # 接続先を指定したモデルから、提供元の公開 API（外部）へは自動で切り替えない（specs/056 R5）
    assert cat.fallback("local") is None
    assert cat.fallback("claude") is not None and cat.fallback("claude").id == "local"  # type: ignore[union-attr]
    with pytest.raises(ModelNotFound):
        cat.resolve("nope")
    with pytest.raises(ModelNotFound):
        cat.resolve("ds")  # 鍵が無いものは選べない


def _spec(mid: str, base_url: str = "", tags: tuple[str, ...] = ()) -> ModelSpec:
    return ModelSpec(id=mid, label=mid, model=f"openai:{mid}", base_url=base_url, tags=tags, available=True)


def test_destination_is_decided_by_tag_then_endpoint() -> None:
    # specs/056 R1
    assert _spec("a", "http://inference:8090/v1", ("local",)).destination == "internal"
    assert _spec("b", tags=("cloud",)).destination == "external"
    assert _spec("c", tags=("高精度",)).destination == "external"  # 接続先の指定が無い = 提供元の公開 API
    assert _spec("d", "https://gateway.example/v1", ("cloud",)).destination == "external"
    assert _spec("e", "http://gpu:8000/v1").destination is None  # 断定しない


def test_fallback_never_moves_from_internal_to_external() -> None:
    # specs/056 R5・R6
    url = "http://inference:8090/v1"
    qwen, gemma, unknown = _spec("qwen", url, ("local",)), _spec("gemma", url, ("local",)), _spec("x", url)
    ds = _spec("ds", tags=("cloud",))

    def to(source: str, *models: ModelSpec) -> str | None:
        got = ModelCatalog(models).fallback(source)
        return got.id if got else None

    assert to("qwen", qwen, ds) is None
    assert to("qwen", qwen, ds, gemma) == "gemma"
    assert to("x", unknown, ds) is None
    assert to("qwen", qwen, unknown) is None  # 処理場所の分からないモデルへも、社内からは切り替えない
    assert to("ds", qwen, ds) == "qwen"
    assert to("ds", ds, _spec("claude")) == "claude"


def test_empty_catalog_has_no_default() -> None:
    cat = ModelCatalog.from_raw([])
    with pytest.raises(ModelNotFound):
        cat.resolve(None)
