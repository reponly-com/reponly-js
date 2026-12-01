import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { greetingText, watchAgent, type AgentSource } from "./agent.js";
import { ReponlyClient, type TokenStorage } from "./index.js";
import type { AgentAvailabilityView } from "./types.js";

const ana = { name: "Ana", avatarUrl: "https://cdn.example.com/ana.png", talkedBefore: true };
const hayk = { name: "Hayk", avatarUrl: null, talkedBefore: false };

/** A source that answers from a queue, repeating the last answer. */
function source(...answers: (AgentAvailabilityView | Error)[]) {
  const calls = { count: 0 };
  const getAvailableAgent = vi.fn(async () => {
    const answer = answers[Math.min(calls.count, answers.length - 1)];
    calls.count += 1;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { getAvailableAgent, calls } satisfies AgentSource & { calls: { count: number } };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("watchAgent", () => {
  it("shows the online agent and asks again at the server's pace", async () => {
    const src = source({ agent: ana, refreshSeconds: 30 }, { agent: hayk, refreshSeconds: 30 });
    const onChange = vi.fn();
    const watcher = watchAgent(src, { onChange, isVisible: () => true });
    await flush();
    expect(onChange).toHaveBeenLastCalledWith(ana);
    expect(watcher.current()).toEqual(ana);

    await vi.advanceTimersByTimeAsync(29_000);
    expect(src.calls.count).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onChange).toHaveBeenLastCalledWith(hayk);
    watcher.stop();
  });

  it("calls onChange only when the agent changes", async () => {
    const src = source({ agent: ana, refreshSeconds: 30 });
    const onChange = vi.fn();
    const watcher = watchAgent(src, { onChange, isVisible: () => true });
    await vi.advanceTimersByTimeAsync(95_000);
    expect(src.calls.count).toBe(4);
    expect(onChange).toHaveBeenCalledTimes(1);
    watcher.stop();
  });

  it("goes back to the icon when the agent leaves", async () => {
    const src = source({ agent: ana, refreshSeconds: 30 }, { agent: null, refreshSeconds: 30 });
    const onChange = vi.fn();
    const watcher = watchAgent(src, { onChange, isVisible: () => true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onChange.mock.calls).toEqual([[ana], [null]]);
    watcher.stop();
  });

  it("stops for good when the product has the agent photo off", async () => {
    const src = source({ agent: null, refreshSeconds: 0 });
    const onChange = vi.fn();
    const watcher = watchAgent(src, { onChange, isVisible: () => true });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(src.calls.count).toBe(1);
    expect(onChange).not.toHaveBeenCalled();
    watcher.refresh();
    expect(src.calls.count).toBe(1);
  });

  it("keeps the agent through a failed request and tries again a minute later", async () => {
    const src = source(
      { agent: ana, refreshSeconds: 30 },
      new Error("offline"),
      { agent: ana, refreshSeconds: 30 },
    );
    const onChange = vi.fn();
    const watcher = watchAgent(src, { onChange, isVisible: () => true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(src.calls.count).toBe(2);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(src.calls.count).toBe(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(src.calls.count).toBe(3);
    expect(onChange).toHaveBeenCalledTimes(1);
    watcher.stop();
  });

  it("doesn't ask from a hidden tab until refreshed", async () => {
    let visible = false;
    const src = source({ agent: ana, refreshSeconds: 30 });
    const watcher = watchAgent(src, { onChange: vi.fn(), isVisible: () => visible });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(src.calls.count).toBe(0);
    visible = true;
    watcher.refresh();
    await flush();
    expect(src.calls.count).toBe(1);
    watcher.stop();
  });
});

describe("greetingText", () => {
  const greeting = {
    enabled: true,
    text: "",
    style: "bubble" as const,
    tail: "triangle" as const,
    tilted: false,
    closeButton: true,
    color: "light" as const,
    delaySeconds: 3,
  };
  it("uses its own text, else the welcome text", () => {
    expect(greetingText({ ...greeting, text: "  Hey! " }, "Hi there")).toBe("Hey!");
    expect(greetingText(greeting, " Hi there ")).toBe("Hi there");
    expect(greetingText(greeting, "")).toBe("");
  });
});

describe("ReponlyClient.getAvailableAgent", () => {
  it("sends the visitor key and the customer token, without starting a session", async () => {
    const map = new Map([["reponly:pk_test:token", "tok-1"]]);
    const storage: TokenStorage = {
      get: (k) => map.get(k) ?? null,
      set: (k, v) => void map.set(k, v),
      remove: (k) => void map.delete(k),
    };
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(
          JSON.stringify({ success: true, data: { agent: ana, refreshSeconds: 30 }, error: null }),
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new ReponlyClient({
      projectKey: "pk_test",
      baseUrl: "http://x",
      storage,
      visitorKey: "visitorKey_0123456789abcd",
    });
    expect(await client.getAvailableAgent()).toEqual({ agent: ana, refreshSeconds: 30 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://x/api/v1/agent");
    expect(JSON.parse(String(init.body))).toEqual({
      projectKey: "pk_test",
      visitorKey: "visitorKey_0123456789abcd",
    });
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer tok-1");
  });
});
