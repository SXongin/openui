---
"@openuidev/channels": minor
---

Add `@openuidev/channels/feishu`: renders OpenUI Lang as Feishu (Lark) card JSON 2.0 messages. Cards use native tables and charts, inline forms, and `behaviors` callbacks; `decodeCardAction` normalizes `card.action.trigger` payloads (including form submits that omit the button value) into the engine's interaction shape. `createCardPreview` streams partial cards through the host's edit function, and the host can update the card in place after each interaction.
