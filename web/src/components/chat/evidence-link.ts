/**
 * 本文の印と、横の根拠（一覧・原本の窓）のつながり（specs/025 R45・053 R2）。
 * どちらも DOM だけで伝え、回答の Markdown を描き直さない。
 */
import { linkMarks } from "@/components/ui/link-marks";
import type { EvidenceRef } from "@/lib/chat/passage";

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

/** 「以下の通りです [1]」のように、後ろの箇条書きに掛かる段落 */
const LEAD_IN = /以下|次の|下記|following|below|[:：]\s*$/i;

/** 印のほかに文字の無い段落（まとまりの後ろの「[1]」） */
const onlyMarks = (el: Element | null): el is Element =>
  el?.tagName === "P" && el.querySelector("[data-cite]") != null && [...el.childNodes].every((c) => (c instanceof Element ? c.matches("[data-cite]") : !c.textContent?.trim()));

/** 項目・表の行の文。項目には親の項目の名前を添え、中の項目は含めない（lib/chat/passage の claimsAt と同じ形） */
function textOfBlock(block: Element): string {
  if (block.tagName === "TR") return [...block.children].map((c) => c.textContent?.trim()).join(" ");
  const own = (li: Element) => [...li.childNodes].filter((c) => !(c instanceof Element && c.matches("ul, ol"))).map((c) => c.textContent).join("").trim();
  const names: string[] = [];
  for (let li: Element | null | undefined = block; li; li = li.parentElement?.closest("[data-answer] li")) names.unshift(own(li));
  return names.join(" ");
}

/**
 * 段落・項目・表の行が指す箇所。中の最初の印。
 * 印の無い項目・表の行は、まとまりに掛かる印（すぐ後ろの印だけの段落・「以下の通りです [1]」の段落）の箇所から、その文で探す。
 * ほかの文章には広げない（根拠の無い文を、根拠があるように見せない）。
 */
function refOf(block: Element): EvidenceRef | null {
  const own = block.querySelector<HTMLElement>("[data-cite]");
  if (own) return toRef(own);
  if (!block.matches("li, tr") || block.closest("thead")) return null;
  let group = block.closest("ul, ol, table")!;
  for (let up = group.parentElement?.closest("ul, ol"); up; up = up.parentElement?.closest("ul, ol")) group = up;
  const claim = textOfBlock(block);
  const after = group.nextElementSibling;
  if (onlyMarks(after)) return { ...toRef(after.querySelector<HTMLElement>("[data-cite]")!), claim };
  if (group.querySelector("[data-cite]")) return null;
  const before = [...block.closest("[data-answer]")!.querySelectorAll<HTMLElement>("[data-cite]")].filter(
    (c) => c.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const last = before.at(-1);
  if (!last) return null;
  const lead = group.previousElementSibling;
  if (group.tagName !== "TABLE" && !(lead?.contains(last) && LEAD_IN.test(lead.textContent ?? ""))) return null;
  return { ...toRef(last), claim };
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
