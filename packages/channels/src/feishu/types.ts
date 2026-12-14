// Feishu (Lark) card JSON 2.0 types.
//
// The card is sent with `msg_type: "interactive"` and updated in place. A
// render is ONE card; CardKit's streaming APIs can update the same card entity
// without replacing it.

/** One element in a Feishu card body. The platform schema is large and evolving. */
export type FeishuElement = Record<string, any>;

/** A Feishu card JSON 2.0 document. */
export type FeishuCard = {
  schema: "2.0";
  config?: {
    /** 2.0 currently only supports shared cards (`true`). */
    update_multi?: boolean;
    /** Native typewriter streaming for CardKit entities. */
    streaming_mode?: boolean;
    summary?: { content?: string };
    [key: string]: unknown;
  };
  header?: {
    title: { tag: "plain_text"; content: string };
    template?: string;
    [key: string]: unknown;
  };
  body: { elements: FeishuElement[] };
};

/** The `event.action` payload of a `card.action.trigger` callback. */
export type FeishuCardAction = {
  value?: unknown;
  tag?: string;
  name?: string;
  form_value?: Record<string, unknown>;
  input_value?: string;
  option?: string;
  timezone?: string;
  [key: string]: unknown;
};

/** A `card.action.trigger` callback. Accepts the whole envelope or just `event`. */
export type FeishuCardActionEvent = {
  schema?: string;
  header?: Record<string, unknown>;
  event?: {
    action?: FeishuCardAction;
    token?: string;
    operator?: Record<string, unknown>;
    [key: string]: unknown;
  };
  action?: FeishuCardAction;
  token?: string;
};
