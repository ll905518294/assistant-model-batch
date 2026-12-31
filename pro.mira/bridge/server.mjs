import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  actAttentionItem,
  actInboxItem,
  applyUpdates,
  archiveSession,
  markSessionUnread,
  clientSnapshot,
  createCli,
  createSessionQueueMonitor,
  createSessionLiveMonitor,
  openBotChat,
  openChatCard,
  openItemPage,
  pruneSnapshotMap,
  readChatTargets,
  readAttention,
  readInboxBoard,
  readSessionItems,
  readSessionTargets,
  readSnapshot,
  readSupersededSessionKeys,
  replyAttentionItem,
  setAssistantEnabled,
  syncSessionModel,
  toolConcurrencyLane,
} from "./bridge-core.mjs";

const cli = createCli();
const queueMonitor = createSessionQueueMonitor();
const liveMonitor = createSessionLiveMonitor();
const snapshots = new Map();
const SNAPSHOT_TTL_MS = 10 * 60 * 1000;
const PLUGIN_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
let clientName = "";
let modelQueue = Promise.resolve();
let triageQueue = Promise.resolve();

function readPluginVersion() {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(PLUGIN_ROOT, "plugin.json"), "utf8"),
    );
    return typeof manifest?.version === "string" ? manifest.version : "";
  } catch {
    return "";
  }
}

function readPluginMode() {
  try {
    if (fs.existsSync(path.join(PLUGIN_ROOT, ".git"))) return "dev";
  } catch {}
  const normalized = PLUGIN_ROOT.replace(/\\/g, "/").toLowerCase();
  if (normalized.includes("/.mirasim/plugins/cache/mira/")) return "market";
  if (normalized.includes("/.mirasim/plugins/cache/direct/")) return "local";
  return "local";
}

const TOOLS = [
  {
    name: "get_snapshot",
    description:
      "Read Mira bots, their model menus, and existing task sessions by executing bot.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "apply_batch",
    description:
      "Apply model changes to selected bots and optionally sync selected task sessions.",
    inputSchema: {
      type: "object",
      properties: {
        snapshotId: { type: "string" },
        updates: {
          type: "array",
          minItems: 0,
          maxItems: 300,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              agent: { type: "string" },
              model: { type: "string" },
              effort: { type: "string" },
            },
            required: ["id", "model"],
            additionalProperties: false,
          },
        },
        sessionUpdates: {
          type: "array",
          minItems: 0,
          maxItems: 300,
          items: {
            type: "object",
            properties: {
              sessionKey: { type: "string" },
            },
            required: ["sessionKey"],
            additionalProperties: false,
          },
        },
        sessionRangeHours: {
          type: "number",
          minimum: 0.1,
          maximum: 24,
        },
        sessionRange: {
          type: "string",
          enum: ["10m", "30m", "1h"],
        },
      },
      required: ["snapshotId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_session_targets",
    description:
      "Read which task chat card each session opens and the task flow fields (dispatcher, executor, origin/record, doer DM, run state) when available.",
    inputSchema: {
      type: "object",
      properties: {
        sessionKeys: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: { type: "string" },
        },
      },
      required: ["sessionKeys"],
      additionalProperties: false,
    },
  },
  {
    name: "get_session_items",
    description:
      "Read the Mira item (T-number and title) linked to task sessions by their item card, when available.",
    inputSchema: {
      type: "object",
      properties: {
        sessionKeys: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: { type: "string" },
        },
      },
      required: ["sessionKeys"],
      additionalProperties: false,
    },
  },
  {
    name: "get_attention",
    description:
      "Read the items waiting for the user's reply or decision (Mira triage pending items) with the bot and session they belong to, superseded session keys, and live queued prompt counts for the given sessionKeys via persistent outbox subscriptions.",
    inputSchema: {
      type: "object",
      properties: {
        sessionKeys: {
          type: "array",
          maxItems: 100,
          items: { type: "string" },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "reply_attention",
    description:
      "Reply inline to one pending triage item through Mira's official triageAct reply action, delivering to its original task thread as the local user.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        text: { type: "string" },
      },
      required: ["id", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "act_attention",
    description:
      "Handle one pending triage item (dismiss / 知道了 or a verified non-high-risk choose action belonging to that item) through Mira triageAct.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        action: { type: "string", enum: ["dismiss", "choose"] },
        actionId: { type: "string" },
        reason: { type: "string" },
      },
      required: ["id", "action"],
      additionalProperties: false,
    },
  },
  {
    name: "get_inbox_board",
    description:
      "Read Mira inbox view (pending, snoozed/kept, today's handled, P0, board lead) plus live turn progress and T-xx / #task badges for sessions.",
    inputSchema: {
      type: "object",
      properties: {
        sessionKeys: {
          type: "array",
          items: { type: "string" },
          maxItems: 60,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "mark_session",
    description:
      "Mark one session unread or read for the current user via Mira setSessionMark (verified by reading back host sessionMarks).",
    inputSchema: {
      type: "object",
      properties: {
        sessionKey: { type: "string" },
        unread: { type: "boolean" },
      },
      required: ["sessionKey", "unread"],
      additionalProperties: false,
    },
  },
  {
    name: "archive_session",
    description:
      "Archive or unarchive a session via Mira setSessionArchived (verified via getSessionRow). Does not stop or delete the session.",
    inputSchema: {
      type: "object",
      properties: {
        sessionKey: { type: "string" },
        archived: { type: "boolean" },
      },
      required: ["sessionKey", "archived"],
      additionalProperties: false,
    },
  },
  {
    name: "act_inbox",
    description:
      "Inbox extra actions: pin/unpin, snooze until future time, reopen one or many (undo / wake), batch ack fyi-only items via ackMany.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["pin", "snooze", "reopen", "reopen_many", "ack_many"],
        },
        id: { type: "string" },
        ids: {
          type: "array",
          items: { type: "string" },
          maxItems: 50,
        },
        pinned: { type: "boolean" },
        until: { type: "number" },
        preset: { type: "string", enum: ["1h", "3h", "tonight", "tomorrow"] },
        restorePinnedIds: {
          type: "array",
          items: { type: "string" },
          maxItems: 50,
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "sync_session_model",
    description:
      "Sync one task session's model to a target model using the existing session model write path; clears the session effort override.",
    inputSchema: {
      type: "object",
      properties: {
        sessionKey: { type: "string" },
        model: { type: "string" },
        agent: { type: "string" },
        snapshotId: { type: "string" },
      },
      required: ["sessionKey", "model"],
      additionalProperties: false,
    },
  },
  {
    name: "open_chat",
    description:
      "Open the assistant chat at a task card (room and message seq).",
    inputSchema: {
      type: "object",
      properties: {
        room: { type: "string" },
        seq: { type: "integer" },
        sessionKey: { type: "string" },
        display: { type: "string" },
        shell: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "open_item",
    description:
      "Open the Mira item page (T-number item detail) for a formal item by its real item number.",
    inputSchema: {
      type: "object",
      properties: {
        itemNo: { type: "integer", minimum: 1 },
        itemId: { type: "string" },
        room: { type: "string" },
        seq: { type: "integer" },
        display: { type: "string" },
        shell: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "open_bot_chat",
    description: "Open the direct chat window for one bot.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        uid: { type: "string" },
        userId: { type: "string" },
        display: { type: "string" },
        shell: { type: "string" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "set_bot_enabled",
    description:
      "Enable or disable one bot immediately, preserving its other settings.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        enabled: { type: "boolean" },
      },
      required: ["id", "enabled"],
      additionalProperties: false,
    },
  },
];

function pruneSnapshots() {
  pruneSnapshotMap(snapshots, { now: Date.now(), ttlMs: SNAPSHOT_TTL_MS, maxEntries: 8 });
}

function toolResult(payload, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError,
  };
}

function toolFailure(code, message, extra = {}) {
  return toolResult({ ok: false, code, message, ...extra }, true);
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function getSnapshot() {
  pruneSnapshots();
  const port = await cli.resolvePort();
  const snapshot = await readSnapshot(cli, port);
  snapshot.pluginVersion = readPluginVersion();
  snapshot.pluginMode = readPluginMode();
  const snapshotId = crypto.randomUUID();
  snapshots.set(snapshotId, {
    ...snapshot,
    port,
    createdAt: Date.now(),
  });
  return clientSnapshot(snapshot, snapshotId);
}

async function applyBatch(args) {
  pruneSnapshots();
  const snapshotId = typeof args.snapshotId === "string" ? args.snapshotId : "";
  const snapshot = snapshots.get(snapshotId);
  if (!snapshot) {
    return {
      ok: false,
      code: "snapshot_expired",
      message: "配置快照已过期，请刷新后重新确认。",
    };
  }
  try {
    const updates = args.updates === undefined ? [] : args.updates;
    if (!Array.isArray(updates)) {
      return {
        ok: false,
        code: "invalid",
        message: "updates 必须是数组。",
      };
    }
    if (
      args.sessionUpdates !== undefined
      && !Array.isArray(args.sessionUpdates)
    ) {
      return {
        ok: false,
        code: "invalid",
        message: "sessionUpdates 必须是数组。",
      };
    }
    if (
      updates.length === 0
      && (!Array.isArray(args.sessionUpdates) || args.sessionUpdates.length === 0)
    ) {
      return {
        ok: false,
        code: "invalid",
        message: "没有需要保存的 Bot 或任务会话。",
      };
    }

    let port = snapshot.port;
    try {
      port = await cli.resolvePort();
    } catch {
      port = snapshot.port;
    }
    try {
      return await applyUpdates(cli, {
        port,
        snapshot,
        updates,
        sessionUpdates: Array.isArray(args.sessionUpdates) ? args.sessionUpdates : [],
        sessionRange: typeof args.sessionRange === "string" ? args.sessionRange : "",
        ...(args.sessionRangeHours !== undefined
          ? { sessionRangeHours: args.sessionRangeHours }
          : {}),
      });
    } catch {
      return toolFailure(
        "apply_batch_failed",
        "批量保存中途异常中断，部分 Bot 可能已写入。旧快照已清理，请刷新确认最新配置后重试。",
      );
    }
  } finally {
    snapshots.delete(snapshotId);
  }
}

async function callTool(name, args) {
  if (clientName !== "mira-plugin-service") {
    return toolFailure(
      "not_allowed",
      "此桥接服务只能由 Mira 插件页面调用。",
    );
  }
  if (name === "get_snapshot") return toolResult(await getSnapshot());
  if (name === "apply_batch") {
    const result = await applyBatch(asObject(args));
    if (result && Array.isArray(result.content) && result.structuredContent) return result;
    return toolResult(result);
  }
  if (name === "get_session_targets") {
    const value = asObject(args);
    const keys = (Array.isArray(value.sessionKeys) ? value.sessionKeys : [])
      .map((key) => (typeof key === "string" ? key.trim() : ""))
      .filter(Boolean)
      .slice(0, 100);
    if (!keys.length) return toolResult({ ok: true, targets: {}, flows: {} });
    const port = await cli.resolvePort();
    const read = await readSessionTargets(cli, port, keys);
    return toolResult({
      ok: true,
      targets: read.targets,
      flows: read.flows,
      models: read.models,
      supersededSessionKeys: read.supersededSessionKeys || [],
    });
  }
  if (name === "get_session_items") {
    const value = asObject(args);
    const keys = (Array.isArray(value.sessionKeys) ? value.sessionKeys : [])
      .map((key) => (typeof key === "string" ? key.trim() : ""))
      .filter(Boolean)
      .slice(0, 100);
    if (!keys.length) return toolResult({ ok: true, items: {} });
    const port = await cli.resolvePort();
    const read = await readSessionItems(cli, port, keys);
    return toolResult({ ok: true, items: read.items });
  }
  if (name === "get_attention") {
    try {
      const value = asObject(args);
      const queueKeys = (Array.isArray(value.sessionKeys) ? value.sessionKeys : [])
        .map((key) => (typeof key === "string" ? key.trim() : ""))
        .filter(Boolean)
        .slice(0, 100);
      const port = await cli.resolvePort();
      const [read, superseded, queues] = await Promise.all([
        readAttention(cli, port),
        readSupersededSessionKeys(cli, port).catch(() => []),
        queueKeys.length
          ? queueMonitor.readQueues(port, queueKeys).catch(() => ({}))
          : Promise.resolve({}),
      ]);
      return toolResult({
        ok: true,
        items: read.items,
        total: read.total,
        supersededSessionKeys: superseded,
        sessionQueues: queues,
      });
    } catch (error) {
      return toolResult({
        ok: false,
        items: [],
        total: 0,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (name === "get_inbox_board") {
    try {
      const value = asObject(args);
      const keys = (Array.isArray(value.sessionKeys) ? value.sessionKeys : [])
        .map((key) => (typeof key === "string" ? key.trim() : ""))
        .filter(Boolean)
        .slice(0, 60);
      const port = await cli.resolvePort();
      const [board, queues] = await Promise.all([
        readInboxBoard(cli, port, { sessionKeys: keys, liveMonitor }),
        keys.length
          ? queueMonitor.readQueues(port, keys).catch(() => ({}))
          : Promise.resolve({}),
      ]);
      return toolResult({ ...board, sessionQueues: queues });
    } catch (error) {
      return toolResult({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      }, true);
    }
  }
  if (name === "act_inbox") {
    const value = asObject(args);
    const port = await cli.resolvePort();
    const result = await actInboxItem(cli, port, {
      action: value.action,
      id: value.id,
      ids: value.ids,
      pinned: value.pinned,
      until: value.until,
      preset: value.preset,
      restorePinnedIds: value.restorePinnedIds,
    });
    return toolResult(result, result.ok === false);
  }
  if (name === "mark_session") {
    const value = asObject(args);
    const port = await cli.resolvePort();
    const result = await markSessionUnread(cli, port, {
      sessionKey: value.sessionKey,
      unread: value.unread,
    });
    return toolResult(result, result.ok === false);
  }
  if (name === "archive_session") {
    const value = asObject(args);
    const port = await cli.resolvePort();
    const result = await archiveSession(cli, port, {
      sessionKey: value.sessionKey,
      archived: value.archived,
    });
    return toolResult(result, result.ok === false);
  }
  if (name === "reply_attention") {
    const value = asObject(args);
    const port = await cli.resolvePort();
    const result = await replyAttentionItem(cli, port, {
      id: value.id,
      text: value.text,
    });
    return toolResult(result, result.ok === false);
  }
  if (name === "act_attention") {
    const value = asObject(args);
    const port = await cli.resolvePort();
    const result = await actAttentionItem(cli, port, {
      id: value.id,
      action: typeof value.action === "string" ? value.action : "dismiss",
      actionId: value.actionId,
      reason: value.reason,
    });
    return toolResult(result, result.ok === false);
  }
  if (name === "sync_session_model") {
    const value = asObject(args);
    const sessionKey = typeof value.sessionKey === "string" ? value.sessionKey.trim() : "";
    const model = typeof value.model === "string" ? value.model.trim() : "";
    if (!sessionKey || !model) {
      return toolFailure("invalid", "缺少会话标识或目标模型。");
    }
    pruneSnapshots();
    const snapshotId = typeof value.snapshotId === "string" ? value.snapshotId : "";
    const snapshot = snapshotId ? snapshots.get(snapshotId) : null;
    let port = snapshot?.port || 0;
    try {
      port = await cli.resolvePort();
    } catch {
      port = snapshot?.port || 0;
    }
    if (!port) {
      return toolFailure("bridge_error", "未找到正在运行的 Mira 本机实例，请先打开 Mira 桌面应用。");
    }
    const freshSnapshot = snapshot || await readSnapshot(cli, port);
    const result = await syncSessionModel(cli, {
      port,
      snapshot: freshSnapshot,
      sessionKey,
      model,
      agent: typeof value.agent === "string" ? value.agent : "",
    });
    return toolResult(result);
  }
  if (name === "open_chat") {
    const port = await cli.resolvePort();
    const value = asObject(args);
    let room = typeof value.room === "string" ? value.room.trim() : "";
    let seq = Number.isInteger(value.seq) && value.seq > 0 ? value.seq : 0;
    if ((!room || !seq) && typeof value.sessionKey === "string" && value.sessionKey.trim()) {
      const sessionKey = value.sessionKey.trim();
      const targets = await readChatTargets(cli, port, [sessionKey]);
      const target = targets[sessionKey];
      if (target) {
        room = target.room;
        seq = target.seq;
      }
    }
    return toolResult(await openChatCard(cli, port, {
      room,
      seq,
      display: typeof value.display === "string" ? value.display : "",
      shell: typeof value.shell === "string" ? value.shell : "",
    }));
  }
  if (name === "open_item") {
    const port = await cli.resolvePort();
    const value = asObject(args);
    return toolResult(await openItemPage(cli, port, {
      itemNo: value.itemNo,
      itemId: typeof value.itemId === "string" ? value.itemId : "",
      room: typeof value.room === "string" ? value.room : "",
      seq: Number.isInteger(value.seq) ? value.seq : 0,
      display: typeof value.display === "string" ? value.display : "",
      shell: typeof value.shell === "string" ? value.shell : "",
    }));
  }
  if (name === "open_bot_chat") {
    const port = await cli.resolvePort();
    const value = asObject(args);
    return toolResult(await openBotChat(cli, port, {
      id: value.id,
      uid: value.uid,
      userId: value.userId,
      display: typeof value.display === "string" ? value.display : "",
      shell: typeof value.shell === "string" ? value.shell : "",
    }));
  }
  if (name === "set_bot_enabled") {
    const port = await cli.resolvePort();
    const value = asObject(args);
    return toolResult(await setAssistantEnabled(cli, port, {
      id: value.id,
      enabled: value.enabled,
    }));
  }
  return toolFailure("not_found", `未知工具：${name}`);
}

function enqueueOn(kind, work) {
  const queue = kind === "model" ? modelQueue : triageQueue;
  const next = queue.then(work, work);
  if (kind === "model") modelQueue = next.catch(() => {});
  else triageQueue = next.catch(() => {});
  return next;
}

function runToolWithConcurrencyPolicy(name, args) {
  const lane = toolConcurrencyLane(name);
  if (lane === "model") return enqueueOn("model", () => callTool(name, args));
  if (lane === "triage") return enqueueOn("triage", () => callTool(name, args));
  return callTool(name, args);
}

async function handleRequest(message) {
  if (!message || typeof message !== "object" || typeof message.method !== "string") {
    return null;
  }

  if (message.method === "initialize") {
    clientName = typeof message.params?.clientInfo?.name === "string"
      ? message.params.clientInfo.name
      : "";
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: message.params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: {
          name: "mira-assistant-model-batch",
          version: "0.1.0",
        },
      },
    };
  }

  if (message.method === "notifications/initialized") return null;
  if (message.method === "ping") {
    return { jsonrpc: "2.0", id: message.id, result: {} };
  }

  if (message.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: { tools: TOOLS },
    };
  }

  if (message.method === "tools/call") {
    const name = typeof message.params?.name === "string" ? message.params.name : "";
    const args = asObject(message.params?.arguments);
    try {
      const result = await runToolWithConcurrencyPolicy(name, args);
      return { jsonrpc: "2.0", id: message.id, result };
    } catch (error) {
      return {
        jsonrpc: "2.0",
        id: message.id,
        result: toolFailure(
          "bridge_error",
          error instanceof Error ? error.message : String(error),
        ),
      };
    }
  }

  if (message.id === undefined) return null;
  return {
    jsonrpc: "2.0",
    id: message.id,
    error: {
      code: -32601,
      message: `Method not found: ${message.method}`,
    },
  };
}

function send(message) {
  if (!message) return;
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (;;) {
    const newline = buffer.indexOf("\n");
    if (newline < 0) break;
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      continue;
    }
    handleRequest(message).then(send, (error) => {
      if (message?.id !== undefined) {
        send({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
        });
      }
    });
  }
});

process.stdin.on("end", () => {
  queueMonitor.close();
  liveMonitor.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  queueMonitor.close();
  liveMonitor.close();
  process.exit(0);
});
