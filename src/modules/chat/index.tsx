import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useReducer,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { ArrowDown } from "lucide-react";
import type {
  BrowserClientConfig,
  MattermostChannel,
  MattermostChannelMember,
  MattermostCommandResponse,
  MattermostPost,
  MattermostPostList,
  MattermostTeam,
  MattermostUser,
  MattermostFileInfo,
  MattermostReaction,
  MattermostCommand,
} from "../../../contracts/chattermost.generated";
import { productPrefix } from "../../lib/transport";
import { HiveApiError } from "../../lib/api-error";
import { productEnabled } from "../../lib/runtime";
import { chat, chatResource, json, reactionPath, safeId } from "./api";
import { createReconnector } from "./reconnect";
import ChatAdministration from "./admin";
import {
  attachmentDrafts,
  clipboardAttachments,
  ChatAttachmentUploads,
} from "@lib/chat-compose";
import {
  ChatViewRequests,
  readChatLocation,
  writeChatLocation,
} from "./location";
import {
  BrowseChannels,
  ChannelTools,
  ChatProfile,
  NewConversation,
  ConversationFiles,
} from "./conversation-controls";
import {
  CommandPalette,
  EmojiPicker,
  commandOptionId,
} from "./composer-tools";
import {
  commandSuggestions,
  completeCommand,
  enterCompletes,
  insertAtCaret,
} from "@lib/chat-compose";
import {
  LATEST_THRESHOLD_PX,
  REPLY_WINDOW_MS,
  TYPING_WINDOW_MS,
  botName,
  botTargets,
  dismissOnboarding,
  distanceFromLatest,
  postedBy,
  postsOldestFirst,
  readSocketEvent,
  respondingLabel,
  settleIndicators,
  showsOnboarding,
  typingBot,
  webhookIdentity,
  withIndicator,
  withoutIndicator,
  type BotIndicator,
} from "./conversation-state";
import {
  COUNTED_READ_STATE,
  afterPosted,
  badgeCount,
  cleared,
  readPosted,
  readCounts,
  readStates,
  type ReadStates,
} from "./unread";
import "./chat.css";
import { Button, Badge, EmptyState, useConfirm } from "@ui";
import { describeApiError } from '@lib/api-error';

/** Backoff before asking again for the chat client config. */
const CONFIG_RETRIES_MS = [2000, 8000, 30000];
const VIEW_RETRY_MS = 2000;

const standardEmoji: Record<string, string> = {
  thumbsup: "👍",
  heart: "♥",
  tada: "🎉",
  eyes: "👀",
};

export default function ChatModule() {
  if (!productEnabled("chattermost"))
    return (
      <EmptyState
        framed
        title="ChatterMost is not configured"
        message="Connect the chat service to open channels and conversations."
      />
    );
  return <ConnectedChat />;
}
function ConnectedChat() {
  const initial = useRef(readChatLocation(location.search));
  const [confirmAction, confirmDialog] = useConfirm();
  const [me, setMe] = useState<MattermostUser | null>(null);
  const [teams, setTeams] = useState<MattermostTeam[]>([]);
  const [team, setTeam] = useState(initial.current.team);
  const [channels, setChannels] = useState<MattermostChannel[]>([]);
  const [channel, setChannel] = useState(initial.current.channel);
  const [users, setUsers] = useState<MattermostUser[]>([]);
  const [posts, setPosts] = useState<MattermostPost[]>([]);
  const [thread, setThread] = useState(initial.current.thread);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [attachments, updateAttachments] = useReducer(attachmentDrafts, {});
  const uploadedAttachments = useRef(new ChatAttachmentUploads());
  const sending = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<MattermostPost[] | null>(null);
  const [person, setPerson] = useState("");
  const active = useRef("");
  active.current = channel + ":" + thread;
  const requests = useRef(new ChatViewRequests());
  const [more, setMore] = useState(false);
  const postList = useRef<HTMLOListElement>(null);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  // Stay on the newest message unless the reader has scrolled away from it.
  const followLatest = useRef(true);
  const beforeEarlier = useRef<{ height: number; top: number } | null>(null);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  function navigate(nextChannel: string, nextThread = "", nextTeam = team) {
    requests.current.invalidate();
    followLatest.current = true;
    setPosts([]);
    setResults(null);
    setChannel(nextChannel);
    setThread(nextThread);
    setTeam(nextTeam);
    history.pushState(
      null,
      "",
      writeChatLocation(new URL(location.href), {
        team: nextTeam,
        channel: nextChannel,
        thread: nextThread,
      }),
    );
  }
  useEffect(() => {
    const restore = () => {
      const next = readChatLocation(location.search);
      requests.current.invalidate();
      followLatest.current = true;
      setTeam(next.team);
      setChannel(next.channel);
      setThread(next.thread);
      setPosts([]);
      setResults(null);
    };
    window.addEventListener("popstate", restore);
    return () => {
      requests.current.invalidate();
      window.removeEventListener("popstate", restore);
    };
  }, []);
  const composerKey = channel + ":" + thread;
  const [files, setFiles] = useState<Record<string, MattermostFileInfo>>({});
  const [reactions, setReactions] = useState<
    Record<string, MattermostReaction[]>
  >({});
  const [emoji, setEmoji] = useState<{ name: string; emoji: string }[]>([]);
  const [commands, setCommands] = useState<MattermostCommand[]>([]);
  const [paletteHidden, setPaletteHidden] = useState(false),
    [paletteIndex, setPaletteIndex] = useState(0);
  const [members, setMembers] = useState<MattermostChannelMember[]>([]),
    [membersRevision, setMembersRevision] = useState(0);
  const [indicators, setIndicators] = useState<BotIndicator[]>([]);
  const [welcome, setWelcome] = useState(false);
  // Unread and mention badges, shown only when the server keeps per-member counts.
  const [countsRead, setCountsRead] = useState(false);
  const [readState, setReadState] = useState<ReadStates>({}),
    [readRevision, setReadRevision] = useState(0);
  // A read mark waiting to be sent for a burst of messages in the open channel.
  const pendingView = useRef<{ channelId: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const viewed = useRef("");
  viewed.current = channel;
  const refresh = useCallback(async () => {
    if (!channel) return;
    const captured = channel + ":" + thread,
      sequence = requests.current.begin();
    const data = await chat<MattermostPostList>(
      thread
        ? `/posts/${safeId(thread)}/thread`
        : `/channels/${safeId(channel)}/posts`,
    );
    if (active.current !== captured || !requests.current.current(sequence))
      return;
    const incoming = postsOldestFirst(data);
    if (incoming.some((post) => post.channel_id !== channel))
      throw new Error("This thread belongs to another channel");
    setMore(!thread && incoming.length === 60);
    setPosts((previous) => {
      const oldest = incoming[0]?.create_at ?? Infinity;
      return thread || !incoming.length
        ? incoming
        : [
            ...previous.filter(
              (post) =>
                post.channel_id === channel &&
                post.create_at < oldest &&
                !data.posts[post.id],
            ),
            ...incoming,
          ];
    });
  }, [channel, thread]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    let current = true;
    void Promise.all([
      chat<MattermostUser>("/users/me"),
      chat<MattermostTeam[]>("/users/me/teams"),
      chat<MattermostUser[]>("/users/search", json({ term: "" })),
    ])
      .then(([user, available, people]) => {
        if (!current) return;
        setMe(user);
        setWelcome(showsOnboarding(user, Date.now(), () => localStorage));
        setTeams(available);
        setUsers(people);
        setTeam((previous) =>
          available.some((value) => value.id === previous)
            ? previous
            : (available[0]?.id ?? ""),
        );
      })
      .catch((reason) => {
        if (current)
          setError(
            describeApiError(reason, "Chat is unavailable"),
          );
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A request that fails is asked again with backoff, so one bad moment does not hide badges.
    const load = (attempt: number) => {
      void chat<BrowserClientConfig>("/config/client?format=old")
        .then((config) => {
          if (current) setCountsRead(config.ChannelReadState === COUNTED_READ_STATE);
        })
        .catch(() => {
          if (current && attempt < CONFIG_RETRIES_MS.length)
            timer = setTimeout(() => load(attempt + 1), CONFIG_RETRIES_MS[attempt]);
        });
    };
    load(0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, []);
  const meId = me?.id ?? "";
  useEffect(() => {
    if (!countsRead || !meId || !team) {
      setReadState({});
      return;
    }
    let current = true;
    void Promise.all([
      chat<MattermostChannel[]>(`/users/me/teams/${safeId(team)}/channels`),
      chat<MattermostChannelMember[]>(
        `/users/me/teams/${safeId(team)}/channels/members`,
      ),
    ])
      .then(([available, read]) => {
        if (!current) return;
        const states = readStates(available, read);
        // The conversation on screen is being read.
        setReadState(
          document.visibilityState === "visible" && viewed.current
            ? cleared(states, viewed.current)
            : states,
        );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [countsRead, meId, team, readRevision]);
  /** Marks a channel read here and on the server, so other clients clear it too. */
  const markViewed = useRef<(channelId: string) => void>(() => undefined);
  markViewed.current = (channelId) => {
    if (!meId || !channelId) return;
    setReadState((states) => cleared(states, channelId));
    const view = () =>
      chat("/channels/members/" + safeId(meId) + "/view", json({ channel_id: channelId }));
    // One retry after a pause (a 429 or a blip); if that fails too, read the server's counts again
    // rather than show a channel as read that the server still counts.
    void view()
      .catch(
        () =>
          new Promise((resolve, reject) =>
            setTimeout(() => void view().then(resolve, reject), VIEW_RETRY_MS),
          ),
      )
      .catch(() => setReadRevision((value) => value + 1));
  };
  /** Sends a pending read mark now instead of dropping it. */
  const flushView = useRef(() => {
    const pending = pendingView.current;
    if (!pending) return;
    pendingView.current = null;
    clearTimeout(pending.timer);
    markViewed.current(pending.channelId);
  });
  useEffect(() => {
    if (!meId || !channel) return;
    const view = () => {
      if (document.visibilityState === "visible") markViewed.current(channel);
    };
    view();
    document.addEventListener("visibilitychange", view);
    return () => {
      document.removeEventListener("visibilitychange", view);
      // Leaving the channel (or the page) sends a read mark still waiting for its burst to end.
      flushView.current();
    };
  }, [meId, channel]);
  useEffect(() => {
    let current = true;
    void chat<MattermostCommand[]>("/commands?team_id=" + safeId(team))
      .then((values) => {
        if (current) setCommands(values);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [team]);
  useEffect(() => {
    let current = true;
    void chat<{ name: string; emoji: string }[]>("/emoji")
      .then((values) => {
        if (current) setEmoji(values);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    setMembers([]);
    if (!channel) return;
    let current = true;
    void chat<MattermostChannelMember[]>(
      "/channels/" + safeId(channel) + "/members",
    )
      .then((values) => {
        if (current) setMembers(values);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [channel, membersRevision]);
  useEffect(() => {
    setIndicators((list) => settleIndicators(list, posts, Date.now()));
  }, [posts]);
  useEffect(() => {
    if (!indicators.length) return;
    const next = Math.min(...indicators.map((item) => item.expiresAt));
    const timer = setTimeout(
      () => setIndicators((list) => settleIndicators(list, [], Date.now())),
      Math.max(0, next - Date.now()) + 50,
    );
    return () => clearTimeout(timer);
  }, [indicators]);
  // Realtime events end an indicator; without a socket, poll for the reply instead.
  const waitingHere = indicators.some((item) => item.channelId === channel);
  useEffect(() => {
    if (!waitingHere || online) return;
    const timer = setInterval(() => {
      void refreshRef.current().catch(() => undefined);
    }, 1800);
    return () => clearInterval(timer);
  }, [waitingHere, online]);
  useEffect(() => {
    if (!me) return;
    let current = true;
    void chat<MattermostChannel[]>(
      team ? `/users/me/teams/${safeId(team)}/channels` : "/users/me/channels",
    )
      .then((available) => {
        if (!current) return;
        setChannels(available);
        if (!available.some((item) => item.id === channel)) {
          const next = available[0]?.id ?? "";
          setChannel(next);
          setThread("");
          setPosts([]);
          history.replaceState(
            null,
            "",
            writeChatLocation(new URL(location.href), {
              team,
              channel: next,
              thread: "",
            }),
          );
        }
      })
      .catch((reason) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason.message
              : "Channels are unavailable",
          );
      });
    return () => {
      current = false;
    };
  }, [team, me, channel]);
  useEffect(() => {
    let current = true;
    setError("");
    void refresh().catch((reason) => {
      if (current)
        setError(
          describeApiError(reason, "Messages are unavailable"),
        );
    });
    return () => {
      current = false;
    };
  }, [refresh]);
  useEffect(() => {
    let current = true;
    const missing = [
      ...new Set((results ?? posts).flatMap((post) => post.file_ids)),
    ].filter((id) => !files[id]);
    void Promise.allSettled(
      missing.map(
        async (id) =>
          [
            id,
            await chat<MattermostFileInfo>("/files/" + safeId(id) + "/info"),
          ] as const,
      ),
    ).then((values) => {
      if (current)
        setFiles((old) => ({
          ...old,
          ...Object.fromEntries(
            values.flatMap((value) =>
              value.status === "fulfilled" ? [value.value] : [],
            ),
          ),
        }));
    });
    const ids = (results ?? posts).map((post) => post.id);
    if (ids.length)
      void chat<Record<string, MattermostReaction[]>>(
        "/posts/ids/reactions",
        json(ids),
      )
        .then((values) => {
          if (current) setReactions(values);
        })
        .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [posts, results]);
  async function earlier() {
    if (!channel || thread || !posts.length || busy) return;
    const captured = active.current;
    setBusy(true);
    try {
      const data = await chat<MattermostPostList>(
        "/channels/" +
          safeId(channel) +
          "/posts?per_page=60&before=" +
          safeId(posts[0]!.id),
      );
      if (active.current !== captured) return;
      const list = postList.current;
      if (list)
        beforeEarlier.current = {
          height: list.scrollHeight,
          top: list.scrollTop,
        };
      const older = postsOldestFirst(data);
      setMore(older.length === 60);
      setPosts((old) => [
        ...older.filter((post) => !old.some((value) => value.id === post.id)),
        ...old,
      ]);
    } catch (reason) {
      if (active.current === captured)
        setError(
          reason instanceof Error
            ? reason.message
            : "Earlier messages are unavailable",
        );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!me) return;
    const timer = setInterval(() => {
      // Only a refusal means the chat session is gone. A request that did not get through
      // (a sleeping laptop, a restart) is asked again on the next tick.
      void chat("/users/me").catch((reason: unknown) => {
        if (HiveApiError.is(reason) && (reason.status === 401 || reason.status === 403))
          setError("Sign in again to continue this conversation");
      });
    }, 60000);
    return () => clearInterval(timer);
  }, [me]);
  useEffect(() => {
    if (!me) return;
    let stopped = false;
    let socket: WebSocket | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let reopened = false;
    const reconnect = createReconnector({
      // A read through the chat API mints a new chat session first when the current one is near expiry.
      prepare: () => chat("/users/me"),
      connect: () => {
        // Renewing the session may already have reconnected (chat-session-refreshed).
        if (socket && socket.readyState !== WebSocket.CLOSED && socket.readyState !== WebSocket.CLOSING) return;
        connect();
      },
      onRefused: () => setError("Sign in again to continue this conversation"),
    });
    const connect = () => {
      if (stopped) return;
      const old = socket;
      socket = null;
      old?.close();
      const url = new URL(
        (productPrefix("chattermost") ?? "/api/chat") + "/api/v4/websocket",
        location.origin,
      );
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const next = new WebSocket(url);
      socket = next;
      next.onopen = () => {
        reconnect.opened();
        setOnline(true);
        // Events missed while disconnected are not replayed: read the counts again.
        if (reopened) setReadRevision((value) => value + 1);
        reopened = true;
      };
      next.onmessage = (message) => {
        if (socketEvent.current(message.data)) return;
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          void refreshRef
            .current()
            .catch(() => setError("Messages could not refresh"));
        }, 120);
      };
      next.onclose = () => {
        if (socket !== next || stopped) return;
        setOnline(false);
        reconnect.closed();
      };
    };
    connect();
    window.addEventListener("chat-session-refreshed", connect);
    return () => {
      stopped = true;
      socket?.close();
      reconnect.stop();
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener("chat-session-refreshed", connect);
    };
  }, [me]);
  /** Returns true when the event needs no conversation refresh. */
  const socketEvent = useRef<(raw: unknown) => boolean>(() => false);
  socketEvent.current = (raw) => {
    const message = readSocketEvent(raw);
    if (!message) return false;
    if (message.event === "typing") {
      const typing = typingBot(message.data);
      const known = byUser[typing.userId];
      if (
        typing.channelId &&
        typing.userId &&
        typing.userId !== me?.id &&
        (typing.isBot || known?.is_bot)
      ) {
        const now = Date.now();
        setIndicators((list) =>
          withIndicator(list, {
            channelId: typing.channelId,
            userId: typing.userId,
            name: known ? botName(known) : typing.name,
            startedAt: now,
            expiresAt: now + TYPING_WINDOW_MS,
          }),
        );
      }
      return true;
    }
    if (message.event === "posted") {
      const author = postedBy(message.data);
      if (author)
        setIndicators((list) =>
          withoutIndicator(list, author.channelId, author.userId),
        );
      const read = readPosted(message.data);
      if (read && me) {
        const viewing =
          document.visibilityState === "visible" ? viewed.current : "";
        setReadState((states) => afterPosted(states, read, me.id, viewing));
        // A message that arrives in the open conversation is read; one view per burst.
        if (read.channelId === viewing && read.authorId !== me.id) {
          if (pendingView.current) clearTimeout(pendingView.current.timer);
          pendingView.current = {
            channelId: read.channelId,
            timer: setTimeout(() => flushView.current(), 1000),
          };
        }
      }
    }
    if (message.event === "channel_viewed") {
      const viewedId = message.data.channel_id;
      if (typeof viewedId === "string")
        setReadState((states) => cleared(states, viewedId));
      return true;
    }
    if (message.event === "user_added" || message.event === "user_removed") {
      setMembersRevision((value) => value + 1);
      if (message.data.user_id === me?.id) setReadRevision((value) => value + 1);
    }
    return false;
  };
  function appendFiles(selected: File[]) {
    updateAttachments({
      type: "append",
      key: composerKey,
      files: selected,
      blocked: !channel || busy || sending.current,
    });
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!channel || busy || sending.current) return;
    const target = channel,
      key = composerKey,
      root = thread,
      pending = attachments[key]?.files ?? [],
      message = drafts[key] ?? "";
    if (!message.trim() && !pending.length) return;
    if (message.startsWith("/") && pending.length) {
      setError(
        "Slash commands cannot include attachments. Remove the files or send them with a message.",
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      followLatest.current = true;
      const ids = await uploadedAttachments.current.resolve(
        key,
        pending,
        async (file) => {
          const form = new FormData();
          form.set("channel_id", target);
          form.append("files", file);
          const uploaded = await chat<{ file_infos: MattermostFileInfo[] }>(
            "/files",
            { method: "POST", body: form },
          );
          if (
            !Array.isArray(uploaded.file_infos) ||
            uploaded.file_infos.length !== 1 ||
            typeof uploaded.file_infos[0]?.id !== "string"
          )
            throw new Error(
              "Attachment upload could not be matched to the selected file",
            );
          const info = uploaded.file_infos[0]!;
          setFiles((previous) => ({ ...previous, [info.id]: info }));
          return info.id;
        },
      );
      const sent = message.startsWith("/")
        ? await chat<MattermostCommandResponse>(
            "/commands/execute",
            json({ channel_id: target, command: message }),
          )
        : await chat<MattermostPost>(
            "/posts",
            json({ channel_id: target, message, root_id: root, file_ids: ids }),
          );
      const now = Date.now();
      setIndicators((list) =>
        botTargets(selected?.type ?? "", channelBots, message).reduce(
          (all, bot) =>
            withIndicator(all, {
              channelId: target,
              userId: bot.id,
              name: botName(bot),
              startedAt: sent.create_at,
              expiresAt: now + REPLY_WINDOW_MS,
            }),
          list,
        ),
      );
      setDrafts((previous) => ({ ...previous, [key]: "" }));
      updateAttachments({ type: "clear", key });
      uploadedAttachments.current.clear(key);
      await refresh();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Message status could not be confirmed. Check the conversation before sending again.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  async function react(post: MattermostPost, name = "thumbsup") {
    if (!me) return;
    try {
      const own = reactions[post.id]?.some(
        (value) => value.user_id === me.id && value.emoji_name === name,
      );
      if (own)
        await chat(reactionPath(me.id, post.id, name), { method: "DELETE" });
      else
        await chat(
          "/reactions",
          json({ user_id: me.id, post_id: post.id, emoji_name: name }),
        );
      await refresh();
    } catch (reason) {
      setError(
        describeApiError(reason, "Reaction was not saved"),
      );
    }
  }
  async function edit(post: MattermostPost) {
    const message = prompt("Edit message", post.message);
    if (message === null) return;
    try {
      await chat(`/posts/${safeId(post.id)}/patch`, json({ message }, "PUT"));
      await refresh();
    } catch (reason) {
      setError(
        describeApiError(reason, "Message was not updated"),
      );
    }
  }
  async function remove(post: MattermostPost) {
    if (
      !(await confirmAction({
        title: "Delete message",
        message: "Delete this message? This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;
    try {
      await chat(`/posts/${safeId(post.id)}`, { method: "DELETE" });
      await refresh();
    } catch (reason) {
      setError(
        describeApiError(reason, "Message was not deleted"),
      );
    }
  }
  async function find(event: FormEvent) {
    event.preventDefault();
    try {
      const data = await chat<MattermostPostList>(
        "/posts/search",
        json({ terms: search, is_or_search: false }),
      );
      setResults(data.order.map((id) => data.posts[id]!).filter(Boolean));
    } catch (reason) {
      setError(
        describeApiError(reason, "Search is unavailable"),
      );
    }
  }
  async function direct() {
    if (!me || !person) return;
    try {
      const result = await chat<MattermostChannel>(
        "/channels/direct",
        json([me.id, person]),
      );
      setChannels((previous) =>
        previous.some((item) => item.id === result.id)
          ? previous
          : [...previous, result],
      );
      navigate(result.id);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Conversation could not open",
      );
    }
  }
  const selected = channels.find((item) => item.id === channel);
  const byUser = Object.fromEntries(users.map((user) => [user.id, user]));
  const memberIds = new Set(members.map((member) => member.user_id));
  const channelBots = users.filter(
    (user) => user.is_bot && user.id !== me?.id && memberIds.has(user.id),
  );
  const draft = drafts[composerKey] ?? "";
  // The server accepts slash commands only in conversations containing a bot.
  const suggestions =
    paletteHidden || !channelBots.length
      ? []
      : commandSuggestions(commands, draft);
  const activeSuggestion = Math.min(paletteIndex, suggestions.length - 1);
  function setDraft(text: string) {
    setDrafts((previous) => ({ ...previous, [composerKey]: text }));
    setPaletteHidden(false);
    setPaletteIndex(0);
  }
  function placeCaret(position: number) {
    requestAnimationFrame(() => {
      const input = composerInput.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(position, position);
    });
  }
  function complete(command: MattermostCommand) {
    if (busy || sending.current) return;
    const text = completeCommand(command);
    setDraft(text);
    placeCaret(text.length);
  }
  function insertEmoji(symbol: string) {
    const input = composerInput.current;
    const next = insertAtCaret(
      draft,
      input?.selectionStart ?? draft.length,
      input?.selectionEnd ?? draft.length,
      symbol,
    );
    setDraft(next.draft);
    placeCaret(next.caret);
  }
  function composerKeys(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (suggestions.length) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setPaletteIndex(
          (activeSuggestion + step + suggestions.length) % suggestions.length,
        );
        return;
      }
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        complete(suggestions[activeSuggestion]!);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setPaletteHidden(true);
        return;
      }
    }
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    const choice = suggestions[activeSuggestion];
    if (enterCompletes(draft, choice)) complete(choice!);
    else event.currentTarget.form?.requestSubmit();
  }
  function revealTool(id: string) {
    const tool = document.getElementById(id);
    if (tool instanceof HTMLDetailsElement) tool.open = true;
    tool?.scrollIntoView({ block: "nearest" });
    (tool?.querySelector("summary") ?? tool)?.focus();
  }
  const responding = indicators.filter((item) => item.channelId === channel);
  const respondingNames = responding.map(
    (item) => (byUser[item.userId] && botName(byUser[item.userId]!)) || item.name,
  );
  function trackLatest() {
    const list = postList.current;
    if (!list) return;
    const away = distanceFromLatest(list) > LATEST_THRESHOLD_PX;
    followLatest.current = !away;
    setAwayFromLatest(away);
  }
  useLayoutEffect(() => {
    const list = postList.current;
    if (!list) return;
    if (results) list.scrollTop = 0;
    else if (beforeEarlier.current) {
      list.scrollTop =
        list.scrollHeight -
        beforeEarlier.current.height +
        beforeEarlier.current.top;
      beforeEarlier.current = null;
    } else if (followLatest.current) list.scrollTop = list.scrollHeight;
    trackLatest();
  }, [posts, results, responding.length]);
  const channelLabel = (value: MattermostChannel) => {
    if (value.display_name) return value.display_name;
    if (value.type === "D" || value.type === "G")
      return (
        value.name
          .split("__")
          .filter((id) => id !== me?.id)
          .map(
            (id) =>
              byUser[id]?.nickname || byUser[id]?.username || "Chat member",
          )
          .join(", ") || "Saved conversation"
      );
    return value.name;
  };
  return (
    <section className="chat-module">
      {confirmDialog}
      <aside className="chat-rail">
        <h2>ChatterMost</h2>
        <label className="field">
          Team
          <select
            value={team}
            onChange={(event) => navigate("", "", event.target.value)}
          >
            {teams.map((value) => (
              <option key={value.id} value={value.id}>
                {value.display_name}
              </option>
            ))}
          </select>
        </label>
        <nav aria-label="Chat channels">
          {channels.map((value) => {
            const read =
              countsRead && value.id !== channel ? readState[value.id] : undefined;
            const label = channelLabel(value);
            // The counts are part of the button's name; the badge only shows them.
            const counts = readCounts(read);
            return (
              <button
                key={value.id}
                className={
                  value.id === channel
                    ? "nav-item nav-item--active"
                    : counts
                      ? "nav-item chat-channel--unread"
                      : "nav-item"
                }
                aria-current={value.id === channel ? "page" : undefined}
                onClick={() => {
                  navigate(value.id);
                }}
              >
                <span className="chat-channel-name">
                  <span aria-hidden="true">{value.type === "D" ? "↗ " : "# "}</span>
                  {label}
                  {counts ? (
                    <span className="chat-visually-hidden"> ({counts})</span>
                  ) : null}
                </span>
                {read?.mentions ? (
                  <Badge tone="accent" className="chat-unread-badge">
                    <span aria-hidden="true">@{badgeCount(read.mentions)}</span>
                  </Badge>
                ) : read?.unread ? (
                  <Badge className="chat-unread-badge">
                    <span aria-hidden="true">{badgeCount(read.unread)}</span>
                  </Badge>
                ) : null}
              </button>
            );
          })}
        </nav>
        <label className="field">
          Direct message
          <select
            id="chat-direct-person"
            value={person}
            onChange={(event) => setPerson(event.target.value)}
          >
            <option value="">Choose a person</option>
            {users
              .filter((user) => user.id !== me?.id)
              .map((user) => (
                <option key={user.id} value={user.id}>
                  {user.nickname || user.username}
                </option>
              ))}
          </select>
        </label>
        <Button onClick={() => void direct()} disabled={!person}>
          Open conversation
        </Button>
        {me && (
          <>
            <BrowseChannels
              team={team}
              me={me}
              joined={channels}
              opened={(value) => {
                setChannels((old) => [
                  ...old.filter((item) => item.id !== value.id),
                  value,
                ]);
                navigate(value.id);
              }}
            />
            <NewConversation
              team={team}
              me={me}
              users={users}
              opened={(value) => {
                setChannels((old) => [
                  ...old.filter((item) => item.id !== value.id),
                  value,
                ]);
                navigate(value.id);
              }}
            />
            <ChatProfile
              me={me}
              changed={(value) => {
                setMe(value);
                setUsers((old) =>
                  old.map((item) => (item.id === value.id ? value : item)),
                );
              }}
            />
          </>
        )}
      </aside>
      <section className="chat-conversation">
        <header>
          <div>
            <h2>
              {thread
                ? "Thread"
                : selected
                  ? channelLabel(selected)
                  : "Choose a channel"}
            </h2>
            <p role="status">{online ? "Connected" : "Reconnecting chat…"}</p>
          </div>
          {thread ? (
            <Button onClick={() => navigate(channel)}>Back to channel</Button>
          ) : null}
          <form onSubmit={(event) => void find(event)}>
            <input
              aria-label="Search messages"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Button>Search</Button>
            {results ? (
              <Button type="button" onClick={() => setResults(null)}>
                Clear search
              </Button>
            ) : null}
          </form>
        </header>
        {selected && me && (
          <ChannelTools
            key={selected.id}
            channel={selected}
            me={me}
            users={users}
            changed={(value) =>
              setChannels((old) =>
                old.map((item) => (item.id === value.id ? value : item)),
              )
            }
            deleted={() => {
              setChannels((old) => old.filter((item) => item.id !== channel));
              navigate("");
            }}
            openPost={(post) =>
              navigate(post.channel_id, post.root_id || post.id)
            }
          />
        )}
        {channel && (
          <ConversationFiles posts={posts} files={files} users={users} />
        )}
        {error ? (
          <p role="alert" className="error-banner">
            {error}
          </p>
        ) : null}
        {welcome && me ? (
          <aside className="chat-onboarding" aria-label="Getting started">
            <div>
              <strong>Welcome to ChatterMost</strong>
              <p>Set up your profile, find people, or join a public channel.</p>
            </div>
            <div className="chat-onboarding-actions">
              <Button size="sm" onClick={() => revealTool("chat-profile")}>
                Profile
              </Button>
              <Button size="sm" onClick={() => revealTool("chat-direct-person")}>
                Direct messages
              </Button>
              <Button size="sm" onClick={() => revealTool("chat-browse")}>
                Browse channels
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  dismissOnboarding(me, () => localStorage);
                  setWelcome(false);
                }}
              >
                Dismiss
              </Button>
            </div>
          </aside>
        ) : null}
        {more && !results && !thread && (
          <Button disabled={busy} onClick={() => void earlier()}>
            Load earlier messages
          </Button>
        )}
        <div className="chat-posts-frame">
        <ol
          className="chat-posts"
          aria-label="Messages"
          ref={postList}
          onScroll={trackLatest}
        >
          {(results ?? posts).map((post) => {
            const webhook = webhookIdentity(post, users);
            return (
            <li key={post.id}>
              <article>
                <header>
                  <strong>
                    {webhook?.displayName ||
                      byUser[post.user_id]?.nickname ||
                      byUser[post.user_id]?.username ||
                      "Member"}
                  </strong>
                  {webhook ? (
                    <Badge>Webhook</Badge>
                  ) : null}
                  <time dateTime={new Date(post.create_at).toISOString()}>
                    {new Date(post.create_at).toLocaleString()}
                  </time>
                </header>
                {webhook ? (
                  <details className="chat-post-details">
                    <summary>Message details</summary>
                    <p>
                      Webhook: {webhook.label} · Owner: @{webhook.owner}
                    </p>
                  </details>
                ) : null}
                <p>{post.message}</p>
                {post.file_ids.map((id) => (
                  <a
                    key={id}
                    href={chatResource("/files/" + safeId(id))}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {files[id] &&
                      /^image\/(png|jpeg|gif|webp)$/.test(
                        files[id].mime_type,
                      ) && (
                        <img
                          className="chat-preview"
                          src={chatResource(
                            "/files/" + safeId(id) + "/preview",
                          )}
                          alt={files[id].name}
                          loading="lazy"
                        />
                      )}
                    {files[id]?.name || "Open attachment"}
                  </a>
                ))}
                <footer>
                  <Button
                    variant="ghost" size="sm"
                    onClick={() => {
                      navigate(post.channel_id, post.root_id || post.id);
                    }}
                  >
                    Reply in thread
                  </Button>
                  {[
                    ...new Set([
                      "thumbsup",
                      ...(reactions[post.id] ?? []).map(
                        (value) => value.emoji_name,
                      ),
                    ]),
                  ].map((name) => {
                    const values = (reactions[post.id] ?? []).filter(
                      (value) => value.emoji_name === name,
                    );
                    return (
                      <Button
                        variant="ghost" size="sm"
                        key={name}
                        aria-pressed={values.some(
                          (value) => value.user_id === me?.id,
                        )}
                        onClick={() => void react(post, name)}
                      >
                        {standardEmoji[name] ||
                          emoji.find((value) => value.name === name)?.emoji ||
                          ":" + name + ":"}{" "}
                        {values.length || "React"}
                      </Button>
                    );
                  })}
                  <label className="chat-reaction-picker">
                    Add reaction
                    <select
                      value=""
                      onChange={(event) => {
                        if (event.target.value)
                          void react(post, event.target.value);
                      }}
                    >
                      <option value="">Choose emoji</option>
                      {[
                        { name: "heart", emoji: "♥" },
                        { name: "tada", emoji: "🎉" },
                        { name: "eyes", emoji: "👀" },
                        ...emoji,
                      ].map((value) => (
                        <option key={value.name} value={value.name}>
                          {value.emoji} {value.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    variant="ghost" size="sm"
                    aria-pressed={post.is_pinned}
                    onClick={() => {
                      void chat(
                        "/posts/" +
                          safeId(post.id) +
                          (post.is_pinned ? "/unpin" : "/pin"),
                        { method: "POST" },
                      )
                        .then(() => refresh())
                        .catch((reason) =>
                          setError(
                            reason instanceof Error
                              ? reason.message
                              : "Pin was not saved",
                          ),
                        );
                    }}
                  >
                    {post.is_pinned ? "Unpin" : "Pin"}
                  </Button>
                  {post.user_id === me?.id ? (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => void edit(post)}>Edit</Button>
                      <Button variant="ghost" size="sm" onClick={() => void remove(post)}>Delete</Button>
                    </>
                  ) : null}
                </footer>
              </article>
            </li>
            );
          })}
          {responding.length && !results ? (
            <li
              className="chat-bot-responding"
              role="status"
              data-testid="bot-responding"
            >
              <span>{respondingLabel(respondingNames)}</span>
              <span className="typing-dots" aria-hidden>
                <span />
                <span />
                <span />
              </span>
            </li>
          ) : null}
        </ol>
        {awayFromLatest && !results ? (
          <Button
            size="sm"
            className="chat-jump-latest"
            icon={<ArrowDown className="btn-ico" />}
            onClick={() => {
              followLatest.current = true;
              const list = postList.current;
              if (list) list.scrollTop = list.scrollHeight;
              trackLatest();
            }}
          >
            Jump to latest
          </Button>
        ) : null}
        </div>
        <form
          className="chat-composer"
          onSubmit={(event) => void send(event)}
          aria-busy={busy}
          onDragOver={(event) => {
            if (!Array.from(event.dataTransfer.types).includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect =
              busy || sending.current ? "none" : "copy";
          }}
          onDrop={(event) => {
            if (!Array.from(event.dataTransfer.types).includes("Files")) return;
            event.preventDefault();
            if (!busy && !sending.current)
              appendFiles(Array.from(event.dataTransfer.files));
          }}
          onPaste={(event) => {
            const selected = clipboardAttachments(event.clipboardData);
            if (!selected.length) return;
            event.preventDefault();
            if (!busy && !sending.current) appendFiles(selected);
          }}
        >
          <div className="chat-composer-entry">
          {suggestions.length ? (
            <CommandPalette
              id="chat-command-palette"
              suggestions={suggestions}
              index={activeSuggestion}
              pick={complete}
            />
          ) : null}
          <label className="field">
            {thread ? "Reply" : "Message"}
            <textarea
              ref={composerInput}
              disabled={busy || !channel}
              aria-describedby="chat-attachment-help"
              aria-autocomplete="list"
              aria-controls={suggestions.length ? "chat-command-palette" : undefined}
              aria-activedescendant={
                suggestions.length ? commandOptionId(activeSuggestion) : undefined
              }
              value={draft}
              onChange={(event) => {
                if (busy || sending.current) return;
                setDraft(event.target.value);
              }}
              onKeyDown={composerKeys}
              rows={3}
            />
          </label>
          </div>
          <p id="chat-attachment-help" className="chat-attachment-help">
            Enter sends and Shift+Enter starts a new line. Type / for commands
            in a conversation with a bot. Drop files here, paste an image, or
            choose files, up to 10 attachments.
          </p>
          {attachments[composerKey]?.error && (
            <p role="alert" className="error-banner">
              {attachments[composerKey].error}
            </p>
          )}
          {!!attachments[composerKey]?.files.length && (
            <ul className="chat-pending-files" aria-label="Pending attachments">
              {attachments[composerKey].files.map((file, index) => (
                <li key={index}>
                  <span>{file.name}</span>
                  <Button
                    variant="ghost" size="sm"
                    type="button"
                    disabled={busy}
                    aria-label={"Remove attachment " + file.name}
                    onClick={() =>
                      updateAttachments({
                        type: "remove",
                        key: composerKey,
                        file,
                        blocked: busy || sending.current,
                      })
                    }
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="chat-composer-actions">
            <div className="chat-composer-tools">
              <EmojiPicker
                custom={emoji}
                disabled={busy || !channel}
                insert={insertEmoji}
              />
              <label className="field chat-attach">
                Attach files
                <input
                  type="file"
                  multiple
                  disabled={busy || !channel}
                  onChange={(event) => {
                    const selected = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    if (!busy && !sending.current && selected.length)
                      appendFiles(selected);
                  }}
                />
              </label>
            </div>
            <Button
              variant="primary"
              disabled={
                busy ||
                !channel ||
                (!draft.trim() && !attachments[composerKey]?.files.length)
              }
            >
              {busy ? "Sending…" : "Send"}
            </Button>
          </div>
        </form>
      </section>
      {me ? <ChatAdministration user={me} /> : null}
    </section>
  );
}
