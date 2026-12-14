/**
 * Feishu streaming: as openui-lang source accumulates, render the complete-lines
 * prefix and edit the message with the partial card, so the UI builds up live
 * while the model writes it.
 *
 * Transport-agnostic: `edit` receives the partial card and should PATCH the
 * message (`im/v1/messages/:message_id`) or update the CardKit card entity.
 * Use an engine created with `quiet: true` and no tool provider for `render`,
 * so half-written programs fall back to Query() defaults without logging.
 *
 * Native CardKit typewriter streaming is a separate, host-owned path: create a
 * card entity with `streaming_mode`, send it, then PUT text into one element
 * with a monotonically increasing `sequence`. This helper is the message-edit
 * fallback that works without CardKit permissions.
 */
import { feishuChannel } from "./library";
import type { FeishuCard } from "./types";

const ERROR_TEXT = feishuChannel.errorMessage().text;

export type FeishuCardPreview = {
  /** Feed the next model delta; previews are rendered and pushed on a debounce. */
  push(delta: string): void;
  /** Cancel pending previews and wait for the in-flight edit to settle. */
  dispose(): Promise<void>;
};

export type FeishuCardPreviewOptions = {
  /**
   * Minimum ms between edits (default 500). A card entity allows 10 operations
   * per second; message edits are more forgiving, but 500ms still keeps long
   * generations well under the limit.
   */
  interval?: number;
};

/**
 * Stream a card via debounced edits of partial renders. Best-effort: prefixes
 * that don't render (or render the error card) are skipped, unchanged output is
 * skipped and errors are swallowed; the caller's final render replaces it.
 */
export function createCardPreview(
  edit: (card: FeishuCard) => Promise<unknown>,
  render: (source: string) => Promise<{ output: FeishuCard; text: string }>,
  opts: FeishuCardPreviewOptions = {},
): FeishuCardPreview {
  const interval = opts.interval ?? 500;
  let buf = "";
  let lastSent = "";
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();

  const flush = (): Promise<void> => {
    chain = chain.then(async () => {
      const cut = buf.lastIndexOf("\n");
      if (disposed || cut < 0) return;
      try {
        const r = await render(buf.slice(0, cut));
        if (!r.output?.body?.elements?.length || r.text === ERROR_TEXT) return;
        const body = JSON.stringify(r.output);
        if (body === lastSent || disposed) return;
        lastSent = body;
        await edit(r.output);
      } catch {
        // Previews are best-effort; the final render still lands.
      }
    });
    return chain;
  };

  return {
    push(delta: string): void {
      if (disposed || !delta) return;
      buf += delta;
      if (!timer) {
        timer = setTimeout(() => {
          timer = undefined;
          void flush();
        }, interval);
      }
    },
    async dispose(): Promise<void> {
      disposed = true;
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      await chain;
    },
  };
}
