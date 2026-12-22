/**
 * 本文の印と、横の根拠（一覧・原本の窓）のつながり（specs/025 R45・053 R2）。
 * どちらも DOM だけで伝え、回答の Markdown を描き直さない。
 */
import { linkMarks } from "@/components/ui/link-marks";

/** 本文の 1 つの印: 番号と、同じ番号の何度目か */
export interface EvidenceRef {
  n: number;
  occ: number;
  /** 印の無い表の行を見ているとき、その行の文（根拠は直前の印の箇所で探す） */
  claim?: string;
}

/** 同じターンの中で、番号 n の印と根拠を光らせる（消す）。 */
export function linkEvidence(from: Element, n: number, on: boolean): void {
  linkMarks(from, "[data-turn]", `[data-cite="${n}"], [data-evidence~="${n}"]`, on);
}

const EVENT = "arag:evidence";

/** 原本の窓に、この印の文の箇所を見せるよう頼む。 */
export function showEvidence(from: Element, ref: EvidenceRef): void {
  from.dispatchEvent(new CustomEvent<EvidenceRef>(EVENT, { bubbles: true, detail: ref }));
}

const toRef = (cite: HTMLElement): EvidenceRef => ({ n: Number(cite.dataset.cite), occ: Number(cite.dataset.occ) });

/**
 * 段落・項目・表の行が指す箇所。中の最初の印。表の行に印が無いとき（「以下の通りです [1]」の後の表）だけは、
 * 直前の印の箇所から行の文で探す。文章には広げない（根拠の無い文を、根拠があるように見せない）。
 */
function refOf(block: Element): EvidenceRef | null {
  const own = block.querySelector<HTMLElement>("[data-cite]");
  if (own) return toRef(own);
  if (block.tagName !== "TR" || block.closest("thead")) return null;
  const table = block.closest("table")!;
  if (table.querySelector("[data-cite]")) return null;
  const before = [...block.closest("[data-answer]")!.querySelectorAll<HTMLElement>("[data-cite]")].filter(
    (c) => c.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const last = before.at(-1);
  const claim = [...block.children].map((c) => c.textContent?.trim()).join(" ");
  return last ? { ...toRef(last), claim } : null;
}

/** ポインタが通り過ぎただけでは窓を動かさない時間 */
const SETTLE_MS = 90;

/**
 * ターンの中で「見せる」の頼みを受ける。印そのものだけでなく、印の付いた段落・項目・表の行に
 * ポインタを載せたときも、その中の最初の印の箇所を見せる（小さな印を狙わなくてよいように）。
 */
export function onShowEvidence(turn: Element, show: (ref: EvidenceRef) => void): () => void {
  let timer = 0;
  const later = (ref: EvidenceRef) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => show(ref), SETTLE_MS);
  };
  const onEvent = (e: Event) => later((e as CustomEvent<EvidenceRef>).detail);
  let block: Element | null = null;
  const onOver = (e: Event) => {
    const target = e.target as Element;
    if (target.closest("[data-cite]")) return;
    const next = target.closest("[data-answer] :is(p, li, tr)");
    if (next === block) return;
    block = next;
    const ref = next && refOf(next);
    if (ref) later(ref);
    else window.clearTimeout(timer);
  };
  turn.addEventListener(EVENT, onEvent);
  turn.addEventListener("pointerover", onOver);
  return () => {
    window.clearTimeout(timer);
    turn.removeEventListener(EVENT, onEvent);
    turn.removeEventListener("pointerover", onOver);
  };
}

/** 窓が見せている箇所の印に data-active を付ける（ほかからは外す）。 */
export function markActive(turn: Element, ref: EvidenceRef | null): void {
  for (const el of turn.querySelectorAll("[data-cite][data-active]")) el.removeAttribute("data-active");
  if (ref) turn.querySelector(`[data-cite="${ref.n}"][data-occ="${ref.occ}"]`)?.setAttribute("data-active", "");
}
