from pathlib import Path

import pytest

from arag.eval.variants import load_variants

REPO_VARIANTS = Path(__file__).resolve().parents[3] / "eval" / "variants.yaml"


def test_repo_variants_load_and_inherit() -> None:
    v, models = load_variants(REPO_VARIANTS)
    assert v["dbsf"].fusion == "dbsf" and v["dbsf"].rerank is True  # default を継承
    assert v["rrf_dense2"].weights == (2.0, 1.0)
    # 本番の索引で足りるもの / 別コレクションが要るもの
    assert not v["default"].own_collection and v["default"].collection("chunks") == "chunks"
    assert v["no_context"].collection("chunks") == "eval__no_context"
    assert models["ruri-v3-310m"].query_prefix == "検索クエリ: "


def test_unknown_field_and_model_are_rejected(tmp_path: Path) -> None:
    p = tmp_path / "v.yaml"
    p.write_text("models: {m: {url_env: X, model: m}}\nvariants:\n  a: {mode: hybrid, bogus: 1}\n")
    with pytest.raises(ValueError, match="bogus"):
        load_variants(p)
    p.write_text("models: {m: {url_env: X, model: m}}\nvariants:\n  a: {embed: nope}\n")
    with pytest.raises(ValueError, match="nope"):
        load_variants(p)


def test_reranker_provider_selects_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Mac の llama-server など Cohere 互換の rerank を variant で選べる（specs/041）。"""
    from qdrant_client import AsyncQdrantClient

    from arag.eval.variants import search_deps
    from arag.search.rerank import CohereReranker, TeiReranker
    from arag.settings import Settings

    p = tmp_path / "v.yaml"
    p.write_text(
        "models:\n"
        "  e: {url_env: E_URL, model: e}\n"
        "  tei: {url_env: R_URL, model: r}\n"
        "  co: {url_env: R_URL, model: r2, provider: cohere}\n"
        "variants:\n"
        "  a: {embed: e, reranker: tei}\n"
        "  b: {embed: e, reranker: co}\n"
    )
    monkeypatch.setenv("E_URL", "http://e")
    monkeypatch.setenv("R_URL", "http://r/v1")
    v, models = load_variants(p)
    assert models["tei"].provider == "tei" and models["co"].provider == "cohere"
    client = AsyncQdrantClient(location=":memory:")
    a = search_deps(v["a"], models, Settings(), client).reranker
    b = search_deps(v["b"], models, Settings(), client).reranker
    assert type(a) is TeiReranker
    assert isinstance(b, CohereReranker) and b.model == "r2"


def test_unknown_provider_is_rejected(tmp_path: Path) -> None:
    p = tmp_path / "v.yaml"
    p.write_text("models: {m: {url_env: X, model: m, provider: nope}}\nvariants:\n  a: {}\n")
    with pytest.raises(ValueError, match="provider"):
        load_variants(p)


def test_openai_provider_builds_openai_embedder(monkeypatch: pytest.MonkeyPatch) -> None:
    """今の推論（local-inference）の embedding は OpenAI 互換の口（specs/041・047）。"""
    from arag.eval.variants import ModelSpec
    from arag.ingest.embedder import OpenAIEmbedder, TeiEmbedder

    monkeypatch.setenv("X_EMBED_URL", "http://inference:8090/v1")
    spec = ModelSpec(url_env="X_EMBED_URL", model="m", provider="openai")
    assert isinstance(spec.embedder(), OpenAIEmbedder)
    tei = ModelSpec(url_env="X_EMBED_URL", model="m").embedder()
    assert type(tei) is TeiEmbedder
    with pytest.raises(ValueError):
        ModelSpec(url_env="X_EMBED_URL", model="m", provider="other")
