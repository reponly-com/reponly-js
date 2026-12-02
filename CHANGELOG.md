# Changelog

## 0.4.1

- `PublicProjectConfig.screenshots` and `PublicProjectConfig.emoji`: whether the product's message box offers a screenshot button and an emoji picker. `attachments` now also follows the product's setting, not only whether the server can store files. Hide the buttons that are off. With files and screenshots both off, `uploadAttachment` is refused with `code: "forbidden"`.

## 0.4.0

- `captureScreenshot({ exclude, scale, maxBytes })`: a screenshot of what the visitor sees on the page, as a PNG `File` to send with `uploadAttachment`. Drawn from the page's own HTML and CSS: no permission prompt and no dependencies. Leave your chat UI out with `exclude`; anything marked `data-reponly-ignore` (`SCREENSHOT_IGNORE_ATTRIBUTE`) is hidden and password fields are masked. Large pictures fall back to JPEG, then half size, to stay under the 10 MB upload limit.

## 0.3.0

- An online agent's photo on your chat button: `watchAgent(client, { onChange })` hands over the agent to show, following the product's setting, and `null` when nobody fitting is online. `client.getAvailableAgent()` asks once (`POST /api/v1/agent`, with the customer token or `visitorKey`). Who counts as online already follows each agent's working hours and Away status; nothing to do in your UI.
- `PublicProjectConfig.launcher`: the chat button settings. `agent` (`"off"`, `"last_contact"`, `"any_available"`), `onlineDot`, and `greeting` (`enabled`, `text`, `style`, `tail`, `tilted`, `closeButton`, `color`, `delaySeconds`) for a greeting bubble shown to visitors who haven't opened the chat yet.
- `greetingText(greeting, welcomeText)`: the greeting's own text, else the welcome text.
- Types: `LauncherSettings`, `LauncherGreeting`, `LauncherAgentMode`, `GreetingStyle`, `GreetingTail`, `GreetingColor`, `AvailableAgentView`, `AgentAvailabilityView`, `AgentSource`, `AgentWatcher`, `AgentWatchOptions`.

## 0.2.0

- Message formatting, the same as Reponly's widget and inbox: `parseMessage(content)` returns quotes, bullet and numbered lists, code blocks, inline code and links as a tree to render (`Block`, `Inline`). `parseInline` and `linkify` are there for single lines.
- `typedEdit(value, cursor, inputType, data)`: arrows (`->` →, `<-` ←, `<->` ↔) and lists while typing in your composer, never from pasted text or inside code. Lists come from typing only: `• ` items, and numbered items whose `1.` is followed by a no-break space (`NUMBER_MARK`).
- Replies: `replyQuote(content, fileNames)` and `draftWithQuote(draft, quote)` put a short quote of the message at the top of the draft. `plainText(content)` is a one-line preview without the quote or markers.
- `exports` has a `default` entry, so tools that resolve with the `require` condition (Jest, for one) find the package.
- Docs: which files `uploadAttachment` accepts, which files `uploadAttachment` accepts, an `accept` list for your file input, and what the server now refuses (programs and scripts inside zips, Office macros and remote content, PDFs with JavaScript or attached files, CSV formulas that run programs). Refusals throw `ReponlyError` with `code: "validation_failed"`. No code changes.

## 0.1.5

- Package metadata only: a clearer npm description and keywords, and links to the hosted docs and `llms-full.txt`. No code changes.
- Docs: Allowed domains are optional. With none listed, any origin may call; once any is listed, other origins get `403 origin_not_allowed`.

## 0.1.4

- Agents can edit and delete messages they sent. New real-time events: `message.updated` (replace the message with that `id`) and `message.deleted` (`{ conversationId, messageId }`: remove it).
- `MessageView.editedAt`: when an agent last edited the text, or `null`.
- Docs: after a reconnect, refetch the whole conversation and replace your list, so edits and deletions you missed show up.

## 0.1.3

- `watchPresence({ projectKey, baseUrl, visitorKey, onPreview, canShowPreview })`: live visitors for custom UIs. Reports the visitor's page while the tab is visible (every 15 s and on client-side navigation), stops when live visitors are off, and hands over the newest agent reply they haven't read. `previewSeen()` keeps a reply from coming back.
- `getVisitorKey(projectKey, storage?)`: this browser's visitor key, stored under the same name the hosted widget uses. Pass it to `ReponlyClient` as `visitorKey`.
- Types: `PresencePreview`, `PresenceHeartbeatView`.

## 0.1.2

- `sendMessage({ welcomeShown: true })`: tell Reponly your UI showed the welcome text, so it is kept as the conversation's greeting and agents see what the visitor answered.
- `watchTriggers(config.triggers, { projectKey, onShow, canShow })`: show automatic messages with the hosted widget's rules (path, delay, audience, once per visitor, never after the chat was opened). `chatOpened()` returns the trigger to send as `triggerId`. `pickTrigger` is the matching rule on its own.

## 0.1.1

- `CustomerConversationView.customerLastReadSeq`: the newest seq the customer has read on any device, so unread counts agree across browsers.
- `subscribe()` reuses the session from `connect()` / `identify()` instead of opening a second one on every page load.
- Docs: the customer channel's events are `message.created` and `restriction.updated` (never `conversation.updated`); sends are not retried automatically.

## 0.1.0

First public release: `ReponlyClient` (sessions, identify, history, messages, files, contact email, read receipts, real-time events), `ReponlyError`, and the customer API's types.
