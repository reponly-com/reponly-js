# reponly

The JavaScript SDK for [Reponly](https://reponly.com), human-first live chat for founders running more than one product: every website's and app's chat lands in one inbox.

Only need a chat button on your site? You don't need this package: paste the one-line script tag from the [install guide](https://reponly.com/docs/install). Full docs: [reponly.com/docs](https://reponly.com/docs) (for AI agents: [llms-full.txt](https://reponly.com/llms-full.txt)).

This package is for custom UIs: use it to build your own in-app support chat instead of the hosted widget. It handles sessions, token storage, expired-session recovery and real-time messages for you. When a send fails, retry it with the same `clientMessageId` so it is never delivered twice.

- No dependencies. It ships its own small real-time client.
- Works in any browser framework, or with none.
- TypeScript types included.

The hosted Reponly widget runs on this same SDK.

## Before you start

- A custom UI needs the **Pro** plan.
- Add your site's origin to **Allowed domains** in the product's settings, so no other site can use your chat. Once any domain is listed, calls from other origins fail with `403 origin_not_allowed`; origins must match exactly, scheme and port included.
- Copy your **project key** (`pk_...`) and the **base URL** from the product's **Custom UI** tab.

## Install

```sh
npm install reponly
```

## Quick start

```ts
import { ReponlyClient, ReponlyError } from "reponly";

const chat = new ReponlyClient({
  projectKey: "pk_...",
  baseUrl: "https://reponly.com",
});

// Anonymous visitor. The customer token is kept in localStorage, so a returning
// visitor gets the same chat.
await chat.connect();

const config = await chat.getConfig(); // welcome text, availability, askForEmail, attachments, screenshots, emoji

const off = chat.subscribe((event) => {
  if (event.type === "message.created") render(event.message);
  if (event.type === "message.updated") replace(event.message); // an agent edited it
  if (event.type === "message.deleted") remove(event.messageId); // an agent deleted it
  if (event.type === "connection" && event.state === "open") resync(); // after every reconnect
});

try {
  await chat.sendMessage("Hello!"); // sends the current page, language and time zone with it
} catch (error) {
  if (error instanceof ReponlyError && (error.isRateLimited || error.isRestricted)) {
    showNotice(error.message, error.retryAt);
  }
}
```

## Signed-in users

To give a signed-in user the same chat on every device, your backend asks Reponly for an identity token (`POST /api/v1/identify` with your secret key). The **Identify users** tab in Reponly has the exact steps. Pass the token to the SDK:

```ts
await chat.identify(identityToken);

// When your user signs out:
chat.logout();
```

## History

```ts
const conversations = await chat.listConversations();
const messages = await chat.getMessages(conversations[0].id);

// Only messages after a seq, e.g. to page through a long thread:
const newer = await chat.getMessages(conversationId, lastSeenSeq);
```

Agents can edit or delete messages they sent. Live, you get `message.updated` (replace the message with that `id`) and `message.deleted` (remove it). After a reconnect, fetch the whole conversation with `getMessages(id)` and replace your list rather than merging, so edits and deletions you missed show up; keep any of your own messages that are still sending. Show edited messages (`editedAt` set) with a small "edited" next to the time, and don't play a sound or count them as unread again.

Conversations come newest first; messages are ordered by `seq`. Each conversation carries `customerLastReadSeq`, the newest message the customer has read on any device, so you can count unread agent replies without storing anything yourself:

```ts
const unread = messages.filter((m) => m.senderType !== "customer" && m.seq > conversations[0].customerLastReadSeq).length;
```

Agent messages carry `senderName` (their first name) and `senderAvatarUrl` (their current photo, or `null`). Show both next to agent replies, so the visitor sees who they're talking to: use the photo only when it's an `https://` URL, and fall back to the name's initial. Automatic and system messages have neither.

For new agent replies that arrive live (a `message.created` event for a message you don't have yet, not history or a resync), play a short sound, at most once per burst, and give the chat a mute button that's remembered in localStorage. Browsers only allow sound after the visitor has clicked or typed on the page.

## Welcome text and automatic messages

If your chat shows `config.appearance.welcomeText` above the messages, say so when you send. Reponly keeps that text as the conversation's greeting, so the agent sees what the visitor was answering. Without it, the agent's inbox starts at the visitor's first message.

```ts
const welcome = config.appearance.welcomeText;
await chat.sendMessage(text, { welcomeShown: Boolean(welcome) });
```

Both only matter on the message that starts a conversation; sending them on every message is fine.

### Automatic messages (Pro)

`config.triggers` lists the product's automatic messages. The hosted widget shows one after `delaySeconds` on a page whose path contains `pathContains`, to the right `audience` (new or returning visitors), at most once per visitor each, and never again once they've opened the chat. `watchTriggers` applies the same rules for your UI, including client-side navigation:

```ts
import { watchTriggers } from "reponly";

const watcher = watchTriggers(config.triggers, {
  projectKey: "pk_...",
  onShow: (trigger) => showBubble(trigger.message), // e.g. a speech bubble by your chat button
  canShow: () => !chatIsOpen && launcherIsVisible,   // checked when scheduling and when the delay ends
});

// When the visitor opens your chat, from the bubble or any other way:
const trigger = watcher.chatOpened(); // stops the watcher for good
// Show trigger.message at the top of the chat instead of the welcome text, then:
await chat.sendMessage(text, { welcomeShown: true, triggerId: trigger?.id });
```

Only a new conversation takes the trigger as its greeting. If the visitor already has one, show the trigger's text, but there's no need to send `triggerId`. Call `watcher.refresh()` after `canShow()` turns true again, and `watcher.stop()` when your UI unmounts. `pickTrigger(triggers, { path, returning, isShown })` is the matching rule on its own, if you schedule things yourself.

## The chat button: an agent's photo and a greeting

`config.launcher` holds the product's chat button settings (Widget → Chat button in Reponly). The hosted widget uses them, and your UI can too.

**An online agent's photo.** When `config.launcher.agent` isn't `"off"`, put an agent's photo on your chat button while they're online. `watchAgent` asks Reponly who to show, following the product's setting: the agent who last answered this visitor (`"last_contact"`), or that agent else anyone online (`"any_available"`). It only ever hands over someone who is online now, and `null` once they're gone. Online already accounts for each agent's working hours and any Away status they set, so your UI has nothing more to check:

```ts
import { getVisitorKey, ReponlyClient, watchAgent } from "reponly";

const visitorKey = getVisitorKey("pk_...");
const chat = new ReponlyClient({ projectKey: "pk_...", baseUrl: "https://reponly.com", visitorKey });

const agent = watchAgent(chat, {
  onChange: (agent) => {
    if (!agent) return showChatIcon();
    showFace(agent.avatarUrl ?? agent.name[0]); // first name only; avatarUrl may be null
    showOnlineDot(config.launcher.onlineDot);    // a green dot, if the product wants one
  },
});
```

It asks while the tab is visible, every 30 seconds and when the tab becomes visible again, and stops by itself when the photo is off. It sends the customer token once your chat has a session, else the `visitorKey`, so pass `visitorKey` to the client to know who a guest talked to before. `agent.talkedBefore` is true for the agent who answered this visitor before. Call `agent.refresh()` after `identify()`, and `agent.stop()` when your UI unmounts. `chat.getAvailableAgent()` asks once.

**A greeting bubble.** When `config.launcher.greeting.enabled` is true, show `greetingText(config.launcher.greeting, config.appearance.welcomeText)` in a bubble by your chat button after `greeting.delaySeconds`, to visitors who haven't opened your chat yet. Stop showing it once they open the chat or dismiss it. How the hosted widget draws it: `greeting.style` is `"card"` (the agent's photo and first name, else your product's icon and name, beside the text) or `"bubble"` (just the text); `greeting.tail` is `"none"`, `"triangle"` (pointing at the button) or `"thought"` (a larger and a smaller circle, like a thought); `greeting.tilted` turns it a few degrees, rising toward the button's side; `greeting.color` is `"light"` or `"brand"`. With `greeting.closeButton` it has a small ×; once closed, don't greet that visitor again. Otherwise it stays until they open the chat. A reply preview or an automatic message takes its place when one shows.

## Live visitors (Pro)

The hosted widget reports which page each visitor is on, so they appear on the Live page and as "Online now" in the inbox, and agents can message them before they ever open the chat. A custom UI does the same with `watchPresence`. Run it on every page, not only while the chat is open:

```ts
import { getVisitorKey, ReponlyClient, watchPresence } from "reponly";

const visitorKey = getVisitorKey("pk_..."); // this browser's key on your site, kept in localStorage
const chat = new ReponlyClient({ projectKey: "pk_...", baseUrl: "https://reponly.com", visitorKey });

const presence = watchPresence({
  projectKey: "pk_...",
  baseUrl: "https://reponly.com",
  visitorKey,
  onPreview: (reply) => showBubble(reply.senderName, reply.text), // an agent reply they haven't read
  canShowPreview: () => !chatIsOpen && launcherIsVisible,
});

// When the visitor dismisses that bubble or opens your chat:
presence.previewSeen();
```

It reports while the tab is visible, every 15 seconds and on client-side navigation, and stops by itself when live visitors are off for the product (Free plan, switched off, or an origin outside the allowed ones). Pass the same `visitorKey` to `ReponlyClient`: that links the visit to the visitor's chat, and gives them the conversation an agent started from the Live page when they open it. Each reply is handed to `onPreview` once; after `previewSeen()` it doesn't come back on later pages. Call `presence.stop()` when your UI unmounts.

## Files

Upload first, then send the ids. A message can contain only files.

Each product chooses which buttons its message box offers (Widget settings → Message box), and the config says which are on: `attachments` (a file picker, drop and paste), `screenshots` (a camera, below) and `emoji` (an emoji picker). Hide what's off. File storage not set up on the server turns `attachments` and `screenshots` off too. With both off, `uploadAttachment` is refused with `code: "forbidden"`.

```ts
if (config.attachments) {
  const file = await chat.uploadAttachment(input.files[0]); // up to 10 MB
  await chat.sendMessage("", { attachmentIds: [file.id] }); // up to 5 per message
}
```

Accepted: images (PNG, JPEG, GIF, WebP, HEIC), SVG, PDF, text files (`.txt`, `.csv`, `.log`, `.json`, `.md`), Word, Excel and PowerPoint (`.docx`, `.xlsx`, `.pptx`), zip archives and videos (MP4, MOV, WebM). Limit the picker to them:

```html
<input type="file" multiple accept=".png,.jpg,.jpeg,.gif,.webp,.heic,.heif,.svg,.pdf,.txt,.csv,.log,.json,.md,.docx,.xlsx,.pptx,.zip,.mp4,.m4v,.mov,.webm" />
```

### Screenshots of the page

`captureScreenshot()` takes a picture of what the visitor sees on the page, so they can show the problem instead of describing it. It draws the page from its own HTML and CSS: no permission prompt, nothing to install, and it works on phones. Upload the file like any other:

```ts
import { captureScreenshot } from "reponly";

screenshotButton.hidden = !config.screenshots;
screenshotButton.onclick = async () => {
  const shot = await captureScreenshot({ exclude: [chatRoot] }); // a PNG File of the visible page
  const file = await chat.uploadAttachment(shot);
  pendingAttachmentIds.push(file.id); // show it in your composer, send with the next message
};
```

- `exclude`: elements or CSS selectors to leave out, such as your chat UI. They keep their space. Put `data-reponly-ignore` on anything else a screenshot must never show (account numbers, say); password fields are always masked.
- `scale`: image pixels per CSS pixel. Defaults to the screen's, at most 2.
- `maxBytes`: a PNG over this is saved as JPEG, then at half size. Defaults to 10 MB, the upload limit.

It captures the visible part of the page, with fixed and sticky elements, scrolled lists and typed form values where they are on screen. Fonts and images are copied into the picture, so other sites' images that don't allow CORS come out empty, as do iframes and the shadow content of web components. It rejects with an `Error` (a message you can show) when the browser can't draw the page, for example when the page's Content Security Policy blocks `data:` images. Call it from your own page, not from inside an iframe: the code can only see the document it runs in.

The server reads each file's contents, not its name. It refuses HTML, programs and scripts, and files that carry them: zips with programs, scripts, other archive formats or a password; Office files with macros, embedded programs or content loaded from the internet; PDFs with JavaScript or attached files; CSVs with formulas that run programs. A refused upload throws a `ReponlyError` with `code: "validation_failed"` and a message you can show as is.

Show images (`kind: "image"`) inline, and open them and videos in a viewer on your page. Show other files as download links: they are served as downloads, so a plain link (no `target="_blank"`) saves them.

## Message formatting

Messages are plain text with a small Markdown subset, the same one Reponly's own widget shows: `> ` quotes, `• ` bullet lists, numbered lists, ``` code blocks and `inline code`, plus links. `parseMessage` turns a message into a tree for you to render; it adds no dependencies.

```ts
import { parseMessage, type Block, type Inline } from "reponly";

function renderInline(inline: Inline): Node {
  if (inline.type === "code") return el("code", inline.text);
  if (inline.type === "link") {
    const a = el("a", inline.text);
    a.href = inline.href; // only http(s) and mailto links come out
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  return document.createTextNode(inline.text);
}

function renderBlock(block: Block): Node {
  if (block.type === "paragraph") return el("p", ...block.inlines.map(renderInline));
  if (block.type === "code") return el("pre", el("code", block.text));
  if (block.type === "quote") return el("blockquote", ...block.blocks.map(renderBlock));
  const list = el(block.ordered ? "ol" : "ul", ...block.items.map((item) => el("li", ...item.map(renderBlock))));
  if (block.ordered && block.start !== 1) list.setAttribute("start", String(block.start));
  return list;
}

bubble.replaceChildren(...parseMessage(message.content).map(renderBlock));
// el(tag, ...children) creates the element and appends strings as text nodes.
```

Render text as text (text nodes, or JSX), never as HTML. Keep `white-space: pre-wrap` on paragraphs so line breaks show.

**Lists come from typing.** A pasted `- ` or `1. ` stays plain text. In your composer, call `typedEdit` from the textarea's `input` event: it turns `* ` and `- ` at the start of a line into `• `, marks a typed `1. ` (its space becomes a no-break space, which is what makes a numbered item), continues a list on Enter, and turns `->`, `<-`, `<->` into →, ←, ↔. Pasted text, and text inside code, is left alone.

```ts
import { typedEdit } from "reponly";

textarea.addEventListener("input", (event) => {
  const { inputType, data } = event as InputEvent;
  const edit = typedEdit(textarea.value, textarea.selectionStart, inputType, data);
  if (!edit) return;
  textarea.value = edit.value;
  textarea.setSelectionRange(edit.cursor, edit.cursor);
});
```

In React, do the same in `onChange` with `event.nativeEvent`, and restore the cursor in a layout effect after the state update.

**Replies** quote what they answer. Offer Reply on each message and put the quote at the top of the draft:

```ts
import { draftWithQuote, replyQuote } from "reponly";

const quote = replyQuote(message.content, message.attachments.map((file) => file.name));
textarea.value = draftWithQuote(textarea.value, quote); // "> …", a blank line, then the draft
```

`plainText(content)` gives one line of a message without its quote or markers, for previews and notifications.

## Email fallback and read receipts

```ts
// Guests: after their first message, offer to email them the answer.
await chat.setContactEmail("maya@example.com");

// While your chat is visible, report what was read. Replies the customer
// already saw aren't emailed.
await chat.markRead(conversationId, lastSeq);
```

Check `config.askForEmail`:

- `"after_first_message"`: ask after the first message.
- `"before_first_message"`: ask first, and pass the address as `contactEmail` to `sendMessage`. Do the same when `config.paused` is true.
- `"never"`: don't ask.

## Errors

Every failed call throws a `ReponlyError` with `code`, `message`, `status` and `retryAt`. `message` is written to be shown to the user.

| Check | When |
| --- | --- |
| `isRateLimited` | Too many messages. `retryAt` says when the customer can send again. |
| `isRestricted` | The customer is blocked, either temporarily (`retryAt`) or permanently. |
| `isEmailRequired` | The product needs the customer's email first. |
| `isNetworkError` | The request didn't reach the server. Retry with the same `clientMessageId`. |

`sendMessage` creates a `clientMessageId` for you. Generate one yourself with `createClientMessageId()` and pass it in when you retry, so a retry never sends the same message twice.

## API

| Method | Description |
| --- | --- |
| `new ReponlyClient({ projectKey, baseUrl?, storage?, visitorKey? })` | `baseUrl` defaults to the current origin. `storage` defaults to localStorage, with an in-memory fallback. `visitorKey`: from `getVisitorKey`, for live visitors. |
| `getConfig()` | The product's public settings (cached). |
| `connect(identityToken?)` | Starts or resumes the session. |
| `identify(identityToken)` / `logout()` | Sign a user in or out. |
| `getStatus()` | Any restriction or cooldown on this customer. |
| `listConversations()` / `getMessages(id, afterSeq?)` | History, newest conversation first. |
| `sendMessage(content, options?)` | Options: `conversationId`, `clientMessageId`, `attachmentIds`, `contactEmail`, `context`, `welcomeShown`, `triggerId`. |
| `uploadAttachment(file, name?)` | Upload one file and get back an `AttachmentView`. |
| `captureScreenshot(options?)` | A PNG `File` of the visible page (your chat left out with `exclude`), ready for `uploadAttachment`. |
| `setContactEmail(email)` | The address replies are emailed to. |
| `markRead(conversationId, seq)` | Read receipt. |
| `watchTriggers(triggers, options)` | Shows automatic messages with the hosted widget's rules. Returns `{ chatOpened, refresh, stop }`. |
| `getAvailableAgent()` | The online agent to show on your chat button, or `agent: null`. |
| `watchAgent(client, { onChange, isVisible? })` | Keeps your chat button's agent photo current. Returns `{ current, refresh, stop }`. |
| `greetingText(greeting, welcomeText)` | The greeting bubble's text: its own, else the welcome text. |
| `getVisitorKey(projectKey, storage?)` | This browser's visitor key on your site, created once. |
| `watchPresence(options)` | Reports the visitor's page for live visitors and hands over unread agent replies. Returns `{ visitorKey, previewSeen, refresh, stop }`. |
| `subscribe(handler)` | Real-time events: `message.created`, `message.updated`, `message.deleted`, `restriction.updated` and `connection` (`open` after every (re)subscribe: refetch then). Reuses the session from `connect()`. Returns an unsubscribe function. |
| `parseMessage(content)` | A message as blocks (paragraphs, quotes, lists, code) with inline code and links. See Message formatting. |
| `typedEdit(value, cursor, inputType, data)` | What typing turns into in your composer (arrows, lists), or `null`. |
| `replyQuote(content, fileNames?)` / `draftWithQuote(draft, quote)` | Start a reply that quotes a message. |
| `plainText(content)` | One line of a message, for previews. |

## License

MIT
