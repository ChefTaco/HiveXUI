import type {
  MattermostChannel,
  MattermostChannelMember,
} from "../../../contracts/chattermost.generated";

/** What the signed-in member has not read in one channel. */
export type ReadState = { unread: number; mentions: number };
/** Read state by channel ID. */
export type ReadStates = Record<string, ReadState>;

/** The client-config value of a ChatterMost that keeps per-member unread and mention counts. */
export const COUNTED_READ_STATE = "mentions-v1";

const count = (value: number) =>
  Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

/** Unread messages are the channel's message total minus what the member has read. */
export function readStates(
  channels: Pick<MattermostChannel, "id" | "total_msg_count">[],
  members: Pick<MattermostChannelMember, "channel_id" | "msg_count" | "mention_count">[],
): ReadStates {
  const totals = new Map(channels.map((value) => [value.id, value.total_msg_count]));
  const states: ReadStates = {};
  for (const member of members) {
    const total = totals.get(member.channel_id);
    if (total === undefined) continue;
    states[member.channel_id] = {
      unread: count(total - member.msg_count),
      mentions: count(member.mention_count),
    };
  }
  return states;
}

/** The channel read to its end; the same object when there was nothing to clear. */
export function cleared(states: ReadStates, channelId: string): ReadStates {
  const state = states[channelId];
  if (!state || (!state.unread && !state.mentions)) return states;
  return { ...states, [channelId]: { unread: 0, mentions: 0 } };
}

export type PostedRead = {
  channelId: string;
  authorId: string;
  mentions: string[];
  /** A webhook post is authored as its owner but stays unread for them, as on the server. */
  fromWebhook: boolean;
};
const text = (value: unknown) => (typeof value === "string" ? value : "");
function parsed(value: unknown): unknown {
  try {
    return JSON.parse(text(value));
  } catch {
    return null;
  }
}
/** The parts of a `posted` WebSocket event that move read state; null when it is malformed. */
export function readPosted(data: Record<string, unknown>): PostedRead | null {
  const post = parsed(data.post);
  if (!post || typeof post !== "object") return null;
  const { channel_id, user_id, props } = post as Record<string, unknown>;
  const channelId = text(channel_id) || text(data.channel_id);
  const authorId = text(user_id);
  if (!channelId || !authorId) return null;
  const mentions = parsed(data.mentions);
  return {
    channelId,
    authorId,
    fromWebhook:
      !!props && typeof props === "object" && (props as Record<string, unknown>).from_webhook === "true",
    mentions: Array.isArray(mentions)
      ? mentions.filter((id): id is string => typeof id === "string")
      : [],
  };
}

/**
 * Read state after a new post, following the server: the author has read their own post (not
 * their webhook's) and a channel the member is looking at stays read; anywhere else it is one more unread message, and a
 * mention when the event names this member.
 */
export function afterPosted(
  states: ReadStates,
  posted: PostedRead,
  meId: string,
  viewingChannelId: string,
): ReadStates {
  if ((posted.authorId === meId && !posted.fromWebhook) || posted.channelId === viewingChannelId)
    return cleared(states, posted.channelId);
  const state = states[posted.channelId] ?? { unread: 0, mentions: 0 };
  return {
    ...states,
    [posted.channelId]: {
      unread: state.unread + 1,
      mentions: state.mentions + (posted.mentions.includes(meId) ? 1 : 0),
    },
  };
}

const plural = (value: number, one: string, many: string) =>
  value + " " + (value === 1 ? one : many);
/** The counts as words for assistive technology, such as "3 unread messages, 1 mention"; "" when none. */
export function readCounts(state: ReadState | undefined): string {
  if (!state) return "";
  return [
    ...(state.unread ? [plural(state.unread, "unread message", "unread messages")] : []),
    ...(state.mentions ? [plural(state.mentions, "mention", "mentions")] : []),
  ].join(", ");
}
export const badgeCount = (value: number) => (value > 99 ? "99+" : String(value));
