/**
 * Feishu `card.action.trigger` normalizer.
 *
 * Feishu reports three shapes, all mapped onto the engine's Interaction:
 *   - a button press:        action.value = { actionId }
 *   - a standalone control:  action.input_value / action.option
 *   - a form submit:         action.form_value keyed by each field's `name`
 *
 * Form field names are the bound `$variable` with the `$` stripped (Feishu
 * names cannot contain it), so the patch keys are restored here.
 */
import type { Interaction, Snapshot } from "../core/types";
import type { FormSpec } from "../ui/types";
import type { FeishuCardActionEvent } from "./types";

function actionOf(payload: FeishuCardActionEvent) {
  return payload.event?.action ?? payload.action ?? {};
}

function actionIdOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "actionId" in value) {
    return String((value as any).actionId);
  }
  return undefined;
}

/** Plain numbers, optionally with comma thousands separators ("2,000,000"). */
function parseNumber(raw: string): number | undefined {
  const v = raw.trim();
  if (!/^-?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(v)) return undefined;
  return Number(v.replace(/,/g, ""));
}

/**
 * Normalize a card callback. Pass the form spec (from RenderResult.forms) to
 * coerce numeric fields; the form id comes from the submit button's value.
 */
export function decodeCardAction(
  payload: FeishuCardActionEvent,
  form?: FormSpec,
): Interaction & { formId?: string } {
  const action = actionOf(payload);
  const actionId = actionIdOf(action.value);

  if (action.form_value && typeof action.form_value === "object") {
    const kinds = new Map((form?.fields ?? []).map((f) => [f.target.replace(/^\$/, ""), f.kind]));
    const patch: Snapshot = {};
    for (const [rawKey, rawValue] of Object.entries(action.form_value)) {
      const key = rawKey.startsWith("$") ? rawKey : `$${rawKey}`;
      let value: unknown = rawValue;
      if (kinds.get(rawKey) === "number" && typeof rawValue === "string") {
        const n = parseNumber(rawValue);
        if (n === undefined) continue; // blank or not a number: keep the current value
        value = n;
      }
      patch[key] = value;
    }
    const formId = actionId ?? action.name;
    return formId ? { actionId: formId, formId, patch } : { patch };
  }

  if (action.input_value !== undefined) {
    let value: unknown = action.input_value;
    const kind =
      action.value && typeof action.value === "object" ? (action.value as any).kind : undefined;
    if (kind === "number" && typeof value === "string") {
      value = parseNumber(value) ?? value;
    }
    return actionId ? { actionId, value } : {};
  }
  if (action.option !== undefined) {
    return actionId ? { actionId, value: action.option } : {};
  }
  return actionId ? { actionId } : {};
}
