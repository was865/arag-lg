"""検索評価の CLI（specs/004-retrieval R19〜R22）。api/ から実行する。

uv run python -m arag.eval ingest --suite agentic_rag_demo
uv run python -m arag.eval index  --suite agentic_rag_demo --variant no_context ruri_embed
uv run python -m arag.eval run    --suite agentic_rag_demo --variant default dbsf [--gate] [--save-baseline]
uv run python -m arag.eval prepare --suite beir_scifact   # 公開データの取得（eval/.cache/）
uv run python -m arag.eval answer  --suite agentic_rag_demo_ext [--model qwen3-8b] [--judge deepseek]
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any

import httpx

if TYPE_CHECKING:
    from arag.eval.rubric import RubricJudge
from qdrant_client import AsyncQdrantClient
from sqlalchemy import select

from arag.agent.mcp_tools import HEALTH_TTL_SEC
from arag.auth.principal import Principal
from arag.cli import ingest_dir
from arag.db.engine import make_engine, make_sessionmaker
from arag.db.models import KnowledgeBase
from arag.devapi import DEV_API_URL, check_dev_api
from arag.eval.dataset import Case, GoldenSuite, load_holdout, load_suite, pick_holdout, split_cases
from arag.eval.report import compare_table, diff_baseline, gate_failures, to_markdown
from arag.eval.runner import run_suite
from arag.eval.variants import build_collection, collection_drift, kb_chunk_ids, load_variants, search_deps
from arag.search.schemas import SearchHit, SearchRequest
from arag.search.service import search
from arag.settings import Settings

EVAL_USER = "eval-admin"
PRINCIPAL = Principal(user_id=EVAL_USER, role="admin")

# 障害を戻した後に待つ秒数（runner の死活の記憶より少し長く）
SETTLE_SEC = HEALTH_TTL_SEC + 2


def repo_root() -> Path:
    return Path(__file__).resolve().parents[4]


def kb_name(suite: str, tag: str | None = None) -> str:
    """評価の KB の名前。札（specs/041 R19a）があれば、入れ直した別の KB。"""
    return f"評価: {suite}（{tag}）" if tag else f"評価: {suite}"


def suite_dir(root: Path, suite: str) -> Path:
    return root / "eval" / "suites" / suite


def golden_path(root: Path, suite: str) -> Path:
    """リポジトリ管理の golden、無ければ prepare が作った公開データの golden。"""
    p = suite_dir(root, suite) / "golden.yaml"
    return p if p.exists() else root / "eval" / ".cache" / suite / "golden.yaml"


def files_dir(root: Path, suite: GoldenSuite, gp: Path) -> Path:
    if not suite.files_dir:
        raise SystemExit("golden.yaml に files_dir がありません")
    p = Path(suite.files_dir)
    return p if p.is_absolute() else (root / p if (root / p).exists() else gp.parent / p)


def kb_suite_of(suite: str) -> str:
    return load_suite(golden_path(repo_root(), suite)).kb_suite or suite


async def find_kb(settings: Settings, suite: str, tag: str | None = None) -> str | None:
    engine = make_engine(settings.database_url)
    try:
        async with make_sessionmaker(engine)() as s:
            kb = await s.scalar(
                select(KnowledgeBase.id).where(
                    KnowledgeBase.name == kb_name(suite, tag),
                    KnowledgeBase.kind == "org",
                    KnowledgeBase.deleted_at.is_(None),
                )
            )
            return str(kb) if kb else None
    finally:
        await engine.dispose()


async def cmd_ingest(args: argparse.Namespace, settings: Settings) -> int:
    root = repo_root()
    gp = golden_path(root, args.suite)
    suite = load_suite(gp)
    if suite.kb_suite:
        print(f"{args.suite} は eval set {suite.kb_suite} の KB を使います（先にそちらを ingest）")
        return 0
    headers = {"X-Dev-User-Id": EVAL_USER, "X-Dev-Role": "admin"}
    async with httpx.AsyncClient(base_url=args.api, headers=headers, timeout=60) as c:
        await check_dev_api(c)
        tag = args.kb_tag
        kb = await find_kb(settings, args.suite, tag)
        if kb is None:
            res = await c.post("/v1/kbs", json={"name": kb_name(args.suite, tag)})
            res.raise_for_status()
            kb = str(res.json()["id"])
        ready: set[str] = set()
        cursor = None
        while True:
            params: dict[str, Any] = {"kb_id": kb, "limit": 200, "status": "ready"}
            if cursor:
                params["cursor"] = cursor
            page = (await c.get("/v1/documents", params=params)).json()
            ready |= {d["filename"] for d in page["items"]}
            cursor = page.get("next_cursor")
            if not cursor:
                break
    missing = set(suite.documents) - ready
    print(f"KB {kb_name(args.suite, tag)}（{kb}）: ready {len(ready)} 件、未 ingest {len(missing)} 件")
    if not missing:
        return 0
    return await ingest_dir(
        files_dir(root, suite, gp),
        api=args.api,
        kb=kb,
        user=EVAL_USER,
        role="admin",
        batch=args.batch,
        timeout_sec=args.timeout,
        only=missing,
        quiet=len(missing) > 20,
        reparse=tag,
    )


async def cmd_index(args: argparse.Namespace, settings: Settings) -> int:
    variants, models = load_variants(repo_root() / "eval" / "variants.yaml")
    kb = await find_kb(settings, kb_suite_of(args.suite))
    if kb is None:
        raise SystemExit(f"先に ingest してください（KB「{kb_name(args.suite)}」がありません）")
    engine = make_engine(settings.database_url)
    client = AsyncQdrantClient(url=settings.qdrant_url, timeout=120)
    try:
        async with make_sessionmaker(engine)() as s:
            for name in args.variant:
                v = variants[name]
                n = await build_collection(s, v, models, settings, client, kb)
                where = v.collection(settings.qdrant_collection)
                print(f"{name}: {'本番の索引を使う' if n == 0 else f'{n} 点を {where} に作成'}")
    finally:
        await client.close()
        await engine.dispose()
    return 0


async def cmd_run(args: argparse.Namespace, settings: Settings) -> int:
    root = repo_root()
    suite = load_suite(golden_path(root, args.suite))
    variants, models = load_variants(root / "eval" / "variants.yaml")
    kb = await find_kb(settings, suite.kb_suite or args.suite)
    if kb is None:
        raise SystemExit(f"先に ingest してください（KB「{kb_name(args.suite)}」がありません）")
    out_dir = Path(args.out) if args.out else root / "eval" / ".reports" / args.suite
    out_dir.mkdir(parents=True, exist_ok=True)
    engine = make_engine(settings.database_url)
    sm = make_sessionmaker(engine)
    client = AsyncQdrantClient(url=settings.qdrant_url, timeout=60)
    results: list[dict[str, Any]] = []
    failed = False
    try:
        # 別コレクションの variant は DB の子チャンクと一致するか確かめる
        # （reindex で子チャンク ID が変わると誤計測になる）
        async with sm() as s:
            ids = await kb_chunk_ids(s, kb)
        for name in args.variant:
            v = variants[name]
            if v.own_collection:
                missing, stale = await collection_drift(
                    client, v.collection(settings.qdrant_collection), kb, ids
                )
                if missing or stale:
                    raise SystemExit(
                        f"{name}: コレクションが古い（欠け {missing}・古い点 {stale}）。"
                        f"先に index --suite {suite.kb_suite or args.suite} --variant {name}"
                    )
        for name in args.variant:
            v = variants[name]
            deps = search_deps(v, models, settings, client)

            async def fn(case: Case, v: Any = v, deps: Any = deps) -> list[SearchHit]:
                req = SearchRequest(
                    query=case.rewritten or case.query,
                    kb_ids=[kb],  # type: ignore[list-item]
                    top_k=case.top_k,
                    candidate_k=max(args.candidate_k, case.top_k),
                    mode=v.mode,
                    include_section=True,
                )
                async with sm() as s:
                    return (await search(s, deps, PRINCIPAL, req)).hits

            result = await run_suite(suite, fn)
            result["variant"] = name
            results.append(result)
            (out_dir / f"{name}.json").write_text(
                json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            (out_dir / f"{name}.md").write_text(to_markdown(result), encoding="utf-8")
            base = suite_dir(root, args.suite) / "baselines" / f"{name}.json"
            if base.exists():
                d = diff_baseline(result, json.loads(base.read_text(encoding="utf-8")))
                print(
                    f"[{name}] 基準値との差: "
                    + ", ".join(f"{k} {v:+.3f}" for k, v in d.items() if "ms" not in k)
                )
            if args.save_baseline:
                base.parent.mkdir(parents=True, exist_ok=True)
                agg = {k: round(x, 4) for k, x in result["aggregate"].items()}
                base.write_text(
                    json.dumps(
                        {"suite": args.suite, "variant": name, "aggregate": agg}, ensure_ascii=False, indent=2
                    )
                    + "\n",
                    encoding="utf-8",
                )
            if args.gate:
                fails = gate_failures(result, suite.thresholds)
                for f in fails:
                    print(f"[{name}] ゲート不合格: {f}")
                failed |= bool(fails)
    finally:
        await client.close()
        await engine.dispose()
    table = compare_table(results)
    # 言語別（E2a）: eval set に en / ja の題が混ざるときはタグ別の表も出す
    for tag in ("ja", "en"):
        sub = compare_table(results, tag=tag)
        if sub and sub != table and len({t for r in results for t in r.get("by_tag", {})} & {"ja", "en"}) > 1:
            table += f"\n\n#### {tag} の題のみ（n={results[0]['by_tag'][tag]['n']:.0f}）\n\n" + sub
    (out_dir / "compare.md").write_text(table + "\n", encoding="utf-8")
    print(table)
    print(f"レポート: {out_dir}")
    return 1 if failed else 0


async def cmd_answer(args: argparse.Namespace, settings: Settings) -> int:
    """回答評価（specs/005-agent R33）。compose の api・runner が動いていること。"""
    from dotenv import load_dotenv

    from arag.agent.config import ModelCatalog
    from arag.eval.answer import (
        HttpRunApi,
        budget_gate,
        combine_repeats,
        make_judge,
        repeat_markdown,
        result_json,
        run_case,
    )
    from arag.eval.answer import to_markdown as answer_markdown
    from arag.eval.rubric import make_rubric_judge
    from arag.eval.users import load_users, user_headers

    root = repo_root()
    # judge の API キー（DEEPSEEK_API_KEY など）は .env にある
    load_dotenv(root / ".env", override=False)
    suite = load_suite(golden_path(root, args.suite))
    kb = await find_kb(settings, suite.kb_suite or args.suite, args.kb_tag)
    if kb is None:
        name = kb_name(suite.kb_suite or args.suite, args.kb_tag)
        print(
            f"KB「{name}」がありません。先に ingest してください",
            file=sys.stderr,
        )
        return 2
    hold = load_holdout(suite_dir(root, args.suite) / "holdout.yaml")
    cases = [c for c in split_cases(suite.cases, hold, args.split) if not args.only or c.id in args.only]
    cases = cases[: args.limit or None]
    base = None
    if args.budget_gate:
        base = json.loads(await asyncio.to_thread(Path(args.budget_gate).read_text, encoding="utf-8"))[
            "summary"
        ]
    judge = None
    rubric_judge = None
    if args.judge:
        spec = next(
            (m for m in ModelCatalog.from_raw(settings.chat_models).models if m.id == args.judge), None
        )
        if spec is None:
            print(f"judge {args.judge} は ARAG_CHAT_MODELS にありません", file=sys.stderr)
            return 2
        judge = make_judge(spec.build())
        # 場面の題の rubric も同じ judge で判定する（specs/039 R18）
        rubric_judge = make_rubric_judge(spec.build())
    headers = {"X-Dev-User-Id": EVAL_USER, "X-Dev-Role": "admin"}
    # 題ごとの利用者（as_user）と、模擬の社内システムの障害（specs/032 R27・R7）
    users = load_users(root / suite.users) if suite.users else {}
    if missing := sorted({c.as_user for c in cases if c.as_user and c.as_user not in users}):
        print(f"利用者 {', '.join(missing)} が {suite.users} にありません", file=sys.stderr)
        return 2
    runs: list[dict[str, Any]] = []
    async with (
        httpx.AsyncClient(base_url=args.api, headers=headers, timeout=60) as c,
        httpx.AsyncClient(base_url=args.mock_url, timeout=10) as mock,
    ):
        await check_dev_api(c)

        async def faults(spec: dict[str, str]) -> None:
            res = await mock.post("/_faults", json=spec)
            res.raise_for_status()
            if not spec:
                # runner は死活の結果を 30 秒持つので、障害を戻した後は次の題に持ち越さないよう待つ
                print(f"障害を戻した。死活の記憶が切れるまで {SETTLE_SEC:.0f} 秒待つ", file=sys.stderr)
                await asyncio.sleep(SETTLE_SEC)

        out_dir = Path(args.out) if args.out else root / "eval" / ".reports" / args.suite
        out_dir.mkdir(parents=True, exist_ok=True)
        name = (
            f"answer__{args.model or 'default'}"
            + ("" if args.mode == "guided" else f"__{args.mode}")
            + ("" if args.split == "all" else f"__{args.split}")
            + (f"__{args.review_tag}" if args.review_tag else "")
        )
        for k in range(1, args.repeat + 1):
            results = []
            for i, case in enumerate(cases, 1):
                api = HttpRunApi(c, user_headers(users[case.as_user]) if case.as_user else None)
                r = await run_case(
                    api,
                    case,
                    kb_id=kb,
                    model_id=args.model,
                    judge=judge,
                    faults=faults,
                    mode=args.mode,
                    rubric_judge=rubric_judge,
                    review_off=args.review_off,
                )
                results.append(r)
                faith = "—" if r.faithfulness is None else f"{r.faithfulness:.2f}"
                rub = "" if r.rubric_coverage is None else f" rubric {r.rubric_coverage:.2f}"
                print(
                    (f"({k}/{args.repeat}) " if args.repeat > 1 else "")
                    + f"[{i}/{len(cases)}] {case.id} {r.status} "
                    f"再現 {r.citation_recall:.2f} 精度 {r.citation_precision:.2f} "
                    f"網羅 {r.fact_coverage:.2f} 忠実 {faith}{rub} ツール {r.tool_calls} {r.duration_ms}ms",
                    flush=True,
                )
            result = result_json(args.suite, args.model, args.judge, results)
            result["split"] = args.split
            result["mode"] = args.mode
            if args.review_off:
                result["review_off"] = args.review_off
            runs.append(result)
            run_name = name if args.repeat == 1 else f"{name}__r{k}"
            (out_dir / f"{run_name}.json").write_text(
                json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            (out_dir / f"{run_name}.md").write_text(answer_markdown(result), encoding="utf-8")
    if args.repeat == 1:
        summary = runs[0]["summary"]
        print(answer_markdown(runs[0]).split("## 題ごと")[0])
        print(f"レポート: {out_dir / name}.md")
    else:
        combined = combine_repeats(runs) | {"split": args.split}
        summary = combined["summary"]
        (out_dir / f"{name}.json").write_text(
            json.dumps(combined, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        (out_dir / f"{name}.md").write_text(repeat_markdown(combined), encoding="utf-8")
        print(repeat_markdown(combined))
        print(f"レポート: {out_dir / name}.md（各回は {name}__r<k>.md）")
    if base is not None:
        fails = budget_gate(summary, base, args.max_token_increase, args.max_p95_increase)
        for f in fails:
            print(f"予算の門で不合格: {f}", file=sys.stderr)
        if fails:
            return 1
    return 0


def cmd_holdout(args: argparse.Namespace) -> int:
    """保留の題（specs/039 R22）を選んで <eval set>/holdout.yaml に書く。既にあれば書き換えない。"""
    root = repo_root()
    path = suite_dir(root, args.suite) / "holdout.yaml"
    if path.exists() and not args.force:
        print(f"{path} は既にあります（--force で選び直す）", file=sys.stderr)
        return 1
    suite = load_suite(golden_path(root, args.suite))
    ids = pick_holdout(suite.cases)
    head = (
        f"# 保留の題（specs/039 R22）。調整に使わない。{len(ids)} / {len(suite.cases)} 題。\n"
        "# arag.eval holdout が種類（tags）ごとに 1/3 を選んだ。\n"
        "# answer --split dev で調整し、--split holdout で確かめる。\n"
    )
    import yaml

    path.write_text(head + yaml.safe_dump({"cases": ids}, allow_unicode=True), encoding="utf-8")
    print(f"{path}: {len(ids)} 題")
    return 0


def cmd_rescore(args: argparse.Namespace) -> int:
    """既存の回答評価の報告の Citation Precision を、システムの出典を数える形で数え直す（specs/039 R21）。"""
    from arag.eval.answer import _mean, rescore_precision

    root = repo_root()
    suite = load_suite(golden_path(root, args.suite))
    by_id = {c.id: c for c in suite.cases}
    docs = set(suite.documents)
    for p in args.report:
        data = json.loads(Path(p).read_text(encoding="utf-8"))
        before = data["summary"]["citation_precision"]
        xs = [rescore_precision(by_id[c["id"]], c, documents=docs) for c in data["cases"] if c["id"] in by_id]
        print(f"{p}: Citation Precision {before:.3f} → {_mean(xs) or 0:.3f}（{len(xs)} 題）")
    return 0


def cmd_rubric_sample(args: argparse.Namespace) -> int:
    """回答評価の報告から人が確かめる題を選び、<報告>.review.yaml に書く。

    human に present / absent / wrong を埋めて rubric-agree に渡す。"""
    import yaml

    from arag.eval.rubric import review_sample

    root = repo_root()
    suite = load_suite(golden_path(root, args.suite))
    rubric = {c.id: [i.model_dump() for i in c.rubric] for c in suite.cases}
    report = json.loads(Path(args.report).read_text(encoding="utf-8"))
    cases = [c | {"rubric": rubric.get(c["id"], [])} for c in report["cases"]]
    sample = review_sample(cases, n=args.n, seed=args.seed)
    out = Path(args.report).with_suffix(".review.yaml")
    out.write_text(yaml.safe_dump(sample, allow_unicode=True, sort_keys=False), encoding="utf-8")
    print(f"{len(sample)} 題を書いた: {out}（human を埋めて rubric-agree に渡す）")
    return 0


def file_judge(table: dict[tuple[str, str], list[str]], by_query: dict[str, str], stem: str) -> "RubricJudge":
    """判定の表（--verdicts）を judge の形にする（報告の名前と題で引く）。"""

    async def judge(query: str, answer: str, items: list[Any]) -> list[str]:
        key = (stem, by_query[query])
        if key not in table:
            raise KeyError(f"判定がありません: {key}")
        return table[key]

    return judge


async def cmd_rubric_score(args: argparse.Namespace, settings: Settings) -> int:
    """保存した回答に rubric の判定を入れ直し、要約と markdown を作り直す。"""
    import re
    from dataclasses import fields

    import yaml
    from dotenv import load_dotenv

    from arag.agent.config import ModelCatalog
    from arag.eval.answer import CaseResult, combine_repeats, repeat_markdown, summarize
    from arag.eval.answer import to_markdown as answer_markdown
    from arag.eval.rubric import make_rubric_judge, rescore_rubric, verdicts_from_file

    root = repo_root()
    load_dotenv(root / ".env", override=False)
    by_id = {c.id: c for c in load_suite(golden_path(root, args.suite)).cases}
    table = None
    model_judge: RubricJudge | None = None
    if args.verdicts:
        raw = await asyncio.to_thread(Path(args.verdicts).read_text, encoding="utf-8")
        table = verdicts_from_file(yaml.safe_load(raw) or [])
    else:
        spec = next(
            (m for m in ModelCatalog.from_raw(settings.chat_models).models if m.id == args.judge), None
        )
        if spec is None:
            print(f"judge {args.judge} は ARAG_CHAT_MODELS にありません", file=sys.stderr)
            return 2
        model_judge = make_rubric_judge(spec.build())
    by_query = {c.query: c.id for c in by_id.values()}
    names = {f.name for f in fields(CaseResult)}
    groups: dict[Path, list[dict[str, Any]]] = {}
    for rp in map(Path, args.report):
        data = json.loads(rp.read_text(encoding="utf-8"))
        judge = file_judge(table, by_query, rp.stem) if table is not None else model_judge
        assert judge is not None
        data["cases"] = await rescore_rubric(data["cases"], by_id, judge)
        rs = [CaseResult(**{k: v for k, v in c.items() if k in names}) for c in data["cases"]]
        data["summary"] = summarize(rs)
        data["rubric_judge_id"] = args.judge
        rp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        rp.with_suffix(".md").write_text(answer_markdown(data), encoding="utf-8")
        cov = data["summary"].get("rubric_coverage")
        print(f"{rp.name}: rubric の網羅 {'—' if cov is None else f'{cov:.3f}'}")
        if m := re.fullmatch(r"(.+)__r\d+\.json", rp.name):
            groups.setdefault(rp.with_name(m.group(1) + ".json"), []).append(data)
    for out, runs in groups.items():
        combined = combine_repeats(runs) | {k: runs[0][k] for k in ("split", "mode") if k in runs[0]}
        out.write_text(json.dumps(combined, ensure_ascii=False, indent=2), encoding="utf-8")
        out.with_suffix(".md").write_text(repeat_markdown(combined), encoding="utf-8")
        print(f"平均の報告を作り直した: {out}")
    return 0


def cmd_rubric_agree(args: argparse.Namespace) -> int:
    import yaml

    from arag.eval.rubric import agreement

    labels = yaml.safe_load(Path(args.labels).read_text(encoding="utf-8")) or []
    a = agreement(labels)
    print("人が埋めた項目がありません" if a is None else f"一致率 {a:.3f}")
    return 0 if a is not None else 1


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="arag.eval")
    sub = p.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("ingest", help="eval set の文書を評価用 KB に ingest する")
    i.add_argument("--suite", required=True)
    i.add_argument("--api", default=DEV_API_URL)
    i.add_argument("--batch", type=int, default=20)
    i.add_argument("--timeout", type=float, default=7200)
    i.add_argument(
        "--kb-tag",
        help="入れ直した別の KB「評価: <eval set>（札）」を使う（札を付けて解析し直す。specs/041 R19a）",
    )
    x = sub.add_parser("index", help="variant 用の別コレクションを作る")
    x.add_argument("--suite", required=True)
    x.add_argument("--variant", nargs="+", required=True)
    r = sub.add_parser("run", help="eval set を実行して指標と比較表を出す")
    r.add_argument("--suite", required=True)
    r.add_argument("--variant", nargs="+", default=["default"])
    r.add_argument("--candidate-k", type=int, default=50)
    r.add_argument("--gate", action="store_true")
    r.add_argument("--save-baseline", action="store_true")
    r.add_argument("--out")
    pr = sub.add_parser("prepare", help="公開データセットを取得して golden を作る")
    pr.add_argument("--suite", required=True)
    a = sub.add_parser("answer", help="eval set を実際のエージェントで解かせて回答を評価する")
    a.add_argument("--suite", required=True)
    a.add_argument("--api", default=DEV_API_URL)
    a.add_argument("--model", help="ARAG_CHAT_MODELS の id（省略で既定）")
    a.add_argument(
        "--kb-tag",
        help="入れ直した別の KB「評価: <eval set>（札）」を使う（札を付けて解析し直す。specs/041 R19a）",
    )
    a.add_argument("--judge", help="Faithfulness の judge（ARAG_CHAT_MODELS の id）。省略で出さない")
    a.add_argument("--only", nargs="+", help="題 id で絞る")
    a.add_argument(
        "--mock-url", default="http://127.0.0.1:8201", help="模擬の社内システム（障害の注入の口。specs/032）"
    )
    a.add_argument("--limit", type=int, default=0)
    a.add_argument("--out")
    a.add_argument(
        "--split", choices=["all", "dev", "holdout"], default="all", help="保留の題で分ける（039 R22）"
    )
    a.add_argument("--repeat", type=int, default=1, help="同じ構成を N 回流して平均と幅を出す（039 R19）")
    a.add_argument(
        "--budget-gate", help="基準の報告（answer の json）。増分が上限を超えたら失敗で終える（039 R20）"
    )
    a.add_argument(
        "--mode", choices=["guided", "deep"], default="guided", help="導く流れか、深く調べるか（039 R23）"
    )
    a.add_argument(
        "--review-off",
        nargs="+",
        help="止める確認（差し戻し）の種類（all で全部。specs/048）。例 --review-off table gap structure",
    )
    a.add_argument("--review-tag", help="報告の名前に足す札（確認を止めた構成の見分け。specs/048）")
    a.add_argument("--max-token-increase", type=float, default=0.10)
    a.add_argument("--max-p95-increase", type=float, default=0.15)
    h = sub.add_parser("holdout", help="保留の題を選んで holdout.yaml に書く")
    h.add_argument("--suite", required=True)
    h.add_argument("--force", action="store_true")
    rv = sub.add_parser("rubric-sample", help="rubric の判定を人が確かめる題を選び、yaml に書く（039 R18）")
    rv.add_argument("--suite", required=True)
    rv.add_argument("report")
    rv.add_argument("--n", type=int, default=5)
    rv.add_argument("--seed", type=int, default=0)
    rsc = sub.add_parser(
        "rubric-score", help="保存した回答評価に rubric の判定を入れ直す（judge を後から替える。039）"
    )
    rsc.add_argument("--suite", required=True)
    rsc.add_argument(
        "--judge", required=True, help="judge（ARAG_CHAT_MODELS の id。--verdicts のときは記録に残す名前）"
    )
    rsc.add_argument(
        "--verdicts",
        help="判定を書いた yaml（[{report, id, verdicts, reasons}]）。judge モデルを呼ばずにこれを使う",
    )
    rsc.add_argument("report", nargs="+", help="answer の json（__r<k> なら平均の報告も作り直す）")
    ra = sub.add_parser("rubric-agree", help="人が埋めた yaml と judge の判定の一致率を出す（039 R18）")
    ra.add_argument("labels")
    rs = sub.add_parser("rescore", help="Citation Precision を数え直す（システムの出典も当たり）")
    rs.add_argument("--suite", required=True)
    rs.add_argument("report", nargs="+")
    args = p.parse_args(argv)
    settings = Settings()
    if args.cmd == "ingest":
        return asyncio.run(cmd_ingest(args, settings))
    if args.cmd == "index":
        return asyncio.run(cmd_index(args, settings))
    if args.cmd == "answer":
        return asyncio.run(cmd_answer(args, settings))
    if args.cmd == "holdout":
        return cmd_holdout(args)
    if args.cmd == "rescore":
        return cmd_rescore(args)
    if args.cmd == "rubric-sample":
        return cmd_rubric_sample(args)
    if args.cmd == "rubric-score":
        return asyncio.run(cmd_rubric_score(args, settings))
    if args.cmd == "rubric-agree":
        return cmd_rubric_agree(args)
    if args.cmd == "prepare":
        from arag.eval.public import prepare

        return prepare(repo_root(), args.suite)
    return asyncio.run(cmd_run(args, settings))


if __name__ == "__main__":
    sys.exit(main())
