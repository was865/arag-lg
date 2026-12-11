"""推論（local-inference）の置き場所を Mac と GPU 機（Windows）で切り替える（specs/047）。

容器は推論を名前 `inference` で指し、その番地は compose の `extra_hosts`（`ARAG_INFERENCE_IP`）が決める。
ここでは `.env` の `ARAG_INFERENCE_IP` を書き換え、推論を使う容器
（api・worker・runner・動いていれば api-eval）を作り直す。

  python3 scripts/infer.py status     今の向き先と、両方の口の応答
  python3 scripts/infer.py check      今の向き先の口が揃っているかだけを確かめる（make up・up-prod が起動の前に呼ぶ。R9）
  python3 scripts/infer.py mac        この Mac（host-gateway）へ
  python3 scripts/infer.py win        GPU 機（.env の ARAG_INFERENCE_WIN_IP）へ

切り替える前に向き先の :8090（4 つのモデル名）と :5001 が応えることを確かめ、応えなければ何も変えない。
回答・入庫の途中で切り替えると、その処理は切れる（容器を作り直すため）。
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ENV = Path(__file__).resolve().parent.parent / ".env"
KEY = "ARAG_INFERENCE_IP"
WIN_KEY = "ARAG_INFERENCE_WIN_IP"
# どちらの機械も同じ名前で出す（local-inference の README の「口」）
MODELS = ("qwen4-35b-a3b", "bge-m3", "bge-m3-hybrid", "ruri-v3-reranker-310m")
SERVICES = ("api", "worker", "runner")


def read_var(text: str, key: str) -> str:
    """`.env` の本文から key の値を読む（無ければ空）。"""
    for line in text.splitlines():
        m = re.match(rf"^\s*{re.escape(key)}=(.*)$", line)
        if m:
            return m.group(1).strip().strip("'\"")
    return ""


def set_var(text: str, key: str, value: str) -> str:
    """key の行を value に替える。無ければ末尾に足す。

    value が空なら行を消す（既定の host-gateway に戻る）。
    """
    lines = text.splitlines()
    pat = re.compile(rf"^\s*{re.escape(key)}=")
    out = [line for line in lines if not pat.match(line)]
    if value:
        idx = next((i for i, line in enumerate(lines) if pat.match(line)), None)
        new = f"{key}={value}"
        if idx is None:
            out.append(new)
        else:
            out.insert(idx, new)
    return "\n".join(out) + "\n"


def probe(host: str) -> list[str]:
    """host の :8090 と :5001 を確かめ、足りないものを返す（空なら揃っている）。"""
    missing: list[str] = []
    try:
        with urllib.request.urlopen(f"http://{host}:8090/v1/models", timeout=5) as r:
            ids = {m["id"] for m in json.load(r)["data"]}
        missing += [f"model {m}" for m in MODELS if m not in ids]
    except Exception as exc:  # noqa: BLE001
        missing.append(f":8090 ({type(exc).__name__})")
    try:
        # 解析の代理は backend が止まっていても応える
        urllib.request.urlopen(f"http://{host}:5001/__proxy/status", timeout=5).close()
    except Exception as exc:  # noqa: BLE001
        missing.append(f":5001 ({type(exc).__name__})")
    return missing


def running_services() -> dict[tuple[str, ...], list[str]]:
    """動いている推論を使う容器を、それぞれが起動されたときの compose のファイルの組ごとに分ける。

    開発構成（compose.yaml + compose.override.yaml）と、本番の構成・api-eval（compose.yaml だけ）を
    混ぜて作り直さない。
    """
    groups: dict[tuple[str, ...], list[str]] = {}
    for svc in (*SERVICES, "api-eval"):
        ids = subprocess.run(
            ["docker", "compose", "--profile", "eval", "ps", "-q", "--status", "running", svc],
            capture_output=True, text=True, check=False,
        ).stdout.split()
        if not ids:
            continue
        files = subprocess.run(
            ["docker", "inspect", ids[0], "--format",
             '{{index .Config.Labels "com.docker.compose.project.config_files"}}'],
            capture_output=True, text=True, check=False,
        ).stdout.strip()
        groups.setdefault(tuple(f for f in files.split(",") if f), []).append(svc)
    return groups


def main(argv: list[str]) -> int:
    target = argv[1] if len(argv) > 1 else "status"
    text = ENV.read_text(encoding="utf-8") if ENV.exists() else ""
    current = read_var(text, KEY)
    win_ip = read_var(text, WIN_KEY)

    if target == "status":
        print(f"向き先: {'GPU 機 ' + current if current else 'この Mac（host-gateway）'}")
        for name, host in (("Mac", "127.0.0.1"), ("GPU 機", win_ip)):
            if not host:
                print(f"  {name}: {WIN_KEY} が .env に無い")
                continue
            miss = probe(host)
            print(f"  {name} ({host}): {'ok' if not miss else '足りない: ' + ', '.join(miss)}")
        return 0

    if target == "check":
        host = current or "127.0.0.1"
        miss = probe(host)
        if not miss:
            print(f"推論（{'GPU 機 ' + current if current else 'この Mac'}）: ok")
            return 0
        print(f"推論（{'GPU 機 ' + current if current else 'この Mac'}）が揃っていないので起動しない: {', '.join(miss)}", file=sys.stderr)
        if not current:
            print("  Mac の推論は full の型で動かす: infer on（local-inference の make full）。code の型は会話のモデルだけ", file=sys.stderr)
            print("  GPU 機を使うなら: make infer-win", file=sys.stderr)
        print("  確かめずに起動する: make up INFER_CHECK=0", file=sys.stderr)
        return 1

    if target not in ("mac", "win"):
        print(f"使い方: {argv[0]} [status|check|mac|win]", file=sys.stderr)
        return 2
    if target == "win" and not win_ip:
        print(f"{WIN_KEY}（GPU 機の番地。Tailscale の IP）を .env に書いてから切り替える", file=sys.stderr)
        return 1

    new = win_ip if target == "win" else ""
    host = win_ip if target == "win" else "127.0.0.1"
    miss = probe(host)
    if miss:
        print(f"{host} の推論が揃っていないので切り替えない: {', '.join(miss)}", file=sys.stderr)
        return 1
    if new == current:
        print("すでにその向き先")
        return 0

    ENV.write_text(set_var(text, KEY, new), encoding="utf-8")
    groups = running_services()
    for files, services in groups.items():
        args = [a for f in files for a in ("-f", f)]
        profile = ["--profile", "eval"] if "api-eval" in services else []
        subprocess.run(["docker", "compose", *args, *profile, "up", "-d", "--no-deps", *services], check=True)
    done = [s for services in groups.values() for s in services]
    where = "GPU 機 " + new if new else "この Mac"
    print(f"向き先を {where} にした（作り直した容器: {', '.join(done) or 'なし'}）")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
