// Captured `card.action.trigger` payload shapes from a live Feishu app,
// sanitized. The form submit intentionally has no `value`: Feishu omitted it in
// the live callback, so the decoder must fall back to `action.name`.
import type { FeishuCardActionEvent } from "../../feishu";

const envelope = (action: Record<string, unknown>): FeishuCardActionEvent => ({
  schema: "2.0",
  header: { event_id: "evt_test", event_type: "card.action.trigger" },
  event: {
    operator: { open_id: "ou_test" },
    token: "callback-token",
    action: action as any,
  },
});

export const feishuButtonAction = envelope({
  value: { actionId: "inc", cardId: "card-1" },
  tag: "button",
  name: "inc",
});

export const feishuSelectAction = envelope({
  value: { actionId: "sel", cardId: "card-1" },
  tag: "select_static",
  option: "low",
});

export const feishuInputAction = envelope({
  value: { actionId: "note", cardId: "card-1" },
  tag: "input",
  input_value: "hello",
});

export const feishuFormSubmitAction = envelope({
  tag: "button",
  name: "frm",
  timezone: "Asia/Shanghai",
  form_value: { title: "bubu", points: "3", team: "web" },
});
