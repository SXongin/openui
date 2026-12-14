// Feishu card JSON 2.0: the card envelope, native content, inline forms, and
// `card.action.trigger` normalization.
import assert from "node:assert/strict";
import { test } from "vitest";
import { createEngine } from "../core";
import { createCardPreview, decodeCardAction, feishuChannel } from "../feishu";
import {
  feishuButtonAction,
  feishuFormSubmitAction,
  feishuInputAction,
  feishuSelectAction,
} from "./fixtures/feishu-actions";
import { validateFeishu } from "./schemas/validators";

const engine = createEngine(feishuChannel);
const quiet = createEngine(feishuChannel, { quiet: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const content = `
$count = 0
$title = ""
$points = 3
$team = "core"
$saved = "no"
h = Header("Sprint status")
s = Section("Count: " + $count)
f = Fields([Field("Open", "8"), Field("Done", "5")])
t = Table(["Task", "State"], [["Login fix", "Done"]])
c = Chart("bar", ["Todo", "Done"], [5, 8], "Issues")
sel = Select("team", $team, [Option("core", "Core"), Option("web", "Web")])
frm = Form("New task", "Create", [TextInput("Title", $title), NumberInput("Points", $points), Select("team", $team, [Option("core", "Core"), Option("web", "Web")])], Action([@Set($saved, "yes")]))
inc = Button("+1", Action([@Set($count, $count + 1)]))
row = Actions([inc, LinkButton("Docs", "https://example.com")])
root = Root([h, s, f, t, c, sel, row, frm])
`.trim();

test("renders one card JSON 2.0 document with a native header", async () => {
  const r = await engine.renderState(content);
  assert.equal(r.output.schema, "2.0");
  assert.equal(r.output.config?.update_multi, true);
  assert.equal(r.output.header?.title.content, "Sprint status");
  assert.equal(
    r.output.body.elements.some((e) => e.tag === "table"),
    true,
  );
  assert.equal(
    r.output.body.elements.some((e) => e.tag === "chart"),
    true,
  );
  assert.equal(
    r.output.body.elements.some((e) => e.tag === "form"),
    true,
  );
  assert.equal(r.charts[0].type, "bar");
});

test("a button callback decodes to its action id and updates the card", async () => {
  const r = await engine.renderState(content);
  const interaction = decodeCardAction({ event: { action: { value: { actionId: "inc" } } } });
  assert.deepEqual(interaction, { actionId: "inc" });
  const next = await engine.applyInteraction(content, r.state, interaction);
  assert.equal(next.state.$count, 1);
});

test("a standalone select callback carries its option", async () => {
  const interaction = decodeCardAction({
    event: { action: { value: { actionId: "sel" }, option: "web" } },
  });
  assert.deepEqual(interaction, { actionId: "sel", value: "web" });
});

test("a form submit also works when Feishu omits the button value", async () => {
  const r = await engine.renderState(content);
  const formId = Object.keys(r.forms)[0];
  const interaction = decodeCardAction(
    {
      event: {
        action: {
          name: formId,
          form_value: { title: "Login bug", points: "5", team: "web" },
        },
      },
    },
    r.forms[formId],
  );
  assert.equal(interaction.actionId, formId);
  assert.deepEqual(interaction.patch, { $title: "Login bug", $points: 5, $team: "web" });
});

test("a form submit restores $ names, coerces numbers, and runs the form action", async () => {
  const r = await engine.renderState(content);
  const formId = Object.keys(r.forms)[0];
  const interaction = decodeCardAction(
    {
      event: {
        action: {
          value: { actionId: formId },
          name: "submit",
          form_value: { title: "Login bug", points: "5", team: "web" },
        },
      },
    },
    r.forms[formId],
  );
  assert.deepEqual(interaction.patch, { $title: "Login bug", $points: 5, $team: "web" });
  const next = await engine.submitForm(content, r.state, formId, interaction.patch!);
  assert.equal(next.state.$saved, "yes");
  assert.equal(next.state.$points, 5);
});

test("long form and field names survive the no-value fallback", async () => {
  const longVar = "veryLongVariableNameForPoints";
  const longForm = "formWithAVeryLongStatementName";
  const source = `
$${longVar} = 3
${longForm} = Form("Long", "Save", [NumberInput("Points", $${longVar})])
root = Root([${longForm}])
`.trim();
  const r = await engine.renderState(source);
  const form = r.output.body.elements.find((e) => e.tag === "form")!;
  assert.equal(form.name, `f_${longForm}`);
  assert.equal(form.elements.find((e: any) => e.form_action_type === "submit").name, longForm);
  assert.equal(form.elements.find((e: any) => e.tag === "input").name, longVar);

  const interaction = decodeCardAction(
    { event: { action: { name: longForm, form_value: { [longVar]: "5" } } } },
    r.forms[longForm],
  );
  assert.equal(interaction.actionId, longForm);
  assert.deepEqual(interaction.patch, { [`$${longVar}`]: 5 });
  const next = await engine.applyInteraction(source, r.state, interaction);
  assert.equal(next.state[`$${longVar}`], 5);
});

test("a standalone NumberInput coerces its callback value", async () => {
  const source = `
$points = 3
n = NumberInput("Points", $points)
root = Root([n])`.trim();
  const r = await engine.renderState(source);
  const input = r.output.body.elements.find((e) => e.tag === "input")!;
  const actionId = input.behaviors.find((b: any) => b.type === "callback").value.actionId;
  const interaction = decodeCardAction({
    event: {
      action: { value: { actionId, kind: "number" }, tag: "input", input_value: "5" },
    },
  });
  assert.deepEqual(interaction, { actionId, value: 5 });
  const next = await engine.applyInteraction(source, r.state, interaction);
  assert.equal(next.state.$points, 5);
});

test("captured live callbacks decode to the engine interactions", () => {
  assert.deepEqual(decodeCardAction(feishuButtonAction), { actionId: "inc" });
  assert.deepEqual(decodeCardAction(feishuSelectAction), { actionId: "sel", value: "low" });
  assert.deepEqual(decodeCardAction(feishuInputAction), { actionId: "note", value: "hello" });
  assert.deepEqual(decodeCardAction(feishuFormSubmitAction).patch, {
    $title: "bubu",
    $points: "3",
    $team: "web",
  });
  assert.deepEqual(
    decodeCardAction(feishuFormSubmitAction, {
      title: "New task",
      submit: "Create",
      fields: [
        { target: "$title", kind: "text", label: "Title", initial: "" },
        { target: "$points", kind: "number", label: "Points", initial: 3 },
        { target: "$team", kind: "select", label: "Team", initial: "core" },
      ],
    }).patch,
    { $title: "bubu", $points: 3, $team: "web" },
  );
});

test("the validator catches duplicate names and nested forms", async () => {
  const r = await engine.renderState(content);
  const duplicate = structuredClone(r.output);
  const form = duplicate.body.elements.find((e) => e.tag === "form")!;
  form.name = "frm"; // same as the submit button
  assert.ok(
    validateFeishu(duplicate).some((p) => p.includes('duplicate name "frm"')),
    validateFeishu(duplicate).join("\n"),
  );

  const nested = structuredClone(r.output);
  const outer = nested.body.elements.find((e) => e.tag === "form")!;
  outer.elements.push(structuredClone(outer));
  assert.ok(validateFeishu(nested).some((p) => p.includes("form cannot be nested")));
});

test("streamed previews are debounced and skip incomplete programs", async () => {
  const edits: any[] = [];
  const preview = createCardPreview(
    async (card) => {
      edits.push(card);
    },
    (source) => quiet.renderState(source),
    { interval: 20 },
  );

  preview.push('h = Header("Downloads")\n');
  await sleep(40);
  assert.equal(edits.length, 0, "a program without a root statement is not rendered");

  preview.push('f = Fields([Field("Open", "1")])\n');
  await sleep(40);
  preview.push("root = Root([h, f])\n");
  await sleep(40);
  await preview.dispose();
  preview.push('x = Section("ignored")\n');
  await sleep(40);

  assert.ok(edits.length >= 1, "expected at least one preview edit");
  for (const card of edits) {
    assert.equal(card.schema, "2.0");
    assert.ok(card.body.elements.length > 0);
  }
  assert.match(JSON.stringify(edits.at(-1)), /Downloads/);
});
