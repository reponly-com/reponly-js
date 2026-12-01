/**
 * An agent's photo on your chat button: who to show, and only while they're online, following
 * the product's setting (`config.launcher.agent`). The hosted widget does the same.
 *
 *   const chat = new ReponlyClient({ projectKey: "pk_...", baseUrl, visitorKey });
 *   const watcher = watchAgent(chat, {
 *     onChange: (agent) => agent ? showFace(agent.avatarUrl, agent.name) : showChatIcon(),
 *   });
 */
import type { AgentAvailabilityView, AvailableAgentView, LauncherGreeting } from "./types.js";

/** After a failed request: try again, but slower than the normal pace. */
const RETRY_MS = 60_000;

/** What `watchAgent` needs from the client: `ReponlyClient` has it. */
export type AgentSource = { getAvailableAgent(): Promise<AgentAvailabilityView> };

export type AgentWatchOptions = {
  /** The agent to show, or null for your usual icon. Called only when it changes. */
  onChange: (agent: AvailableAgentView | null) => void;
  /** Defaults to `document.visibilityState === "visible"`: hidden tabs don't ask. */
  isVisible?: () => boolean;
};

export type AgentWatcher = {
  /** The agent shown now, or null. */
  current(): AvailableAgentView | null;
  /** Ask now, e.g. after the visitor signed in or the tab became visible without `document`. */
  refresh(): void;
  /** Stop asking. */
  stop(): void;
};

const sameAgent = (a: AvailableAgentView | null, b: AvailableAgentView | null) =>
  a?.name === b?.name && a?.avatarUrl === b?.avatarUrl && a?.talkedBefore === b?.talkedBefore;

const documentVisible = () =>
  typeof document === "undefined" || document.visibilityState === "visible";

/**
 * Asks who to show while the tab is visible, at the pace the server sets (every 30 s), and
 * again when it becomes visible. Stops by itself when the product has the agent photo off.
 */
export function watchAgent(source: AgentSource, options: AgentWatchOptions): AgentWatcher {
  const isVisible = options.isVisible ?? documentVisible;
  let shown: AvailableAgentView | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let latest = 0;

  const show = (agent: AvailableAgentView | null) => {
    if (sameAgent(agent, shown)) return;
    shown = agent;
    options.onChange(agent);
  };

  function stop(): void {
    stopped = true;
    clearTimeout(timer);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", ask);
  }

  function ask(): void {
    clearTimeout(timer);
    if (stopped || !isVisible()) return;
    const run = (latest += 1);
    source.getAvailableAgent().then(
      (view) => {
        if (stopped || run !== latest) return;
        if (view.refreshSeconds <= 0) {
          show(null);
          stop();
          return;
        }
        show(view.agent);
        timer = setTimeout(ask, view.refreshSeconds * 1000);
      },
      () => {
        // Offline or rate limited: keep what's shown and try again later.
        if (!stopped && run === latest) timer = setTimeout(ask, RETRY_MS);
      },
    );
  }

  if (typeof document !== "undefined") document.addEventListener("visibilitychange", ask);
  ask();
  return { current: () => shown, refresh: ask, stop };
}

/**
 * What the greeting bubble says: `config.launcher.greeting.text`, else the welcome text. Empty
 * means no bubble. Show it only to visitors who haven't opened your chat yet.
 */
export const greetingText = (greeting: LauncherGreeting, welcomeText: string): string =>
  greeting.text.trim() || welcomeText.trim();
