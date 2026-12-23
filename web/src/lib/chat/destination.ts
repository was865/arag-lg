/** モデルが質問と資料を処理する場所の見せ方（specs/056）。判定は API（ModelSpec.destination）が行う。 */
import { ja } from "@/i18n/locales/ja";
import type { ModelOption } from "@/lib/types";

/** 処理場所を言うだけのタグ。処理場所を言葉で出すときは重ねない */
const PLACE_TAGS = new Set(["local", "cloud"]);

export function destinationView(d: ModelOption["destination"]): { label: string; hint: string } | null {
  if (!d) return null;
  return d === "internal"
    ? { label: ja.modals.modelInternal, hint: ja.modals.modelInternalHint }
    : { label: ja.modals.modelExternal, hint: ja.modals.modelExternalHint };
}

export function extraTags(tags: string[], d: ModelOption["destination"]): string[] {
  return d ? tags.filter((t) => !PLACE_TAGS.has(t)) : tags;
}
