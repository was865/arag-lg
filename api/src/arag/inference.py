"""推論の部品を設定から組み立てる（specs/016-inference-modules）。

役割（embedding・rerank・図の説明・contextualization・解析）ごとに、自前のサービスか外部 API かを
起動時の設定だけで選ぶ。ingest・検索・readiness はすべてここを通す。
"""

import ipaddress
from collections.abc import Awaitable, Callable
from typing import Any
from urllib.parse import urlparse

import httpx

from arag.agent.query_image import QueryImageReader
from arag.health import Check, CheckResult, http_check
from arag.ingest.embedder import OpenAIEmbedder, TeiEmbedder
from arag.ingest.figures import LlmFigureDescriber
from arag.llm import chat_model
from arag.search.rerank import CohereReranker, TeiReranker
from arag.settings import Settings


def embed_endpoint(settings: Settings) -> str:
    return settings.embed_url or settings.tei_embed_url


def rerank_endpoint(settings: Settings) -> str:
    return settings.rerank_url or settings.tei_rerank_url


def build_embedder(settings: Settings, **overrides: Any) -> TeiEmbedder | None:
    """URL が無ければ None（検索は密ベクトルなしで縮退、ingest は起動しない）。"""
    url = embed_endpoint(settings)
    if not url:
        return None
    kw: dict[str, Any] = {
        "model": settings.embed_model,
        "document_prefix": settings.embed_document_prefix,
        "query_prefix": settings.embed_query_prefix,
        "batch_size": settings.embed_batch_size,
        "timeout_sec": settings.http_timeout_sec,
        **overrides,
    }
    if settings.embed_provider == "openai":
        return OpenAIEmbedder(
            url,
            api_key=settings.embed_api_key.get_secret_value(),
            dimensions=settings.embed_dimensions,
            **kw,
        )
    return TeiEmbedder(url, **kw)


def build_reranker(settings: Settings) -> TeiReranker | None:
    url = rerank_endpoint(settings)
    if not url:
        return None
    kw: dict[str, Any] = {"model": settings.rerank_model, "timeout_sec": settings.rerank_timeout_sec}
    if settings.rerank_provider == "cohere":
        return CohereReranker(url, api_key=settings.rerank_api_key.get_secret_value(), **kw)
    return TeiReranker(url, **kw)


def build_figure_describer(settings: Settings) -> LlmFigureDescriber | None:
    if not settings.vlm_model:
        return None
    return LlmFigureDescriber(
        chat_model(settings.vlm_model, base_url=settings.vlm_base_url, kwargs=settings.vlm_model_kwargs)
    )


def build_query_image_reader(settings: Settings) -> QueryImageReader | None:
    """質問に添えた画像を読む（図の説明と同じモデル。specs/017）。"""
    if not settings.vlm_model:
        return None
    return QueryImageReader(
        chat_model(settings.vlm_model, base_url=settings.vlm_base_url, kwargs=settings.vlm_model_kwargs)
    )


def _host(url: str) -> str:
    return urlparse(url).netloc or url


def describe_inference(settings: Settings) -> dict[str, dict[str, str]]:
    """起動ログ用の構成（鍵は含めない。R5）。"""

    def llm(model: str, base_url: str) -> dict[str, str]:
        if not model:
            return {"provider": "off"}
        if base_url:
            return {"provider": "self-hosted", "model": model, "where": _host(base_url)}
        return {"provider": model.split(":", 1)[0], "model": model}

    embed = embed_endpoint(settings)
    rerank = rerank_endpoint(settings)
    return {
        "parse": {"provider": "docling-serve", "where": _host(settings.docling_url)}
        if settings.docling_url
        else {"provider": "off"},
        "embed": {"provider": settings.embed_provider, "model": settings.embed_model, "where": _host(embed)}
        if embed
        else {"provider": "off"},
        "rerank": {
            "provider": settings.rerank_provider,
            "model": settings.rerank_model,
            "where": _host(rerank),
        }
        if rerank
        else {"provider": "off"},
        "context": llm(settings.context_model, settings.context_base_url),
        "vlm": llm(settings.vlm_model, settings.vlm_base_url),
    }


# 同じ機械・私的な網の名前（Docker の中から見た Mac、mDNS）
_PRIVATE_NAMES = ("localhost", "host.docker.internal", "gateway.docker.internal")
# Tailscale などの CGNAT（100.64.0.0/10）も私的な網とみなす
_CGNAT = ipaddress.ip_network("100.64.0.0/10")


def is_private(url: str) -> bool:
    """URL が自前の機械（同じ機械・私的な網・compose のサービス名）を指すか。外部 API なら偽。"""
    host = (urlparse(url).hostname or "").lower()
    if not host:
        return False
    if host in _PRIVATE_NAMES or host.endswith((".local", ".internal", ".localhost", ".test")):
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return "." not in host  # 点の無い名前は compose のサービス名
    return ip.is_private or ip.is_loopback or ip in _CGNAT


def _health_url(url: str) -> str:
    """OpenAI・Cohere 互換の口（…/v1）は、その根の /health で確かめる（llama-swap・vLLM）。"""
    root = url.rstrip("/")
    for suffix in ("/v1", "/v2"):
        root = root.removesuffix(suffix)
    return root + "/health"


def docling_check(
    url: str, transport: httpx.AsyncBaseTransport | None = None
) -> Callable[[], Awaitable[CheckResult]]:
    """解析の口の readiness（specs/047 R8）。

    local-inference の解析は代理（:5001）の後ろで、使われないと backend を止め、要求が来たら起こす。
    /health を叩くと代理が backend を起こしてしまうので、先に /__proxy/status を読む:
    止めている → ok（要求が来れば起きる）、起きている途中 → loading（失敗に数えない）、動いている → /health。
    代理の無い docling-serve（/__proxy/status が無い）は、これまでどおり /health だけを見る。
    """
    root = url.rstrip("/")

    async def run() -> CheckResult:
        async with httpx.AsyncClient(transport=transport) as client:
            res = await client.get(root + "/__proxy/status")
            if res.status_code == 200:
                backend = str(res.json().get("backend", ""))
                if backend == "stopped":
                    return "ok"
                if backend == "starting":
                    return "loading"
            health = await client.get(root + "/health")
            return "ok" if health.status_code == 200 else "fail"

    return run


def inference_checks(settings: Settings) -> list[Check]:
    """readiness: 自前のサービスだけ /health を確かめる。外部 API は external（課金・鍵の露出を避ける）。

    OpenAI・Cohere 互換の口でも、私的な番地（この Mac の入口など）なら自前として確かめる（specs/041）。
    """

    def role(name: str, url: str, compatible: bool) -> Check:
        if not url:
            return Check(name, None)
        if compatible and not is_private(url):
            return Check(name, None, external=True)
        return Check(name, http_check(_health_url(url) if compatible else url.rstrip("/") + "/health"))

    return [
        role("embed", embed_endpoint(settings), settings.embed_provider != "tei"),
        role("rerank", rerank_endpoint(settings), settings.rerank_provider != "tei"),
        # R40。代理の後ろの backend は readiness で起こさない（specs/047 R8）
        Check("docling", docling_check(settings.docling_url) if settings.docling_url else None),
    ]
