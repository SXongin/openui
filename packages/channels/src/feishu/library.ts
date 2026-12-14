/**
 * The Feishu (Lark) card JSON 2.0 component library.
 *
 * A render is ONE card: `{ schema: "2.0", config, header, body: { elements } }`.
 * The payload layer owns no transport: the host sends the card with
 * `im/v1/messages` (`msg_type: "interactive"`) and updates it in place.
 *
 * Feishu-native pieces this vocabulary leans on:
 *   - real `table` and `chart` elements (VChart), both root-level and capped
 *   - inline `form` containers: inputs submit together and arrive as
 *     `action.form_value`, which maps to the engine's `{ actionId, patch }`
 *   - `behaviors: [{ type: "callback", value }]` on buttons/selects/inputs
 */
import type { ToolSpec } from "@openuidev/lang-core";
import { createLibrary, markReactive } from "@openuidev/lang-core";
import * as z from "zod/v4";
import type { ChannelLibrary, RenderFn, WalkCtx } from "../core/types";
import { defineBlockComponent } from "../core/walker";
import type { FieldSpec } from "../ui/types";
import type { FeishuCard, FeishuElement } from "./types";

const def = (name: string, props: any, description: string, render: RenderFn) =>
  defineBlockComponent({ name, props, description, render });

const dataDef = (name: string, props: any, description: string) =>
  defineBlockComponent({ name, props, description, render: () => [] });

const reactive = (schema: any) => {
  markReactive(schema);
  return schema;
};

const isElement = (n: unknown): n is any =>
  !!n && typeof n === "object" && (n as any).type === "element";

const asText = (v: unknown) => (v == null ? "" : String(v));
const el = (element: FeishuElement): FeishuElement[] => [element];

/** Feishu's plain_text object. */
const plain = (content: string, extra: Record<string, unknown> = {}) => ({
  tag: "plain_text",
  content,
  ...extra,
});

/** A markdown element. */
const md = (content: string): FeishuElement => ({ tag: "markdown", content });

/** Header is card-level, so it travels as a sentinel until finalize(). */
export const HEADER_MARKER = "__openuiFeishuHeader";

/**
 * `$title` -> `title` for a Feishu form/input `name` (the `$` is not allowed).
 * Feishu caps `element_id` at 20 chars, but not `name`, so do not truncate
 * names: a truncated form/field name breaks the no-`value` fallback and patch.
 */
const fieldName = (target: string) => target.replace(/^\$/, "");

// --- content ---------------------------------------------------------------

const Header = def(
  "Header",
  z.object({ text: z.string() }),
  "The card title. Shown in the card header; use once, at the top of Root.",
  ({ props: p }) => [{ [HEADER_MARKER]: asText(p.text) }],
);

const Section = def(
  "Section",
  z.object({ text: z.string() }),
  "A body section. Supports Feishu markdown: **bold**, *italic*, links, lists, and code.",
  ({ props: p }) => el(md(asText(p.text))),
);

const Markdown = def(
  "Markdown",
  z.object({ text: z.string() }),
  "Multi-line Feishu markdown (headings, lists, bold, links, code).",
  ({ props: p }) => el(md(asText(p.text))),
);

const Context = def(
  "Context",
  z.object({ text: z.string() }),
  "Small, muted supporting text (timestamps, hints, captions).",
  ({ props: p }) =>
    el({
      tag: "div",
      text: plain(asText(p.text), { text_size: "notation", text_color: "grey" }),
    }),
);

const Divider = def("Divider", z.object({}), "A horizontal separator line.", () =>
  el({ tag: "hr" }),
);

const Field = dataDef(
  "Field",
  z.object({ label: z.string(), value: z.string() }),
  "A key/value pair shown inside Fields.",
);

const Fields = def(
  "Fields",
  z.object({ items: z.array(Field.ref) }),
  "A compact key/value grid. Use for metadata, stats, or a summary.",
  ({ props: p }) => {
    const all = (p.items ?? []).filter(isElement);
    if (all.length > 5) {
      console.warn("[openui] Feishu Fields supports at most 5 items; truncating");
    }
    const items = all.slice(0, 5);
    if (!items.length) return [];
    return el({
      tag: "column_set",
      flex_mode: "bisect",
      horizontal_spacing: "8px",
      columns: items.map((f: any) => ({
        tag: "column",
        width: "weighted",
        weight: 1,
        elements: [md(`**${asText(f.props?.label)}**\n${asText(f.props?.value)}`)],
      })),
    });
  },
);

const Quote = def(
  "Quote",
  z.object({ text: z.string() }),
  "An emphasized block quotation.",
  ({ props: p }) => el(md(`> ${asText(p.text)}`)),
);

const Code = def(
  "Code",
  z.object({ text: z.string(), language: z.string().optional() }),
  'A fenced code block. Optional language, e.g. Code("npm start", "bash").',
  ({ props: p }) => el(md(`\`\`\`${asText(p.language)}\n${asText(p.text)}\n\`\`\``)),
);

const List = def(
  "List",
  z.object({ items: z.array(z.string()), ordered: z.boolean().optional() }),
  "A bulleted list; ordered=true for a numbered list.",
  ({ props: p }) =>
    el(
      md(
        (p.items ?? [])
          .map((t: any, i: number) => (p.ordered ? `${i + 1}. ${asText(t)}` : `- ${asText(t)}`))
          .join("\n"),
      ),
    ),
);

const Table = def(
  "Table",
  z.object({ headers: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  'A native table. headers are column titles; rows is an array of rows of cell strings. e.g. Table(["Task", "Owner"], [["Login fix", "Ada"]]). At most 5 tables per card.',
  ({ props: p }) => {
    const headers = (p.headers ?? []).map(asText);
    const rows = (p.rows ?? []).map((r: any) => (Array.isArray(r) ? r.map(asText) : []));
    const width = Math.max(headers.length, ...rows.map((r: string[]) => r.length), 1);
    const columns = Array.from({ length: width }, (_, i) => ({
      name: `c${i}`,
      display_name: headers[i] ?? `Column ${i + 1}`,
      data_type: "text",
      horizontal_align: "left",
      vertical_align: "top",
      width: "auto",
    }));
    const tableRows = rows.map((r: string[]) =>
      Object.fromEntries(Array.from({ length: width }, (_, i) => [`c${i}`, r[i] ?? ""])),
    );
    return el({
      tag: "table",
      page_size: Math.min(Math.max(tableRows.length, 1), 10),
      row_height: "auto",
      header_style: {
        text_align: "left",
        text_size: "normal",
        background_style: "none",
        text_color: "grey",
        bold: true,
        lines: 1,
      },
      columns,
      rows: tableRows,
    });
  },
);

const Image = def(
  "Image",
  z.object({ url: z.string(), alt: z.string().optional() }),
  "An image link. Feishu's img element and markdown images both require an uploaded img_key, not an arbitrary URL, so this renders a labelled markdown link instead.",
  ({ props: p }) => el(md(`[${asText(p.alt) || "image"}](${asText(p.url)})`)),
);

/** ChartSpec -> a minimal VChart spec accepted by Feishu's native chart element. */
function vchart(spec: {
  type: string;
  labels: string[];
  values: number[];
  title?: string;
  series?: string;
}) {
  const values = spec.labels.map((label, i) => ({ category: label, value: spec.values[i] ?? 0 }));
  const title = spec.title ? { title: { text: spec.title } } : {};
  if (spec.type === "pie") {
    return {
      type: "pie",
      data: [{ id: "data", values }],
      categoryField: "category",
      valueField: "value",
      ...title,
    };
  }
  return {
    type: spec.type === "line" ? "line" : spec.type === "area" ? "area" : "bar",
    data: [{ id: "data", values }],
    xField: "category",
    yField: "value",
    ...title,
  };
}

const Chart = def(
  "Chart",
  z.object({
    type: z.string(),
    labels: z.array(z.string()),
    values: z.array(z.number()),
    title: z.string().optional(),
    series: z.string().optional(),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
  }),
  'A native Feishu chart (VChart). type is "bar", "line", "pie", or "area"; labels and values are parallel arrays. At most 5 charts per card.',
  ({ props: p, ctx }) => {
    const spec = {
      type: asText(p.type) || "bar",
      labels: (p.labels ?? []).map(asText),
      values: (p.values ?? []).map((v: any) => Number(v)),
      title: p.title != null ? asText(p.title) : undefined,
      series: p.series != null ? asText(p.series) : undefined,
    };
    const id = ctx.addChart(spec);
    return el({
      tag: "chart",
      element_id: id,
      aspect_ratio: "16:9",
      chart_spec: vchart(spec),
    });
  },
);

// --- actions ---------------------------------------------------------------

const buttonStyle = (style: unknown) =>
  style === "positive" || style === "primary"
    ? "primary"
    : style === "destructive" || style === "danger"
      ? "danger"
      : "default";

const Button = dataDef(
  "Button",
  z.object({ label: z.string(), action: z.any().optional(), style: z.string().optional() }),
  'A callback button. Runs its action when clicked. Optional style: "primary"/"positive" or "danger"/"destructive". Lives inside Actions.',
);

const LinkButton = dataDef(
  "LinkButton",
  z.object({ label: z.string(), url: z.string() }),
  "A button that opens a URL. Lives inside Actions.",
);

const Actions = def(
  "Actions",
  z.object({ items: z.array(z.union([Button.ref, LinkButton.ref] as any)) }),
  "A row of buttons (keep to 6 or fewer).",
  ({ props: p, ctx }) => {
    const buttons = (p.items ?? []).filter(isElement).flatMap((n: any) => {
      const label = asText(n.props?.label);
      if (n.typeName === "LinkButton") {
        return [
          {
            tag: "button",
            text: plain(label),
            type: "default",
            behaviors: [{ type: "open_url", default_url: asText(n.props?.url) }],
          },
        ];
      }
      if (n.typeName !== "Button") return [];
      const id = ctx.idFor(n);
      const plan = n.props?.action;
      if (plan && Array.isArray(plan.steps)) ctx.registerAction(id, { kind: "action", plan });
      return [
        {
          tag: "button",
          text: plain(label),
          type: buttonStyle(n.props?.style),
          name: id,
          behaviors: [{ type: "callback", value: { actionId: id } }],
        },
      ];
    });
    if (!buttons.length) return [];
    return el({
      tag: "column_set",
      flex_mode: "flow",
      horizontal_spacing: "8px",
      columns: buttons.map((b: any) => ({ tag: "column", width: "auto", elements: [b] })),
    });
  },
);

// --- inline inputs ---------------------------------------------------------

const Option = dataDef(
  "Option",
  z.object({ value: z.string(), label: z.string() }),
  "An option inside a Select.",
);

const TextInput = def(
  "TextInput",
  z.object({ label: z.string(), value: reactive(z.string()), multiline: z.boolean().optional() }),
  "A text field bound to a $variable. Inside Form it submits with the form; standalone it submits on Enter.",
  ({ props: p, node, ctx }) => {
    const target = ctx.bindTarget(p.value);
    if (!target) return [];
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: "input", target });
    return el({
      tag: "input",
      name: fieldName(target),
      label: plain(asText(p.label)),
      placeholder: plain(asText(p.label)),
      default_value: asText(ctx.state[target]),
      ...(p.multiline ? { input_type: "multiline_text" } : {}),
      behaviors: [{ type: "callback", value: { actionId: id } }],
    });
  },
);

const TextArea = def(
  "TextArea",
  z.object({ label: z.string(), value: reactive(z.string()) }),
  "A multi-line text field bound to a $variable. Inside Form it submits with the form.",
  ({ props: p, node, ctx }) => {
    const target = ctx.bindTarget(p.value);
    if (!target) return [];
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: "input", target });
    return el({
      tag: "input",
      name: fieldName(target),
      label: plain(asText(p.label)),
      placeholder: plain(asText(p.label)),
      default_value: asText(ctx.state[target]),
      input_type: "multiline_text",
      behaviors: [{ type: "callback", value: { actionId: id } }],
    });
  },
);

const NumberInput = def(
  "NumberInput",
  z.object({ label: z.string(), value: reactive(z.number()) }),
  "A numeric field bound to a $variable.",
  ({ props: p, node, ctx }) => {
    const target = ctx.bindTarget(p.value);
    if (!target) return [];
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: "input", target });
    return el({
      tag: "input",
      name: fieldName(target),
      label: plain(asText(p.label)),
      placeholder: plain(asText(p.label)),
      default_value: asText(ctx.state[target]),
      input_type: "text",
      behaviors: [{ type: "callback", value: { actionId: id, kind: "number" } }],
    });
  },
);

const Select = def(
  "Select",
  z.object({ name: z.string(), value: reactive(z.string()), options: z.array(Option.ref) }),
  "A single-select dropdown bound to a $variable.",
  ({ props: p, node, ctx }) => {
    const target = ctx.bindTarget(p.value);
    if (!target) return [];
    const options = (p.options ?? []).filter(isElement);
    if (!options.length) {
      console.warn(`[openui] Select "${asText(p.name)}" has no options; skipping`);
      return [];
    }
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: "input", target });
    const current = asText(ctx.state[target]);
    const selected = options.find((o: any) => asText(o.props?.value) === current);
    return el({
      tag: "select_static",
      name: fieldName(target),
      placeholder: plain(asText(p.name) || "Select"),
      ...(selected ? { initial_option: asText(selected.props?.label) } : {}),
      options: options.map((o: any) => ({
        text: plain(asText(o.props?.label)),
        value: asText(o.props?.value),
      })),
      behaviors: [{ type: "callback", value: { actionId: id } }],
    });
  },
);

const DatePicker = def(
  "DatePicker",
  z.object({ label: z.string(), value: reactive(z.string()) }),
  "A date picker bound to a $variable holding YYYY-MM-DD.",
  ({ props: p, node, ctx }) => {
    const target = ctx.bindTarget(p.value);
    if (!target) return [];
    const id = ctx.idFor(node);
    ctx.registerAction(id, { kind: "input", target });
    return el({
      tag: "date_picker",
      name: fieldName(target),
      placeholder: plain(asText(p.label) || "Pick a date"),
      ...(ctx.state[target] ? { initial_date: asText(ctx.state[target]) } : {}),
      behaviors: [{ type: "callback", value: { actionId: id } }],
    });
  },
);

// --- forms -----------------------------------------------------------------

/** Extract a form child into a FieldSpec (the shared UI contract). */
function fieldSpec(node: any, ctx: WalkCtx): FieldSpec | null {
  const p = node?.props ?? {};
  const target = ctx.bindTarget(p.value);
  if (!target) return null;
  const label = asText(p.label) || asText(p.name) || target;
  return {
    target,
    kind:
      node?.typeName === "TextArea"
        ? "textarea"
        : node?.typeName === "NumberInput"
          ? "number"
          : node?.typeName === "Select"
            ? "select"
            : node?.typeName === "DatePicker"
              ? "date"
              : "text",
    label,
    initial: ctx.state[target],
    ...(node?.typeName === "Select"
      ? {
          options: (p.options ?? []).map((o: any) => ({
            value: asText(o?.props?.value),
            label: asText(o?.props?.label),
          })),
        }
      : {}),
  };
}

/** Render one form field without a standalone callback (the form submits them together). */
function formFieldElement(field: FieldSpec): FeishuElement {
  const name = fieldName(field.target);
  const placeholder = plain(field.label || "Enter a value");
  if (field.kind === "select" || field.kind === "multiselect") {
    const current = asText(field.initial);
    const selected = (field.options ?? []).find((o) => o.value === current);
    return {
      tag: field.kind === "multiselect" ? "multi_select_static" : "select_static",
      name,
      placeholder,
      ...(selected ? { initial_option: selected.label } : {}),
      options: (field.options ?? []).map((o) => ({ text: plain(o.label), value: o.value })),
    };
  }
  if (field.kind === "date") {
    return {
      tag: "date_picker",
      name,
      placeholder: plain(field.label || "Pick a date"),
      ...(field.initial ? { initial_date: asText(field.initial) } : {}),
    };
  }
  return {
    tag: "input",
    name,
    label: plain(field.label || "Value"),
    placeholder,
    default_value: asText(field.initial),
    ...(field.kind === "textarea" ? { input_type: "multiline_text" } : {}),
  };
}

const Form = def(
  "Form",
  z.object({
    title: z.string(),
    submit: z.string(),
    fields: z.array(
      z.union([TextInput.ref, TextArea.ref, NumberInput.ref, Select.ref, DatePicker.ref] as any),
    ),
    action: z.any().optional(),
  }),
  'An inline form. Every field is submitted together; the callback carries action.form_value keyed by the bound $variable. e.g. Form("New task", "Create", [TextInput("Title", $title), Select("team", $team, [Option("core", "Core")])], Action([@Set($saved, "yes")])).',
  ({ props: p, node, ctx }) => {
    const id = ctx.idFor(node, "form");
    const specs = (p.fields ?? [])
      .map((n: any) => fieldSpec(n, ctx))
      .filter(Boolean) as FieldSpec[];
    ctx.registerForm(id, {
      title: asText(p.title),
      submit: asText(p.submit) || "Submit",
      fields: specs,
      action: p.action && Array.isArray(p.action.steps) ? p.action : undefined,
    });
    return el({
      tag: "form",
      // Keep the container name distinct from the submit button's name; Feishu
      // requires every `name` in a card to be globally unique.
      name: `f_${id}`,
      elements: [
        ...specs.map(formFieldElement),
        {
          tag: "button",
          // The button name doubles as the form id: Feishu does not always
          // return the submit button's `value` on a form callback.
          name: id,
          text: plain(asText(p.submit) || "Submit"),
          type: "primary",
          form_action_type: "submit",
          value: { actionId: id },
        },
      ],
    });
  },
);

// --- root ------------------------------------------------------------------

const Root = def(
  "Root",
  z.object({
    children: z.array(
      z.union([
        Header.ref,
        Section.ref,
        Markdown.ref,
        Context.ref,
        Fields.ref,
        Divider.ref,
        Quote.ref,
        Code.ref,
        List.ref,
        Table.ref,
        Image.ref,
        Chart.ref,
        Actions.ref,
        TextInput.ref,
        TextArea.ref,
        NumberInput.ref,
        Select.ref,
        DatePicker.ref,
        Form.ref,
      ]),
    ),
  }),
  "The top-level container. Every program must define root = Root([...]). Everything renders into ONE Feishu card that updates in place.",
  ({ props: p, ctx }) => ctx.walk(p.children ?? []),
);

/** The component library - drives card rendering, parsing, and prompt generation. */
export const library = createLibrary({
  root: "Root",
  components: [
    Header,
    Section,
    Markdown,
    Context,
    Field,
    Fields,
    Divider,
    Quote,
    Code,
    List,
    Table,
    Image,
    Chart,
    Option,
    TextInput,
    TextArea,
    NumberInput,
    Select,
    DatePicker,
    Button,
    LinkButton,
    Actions,
    Form,
    Root,
  ],
});

// --- envelope --------------------------------------------------------------

function firstText(elements: FeishuElement[]): string {
  for (const e of elements) {
    if (e.tag === "markdown") return asText(e.content);
    if (e.tag === "div") return asText(e.text?.content);
    if (e.tag === "column_set") {
      const nested = firstText(
        (e.columns ?? []).flatMap((c: any) => (Array.isArray(c.elements) ? c.elements : [])),
      );
      if (nested) return nested;
    }
  }
  return "";
}

const MAX_ELEMENTS = 200;

/** The Feishu channel: the library plus the card JSON 2.0 envelope. */
export const feishuChannel: ChannelLibrary<FeishuCard> = {
  library: library as any,
  finalize(items) {
    let header: string | undefined;
    const body: FeishuElement[] = [];
    for (const item of items as any[]) {
      if (!item) continue;
      if (item[HEADER_MARKER]) {
        header ??= asText(item[HEADER_MARKER]);
        continue;
      }
      body.push(item);
    }
    if (body.length > MAX_ELEMENTS) {
      console.warn(`[openui] Feishu card limit reached (${MAX_ELEMENTS} elements); truncating`);
      body.length = MAX_ELEMENTS;
    }
    if (!body.length) body.push(md("…"));
    const text = (header || firstText(body) || "OpenUI message").replace(/[#>\-*\s]+/g, " ").trim();
    return {
      output: {
        schema: "2.0",
        config: { update_multi: true },
        ...(header ? { header: { title: plain(header) as any, template: "blue" } } : {}),
        body: { elements: body },
      },
      text: text.slice(0, 200) || "OpenUI message",
    };
  },
  errorMessage() {
    return {
      output: {
        schema: "2.0",
        config: { update_multi: true },
        body: {
          elements: [md("⚠️ Could not render a reply from the model output.")],
        },
      },
      text: "Could not render UI",
    };
  },
};

/**
 * Build the system prompt. Passing tools enables Query()/Mutation(); extraRules
 * lets the host append deployment-specific guidance.
 */
export function buildSystemPrompt(tools?: ToolSpec[], extraRules: string[] = []): string {
  const hasTools = !!(tools && tools.length);
  const rules = [
    "Write every statement on its own top-level line as `name = Expression`. NEVER put a `name = ...` assignment inside an array or inside Root([...]).",
    "Arrays (Root's children, Actions items, Select options, Form fields) contain only references or inline components - never assignments.",
    "Everything renders into ONE Feishu card that updates in place when the user interacts. Compose a coherent card.",
    "Use ONE Header at the top; it becomes the card title.",
    "Forms are INLINE: put TextInput/TextArea/NumberInput/Select/DatePicker inside Form, with one submit label. The form's callback returns every field at once.",
    "Prefer a native Table for tabular data and Chart for visuals; at most 5 of each per card.",
    "Keep the card within 200 elements.",
    "Image renders as a labelled link on Feishu (native images need an uploaded img_key); use it only when a link is acceptable.",
  ];
  if (hasTools) {
    rules.push(
      "Reference Query results using the exact field names from each tool's output signature; do not invent wrapper fields.",
      "When a Select feeds a Mutation argument that needs an id, make each Option's value that id.",
    );
  }
  rules.push(...extraRules);
  return library.prompt({ bindings: true, toolCalls: hasTools, tools, additionalRules: rules });
}

export const systemPrompt = buildSystemPrompt();
