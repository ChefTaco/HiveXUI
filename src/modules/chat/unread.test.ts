import { describe, expect, it } from "vitest";
import {
  afterPosted,
  badgeCount,
  cleared,
  readPosted,
  readCounts,
  readStates,
} from "./unread";

const posted = (channelId: string, authorId: string, mentions?: unknown[], props: Record<string, string> = {}) => ({
  post: JSON.stringify({ id: "p", channel_id: channelId, user_id: authorId, props }),
  channel_id: channelId,
  ...(mentions ? { mentions: JSON.stringify(mentions) } : {}),
});

describe("chat read state", () => {
  it("derives unread messages from the channel total and the member's read count", () => {
    expect(
      readStates(
        [
          { id: "a", total_msg_count: 10 },
          { id: "b", total_msg_count: 4 },
        ],
        [
          { channel_id: "a", msg_count: 7, mention_count: 2 },
          { channel_id: "b", msg_count: 4, mention_count: 0 },
          // A channel the list does not show, and a count the server got ahead of.
          { channel_id: "gone", msg_count: 0, mention_count: 1 },
        ],
      ),
    ).toEqual({ a: { unread: 3, mentions: 2 }, b: { unread: 0, mentions: 0 } });
    expect(
      readStates([{ id: "a", total_msg_count: 1 }], [{ channel_id: "a", msg_count: 5, mention_count: -1 }]),
    ).toEqual({ a: { unread: 0, mentions: 0 } });
  });

  it("reads the posted event, ignoring malformed parts", () => {
    expect(readPosted(posted("a", "u", ["me", 3]))).toEqual({
      channelId: "a",
      authorId: "u",
      mentions: ["me"],
      fromWebhook: false,
    });
    expect(readPosted(posted("a", "u"))).toEqual({ channelId: "a", authorId: "u", mentions: [], fromWebhook: false });
    expect(readPosted(posted("a", "u", [], { from_webhook: "true" }))).toMatchObject({ fromWebhook: true });
    expect(readPosted({ post: "{not json", channel_id: "a" })).toBeNull();
    expect(readPosted({ post: JSON.stringify({ channel_id: "a" }) })).toBeNull();
    expect(readPosted({ ...posted("a", "u"), mentions: "{" })).toMatchObject({ mentions: [] });
  });

  it("counts a post elsewhere as unread and a mention of me as a mention", () => {
    let states = afterPosted({}, readPosted(posted("a", "u"))!, "me", "b");
    expect(states).toEqual({ a: { unread: 1, mentions: 0 } });
    states = afterPosted(states, readPosted(posted("a", "u", ["me"]))!, "me", "b");
    expect(states).toEqual({ a: { unread: 2, mentions: 1 } });
    states = afterPosted(states, readPosted(posted("a", "u", ["someone-else"]))!, "me", "b");
    expect(states).toEqual({ a: { unread: 3, mentions: 1 } });
  });

  it("keeps the channel being read, and my own posts, at zero", () => {
    const start = { a: { unread: 2, mentions: 1 } };
    expect(afterPosted(start, readPosted(posted("a", "u", ["me"]))!, "me", "a")).toEqual({
      a: { unread: 0, mentions: 0 },
    });
    expect(afterPosted(start, readPosted(posted("a", "me"))!, "me", "")).toEqual({
      a: { unread: 0, mentions: 0 },
    });
  });

  it("keeps my webhook's posts unread for me, as the server does", () => {
    const hook = readPosted(posted("a", "me", ["me"], { from_webhook: "true" }))!;
    expect(afterPosted({}, hook, "me", "b")).toEqual({ a: { unread: 1, mentions: 1 } });
    expect(afterPosted({ a: { unread: 2, mentions: 0 } }, hook, "me", "a")).toEqual({
      a: { unread: 0, mentions: 0 },
    });
  });

  it("clears without a new object when there is nothing to clear", () => {
    const states = { a: { unread: 0, mentions: 0 } };
    expect(cleared(states, "a")).toBe(states);
    expect(cleared(states, "missing")).toBe(states);
    expect(cleared({ a: { unread: 1, mentions: 0 } }, "a")).toEqual(states);
  });

  it("names the counts for assistive technology", () => {
    expect(readCounts(undefined)).toBe("");
    expect(readCounts({ unread: 0, mentions: 0 })).toBe("");
    expect(readCounts({ unread: 1, mentions: 0 })).toBe("1 unread message");
    expect(readCounts({ unread: 3, mentions: 2 })).toBe("3 unread messages, 2 mentions");
    expect(readCounts({ unread: 0, mentions: 1 })).toBe("1 mention");
    expect(badgeCount(7)).toBe("7");
    expect(badgeCount(120)).toBe("99+");
  });
});
