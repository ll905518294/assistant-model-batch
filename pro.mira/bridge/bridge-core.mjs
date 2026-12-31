import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 32 * 1024 * 1024;
const MAX_UPDATES = 300;
const MAX_SESSIONS = 300;
const MAX_ARG_CHARS = 28000;
const MAX_IF_MATCH_CHARS = 20000;
const SESSION_EFFORT_NOTE =
  "同步会话模型会清除该会话的推理强度覆盖，从下一轮起按 Bot 的强度运行。";
const FALLBACK_MODEL_CLEARED_NOTE =
  "已清除不再可用的备用模型：所选 Agent 的模型菜单里没有它。";
const SESSION_RANGES = {
  "10m": 10 * 60 * 1000,
  "30m": 30 * 60 * 1000,
  "1h": 60 * 60 * 1000,
};
export const SESSION_RANGE_MIN_HOURS = 0.1;
export const SESSION_RANGE_MAX_HOURS = 24;
export const SESSION_RANGE_DEFAULT_HOURS = 0.5;
const SESSION_FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

export function sessionRangeHoursMs(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") {
    return 0;
  }
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < SESSION_RANGE_MIN_HOURS || hours > SESSION_RANGE_MAX_HOURS) {
    return 0;
  }
  return Math.round(hours * 60 * 60 * 1000);
}

export function sessionRangeMs(value) {
  if (typeof value === "string" && Object.prototype.hasOwnProperty.call(SESSION_RANGES, value)) {
    return SESSION_RANGES[value];
  }
  return sessionRangeHoursMs(value);
}

function parseJson(text) {
  const value = String(text ?? "").replace(/^\uFEFF/, "").trim();
  if (!value) throw new Error("Mira CLI 没有返回数据");
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("Mira CLI 返回的不是有效 JSON");
  }
}

export function mirasimHome(env = process.env) {
  return env.MIRASIM_HOME || path.join(os.homedir(), ".mirasim");
}

export function mirasimCliPath(env = process.env) {
  if (env.MIRASIM_CLI) return env.MIRASIM_CLI;
  const name = process.platform === "win32" ? "mirasim.exe" : "mirasim";
  return path.join(mirasimHome(env), "bin", name);
}

export function createCli({ env = process.env, exec = execFileAsync } = {}) {
  const command = mirasimCliPath(env);
  let cachedPort = null;
  const useSocket = env.MIRASIM_BRIDGE_TRANSPORT !== "cli"
    && typeof globalThis.WebSocket === "function";

  async function socketRoundTrip(port, frame, match, timeoutMs) {
    const tokenPath = path.join(mirasimHome(env), "run", `local-${port}.token`);
    let token;
    try {
      token = (await fs.readFile(tokenPath, "utf8")).trim();
    } catch {
      throw new Error("无法读取 Mira 本机访问令牌");
    }
    if (!token) throw new Error("Mira 本机访问令牌为空");

    return await new Promise((resolve, reject) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`,
      );
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {}
        if (error) reject(error);
        else resolve(value);
      };
      const timer = setTimeout(
        () => finish(new Error("连接 Mira 本机宿主超时")),
        timeoutMs,
      );
      ws.addEventListener("open", () => {
        try {
          ws.send(JSON.stringify(frame));
        } catch (error) {
          finish(error);
        }
      }, { once: true });
      ws.addEventListener("error", () => {
        finish(new Error("无法连接 Mira 本机宿主"));
      }, { once: true });
      ws.addEventListener("message", (event) => {
        let message;
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (message?.type === "error") {
          const reqMismatch = Boolean(
            message.reqId && frame?.reqId && message.reqId !== frame.reqId,
          );
          const refMismatch = Boolean(
            message.clientRef && frame?.clientRef && message.clientRef !== frame.clientRef,
          );
          if (!reqMismatch && !refMismatch) {
            finish(new Error(message.message || "Mira 拒绝了请求"));
          }
          return;
        }
        if (match(message)) finish(null, message);
      });
      ws.addEventListener("close", () => {
        finish(new Error("Mira 本机连接已关闭"));
      }, { once: true });
    });
  }

  async function trySocket(args, timeoutMs) {
    if (!useSocket || args[0] !== "--port") return null;
    const port = Number(args[1]);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;

    if (args[2] === "call") {
      const atom = args[3];
      const replyTypes = {
        chatAssistants: "chatAssistantList",
        chatAssistantsSave: "chatAssistantsSaved",
        setSessionModel: "sessionModelSet",
        triageView: "triageView",
        triageAct: "triageActed",
        chatHistory: "chatPage",
        chatDelegations: "chatDelegationList",
        getTurnFacts: "turnFacts",
        getTrafficStats: "trafficStats",
      };
      const replyType = replyTypes[atom];
      if (!replyType) return null;
      const rawArgs = args[args.indexOf("--args") + 1] || "{}";
      const parsed = JSON.parse(rawArgs);
      const reqId = parsed.reqId || `ws-${crypto.randomUUID()}`;
      const frame = await socketRoundTrip(
        port,
        { ...parsed, type: atom, reqId },
        (message) => message?.type === replyType && message.reqId === reqId,
        timeoutMs,
      );
      return { ok: true, frames: [frame] };
    }

    if (args[2] === "sessions") {
      const limitIndex = args.indexOf("--limit");
      const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) || 300 : 300;
      const frame = await socketRoundTrip(
        port,
        { type: "listSessions", scope: "global", limit },
        (message) => message?.type === "sessions" && !message.reqId,
        timeoutMs,
      );
      return Array.isArray(frame?.sessions) ? frame.sessions : [];
    }

    if (
      args[2] === "chat"
      && args[3] === "assistants"
      && args[4] === "options"
    ) {
      const agentIndex = args.indexOf("--agent");
      const agent = agentIndex >= 0 ? args[agentIndex + 1] : "";
      if (!agent) return null;
      const frame = await socketRoundTrip(
        port,
        { type: "getCatalog", agent },
        (message) => message?.type === "catalog" && message.agent === agent,
        timeoutMs,
      );
      return {
        agents: Array.isArray(frame?.agents) ? frame.agents : [],
        agent,
        catalog: frame,
      };
    }

    return null;
  }

  const WRITE_ATOMS = new Set([
    "chatAssistantsSave",
    "setSessionModel",
    "triageAct",
    "setSessionMark",
    "setSessionArchived",
    "shellOp",
  ]);

  function isWriteInvocation(args) {
    if (!Array.isArray(args)) return false;
    if (args[2] === "call") return WRITE_ATOMS.has(String(args[3] || ""));
    if (args[2] === "chat" && args[3] === "assistants" && args[4] === "save") return true;
    if (args[2] === "chat" && args[3] === "window" && args[4] === "open") return true;
    return false;
  }

  async function runCli(args, timeoutMs) {
    try {
      const { stdout } = await exec(command, ["ui-cli", ...args], {
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: MAX_BUFFER,
        windowsHide: true,
        env,
      });
      return parseJson(stdout);
    } catch (error) {
      const stdout = typeof error?.stdout === "string" ? error.stdout.trim() : "";
      if (stdout) {
        try {
          return parseJson(stdout);
        } catch {}
      }
      const stderr = typeof error?.stderr === "string" ? error.stderr.trim() : "";
      throw new Error(stderr || error?.message || "Mira CLI 调用失败");
    }
  }

  let rediscoveringPort = false;
  let resolvingPort = false;

  async function runJson(args, timeoutMs = 30000, { preferCli = false } = {}) {
    let socketError = null;
    if (!preferCli) {
      try {
        const direct = await trySocket(args, timeoutMs);
        if (direct) return direct;
      } catch (error) {
        socketError = error;
        cachedPort = null;
      }
    }
    if (socketError) {
      const detail = socketError instanceof Error ? socketError.message : String(socketError);
      if (isWriteInvocation(args)) {
        throw new Error(`连接中断，未自动重试写操作以防重复提交，请刷新确认后重试（${detail}）`);
      }
      let nextPort = null;
      if (!rediscoveringPort && !resolvingPort) {
        rediscoveringPort = true;
        try {
          nextPort = await resolvePort(true);
        } catch {} finally {
          rediscoveringPort = false;
        }
      }
      const cliArgs = nextPort
        && args[0] === "--port"
        && String(args[1]) !== String(nextPort)
        ? ["--port", String(nextPort), ...args.slice(2)]
        : [...args];
      try {
        return await runCli(cliArgs, timeoutMs);
      } catch (cliError) {
        const cliDetail = cliError instanceof Error ? cliError.message : String(cliError);
        throw new Error(`连接 Mira 本机宿主失败：${detail}；CLI 回退也失败：${cliDetail}`);
      }
    }
    return await runCli([...args], timeoutMs);
  }

  async function resolvePort(force = false) {
    if (!force && cachedPort) return cachedPort;

    const explicit = Number(env.MIRASIM_BRIDGE_PORT || env.MIRASIM_HOST_PORT);
    if (Number.isInteger(explicit) && explicit > 0 && explicit <= 65535) {
      cachedPort = explicit;
      return explicit;
    }

    resolvingPort = true;
    try {
      return await probePorts();
    } finally {
      resolvingPort = false;
    }
  }

  async function probePorts() {
    const runDir = path.join(mirasimHome(env), "run");
    let names = [];
    try {
      names = await fs.readdir(runDir);
    } catch {}

    const ports = [
      ...new Set(
        names
          .map((name) => /^local-(\d+)\.token$/.exec(name)?.[1])
          .filter(Boolean)
          .map(Number)
          .filter((port) => Number.isInteger(port) && port > 0 && port <= 65535),
      ),
    ];

    if (ports.includes(4970)) {
      try {
        const out = await runJson(
          ["--port", "4970", "call", "chatAssistants", "--args", "{}"],
          15000,
        );
        const ok = Array.isArray(out?.frames)
          && out.frames.some(
            (frame) => frame?.type === "chatAssistantList" && frame.ok !== false,
          );
        if (ok) {
          cachedPort = 4970;
          return 4970;
        }
      } catch {}
    }

    for (const port of ports.sort((left, right) => right - left)) {
      if (port === 4970) continue;
      try {
        const out = await runJson(
          ["--port", String(port), "call", "chatAssistants", "--args", "{}"],
          15000,
        );
        const ok = Array.isArray(out?.frames)
          && out.frames.some(
            (frame) => frame?.type === "chatAssistantList" && frame.ok !== false,
          );
        if (ok) {
          cachedPort = port;
          return port;
        }
      } catch {}
    }

    throw new Error("未找到正在运行的 Mira 本机实例，请先打开 Mira 桌面应用。");
  }

  return {
    command,
    env,
    runJson,
    resolvePort,
    invalidatePort() {
      cachedPort = null;
    },
  };
}

export function hostError(frame) {
  const parts = [];
  if (frame?.reason) parts.push(String(frame.reason));
  if (Array.isArray(frame?.problems)) {
    for (const problem of frame.problems) {
      const text = [problem?.field, problem?.code, problem?.value]
        .filter((part) => part !== undefined && part !== null && part !== "")
        .join(" ");
      if (text) parts.push(text);
    }
  }
  return parts.join("; ") || "Mira 拒绝了请求";
}

export function frameOf(out, type) {
  if (!out || !Array.isArray(out.frames)) {
    throw new Error("Mira 返回了意外结果");
  }
  const frame = out.frames.find((item) => item?.type === type);
  if (!frame) throw new Error(`Mira 未返回 ${type}`);
  return frame;
}

export async function callAtom(cli, port, atom, args = {}, timeoutMs = 30000) {
  return cli.runJson(
    ["--port", String(port), "call", atom, "--args", JSON.stringify(args)],
    timeoutMs,
  );
}

export async function readAssistants(cli, port) {
  const frame = frameOf(
    await callAtom(cli, port, "chatAssistants", {}, 30000),
    "chatAssistantList",
  );
  if (frame.ok === false) throw new Error(hostError(frame));
  return {
    assistants: Array.isArray(frame.assistants) ? frame.assistants : [],
    canEdit: frame.canEdit === true,
  };
}

function normalizedBotKey(value) {
  return String(value ?? "").trim().replace(/^ai-/, "");
}

function botKeyOf(assistant) {
  return normalizedBotKey(assistant?.uid || assistant?.id);
}

function taskExecutor(task) {
  const assistant = typeof task?.assistant === "string" ? task.assistant.trim() : "";
  if (assistant) return assistant;
  return typeof task?.dispatcher === "string" ? task.dispatcher.trim() : "";
}

function positiveNumber(value) {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function pruneSnapshotMap(map, { now = Date.now(), ttlMs = 10 * 60 * 1000, maxEntries = 8 } = {}) {
  const cutoff = now - ttlMs;
  for (const [id, value] of map) {
    if (value?.createdAt < cutoff) map.delete(id);
  }
  const cap = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : 8;
  while (map.size > cap) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
  return map.size;
}

export function toolConcurrencyLane(name) {
  if (name === "apply_batch" || name === "sync_session_model" || name === "set_bot_enabled") {
    return "model";
  }
  if (
    name === "reply_attention"
    || name === "act_attention"
    || name === "act_inbox"
    || name === "mark_session"
    || name === "archive_session"
  ) return "triage";
  return "parallel";
}

export function sessionStatusOf(item) {
  if (item?.awaiting === true) return "waiting";
  return typeof item?.runState === "string" ? item.runState : "";
}

export function normalizeModelId(value) {
  return String(value ?? "").trim()
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

export function modelsSame(left, right) {
  const a = normalizeModelId(left);
  const b = normalizeModelId(right);
  return Boolean(a) && a === b;
}

function sameSessionModel(left, right) {
  const a = String(left ?? "").trim();
  const b = String(right ?? "").trim();
  if (a === b) return true;
  return modelsSame(a, b);
}

function assistantByBotRef(assistants, ref) {
  const key = normalizedBotKey(ref);
  if (!key) return null;
  return assistants.find((assistant) =>
    botKeyOf(assistant) === key
    || normalizedBotKey(assistant?.id) === key
    || normalizedBotKey(assistant?.uid) === key
  ) ?? null;
}

function sessionBot(assistants, task) {
  const executor = taskExecutor(task);
  if (!executor) return null;
  return assistantByBotRef(assistants, executor);
}

function sessionOwnerBot(assistants, item) {
  const task = item?.task && typeof item.task === "object" ? item.task : null;
  if (task) {
    const bot = sessionBot(assistants, task);
    if (bot) return bot;
  }
  const chatAssistant = typeof item?.chat?.assistant === "string"
    ? item.chat.assistant.trim()
    : "";
  return chatAssistant ? assistantByBotRef(assistants, chatAssistant) : null;
}

export function chatTargetOfSession(item) {
  const task = item?.task && typeof item.task === "object" ? item.task : null;
  if (!task) return null;
  const origin = task?.origin && typeof task.origin === "object" ? task.origin : null;
  const doerDm = task?.doerDm && typeof task.doerDm === "object" ? task.doerDm : null;
  const originRoom = typeof origin?.room === "string" ? origin.room.trim() : "";
  const originSeq = Number.isFinite(origin?.seq) && origin.seq > 0 ? origin.seq : 0;
  const recordSeq = Number.isFinite(task?.record) && task.record > 0 ? task.record : 0;
  const doerRoom = typeof doerDm?.room === "string" ? doerDm.room.trim() : "";
  const doerSeq = Number.isFinite(doerDm?.seq) && doerDm.seq > 0 ? doerDm.seq : 0;
  const room = originRoom || doerRoom;
  const seq = originRoom ? recordSeq || originSeq : doerSeq;
  return room && seq > 0 ? { room, seq } : null;
}

export function flowOfSession(item) {
  const task = item?.task && typeof item.task === "object" ? item.task : null;
  if (!task) return null;
  const sessionKey = typeof item?.sessionKey === "string" ? item.sessionKey.trim() : "";
  if (!sessionKey) return null;
  const dispatcher = typeof task?.dispatcher === "string" ? task.dispatcher.trim() : "";
  if (!dispatcher) return null;
  const executor = taskExecutor(task);
  if (!executor) return null;
  const doerDm = task.doerDm && typeof task.doerDm === "object" ? task.doerDm : null;
  const chatTarget = chatTargetOfSession(item);
  const doerRoom = typeof doerDm?.room === "string" ? doerDm.room.trim() : "";
  const doerSeq = positiveNumber(doerDm?.seq);
  const returnedAt = positiveNumber(task.returnedAt);
  return {
    sessionKey,
    title: typeof item?.title === "string" && item.title
      ? item.title
      : typeof task?.title === "string"
        ? task.title
        : "",
    dispatcher,
    executor,
    selfExecuted: normalizedBotKey(dispatcher) === normalizedBotKey(executor),
    chatRoom: chatTarget?.room || "",
    chatSeq: chatTarget?.seq || 0,
    doerRoom,
    doerSeq,
    status: sessionStatusOf(item),
    phase: typeof item?.phase === "string" ? item.phase : "",
    updatedAt: positiveNumber(item?.updatedAt),
    createdAt: positiveNumber(item?.createdAt),
    taskAt: positiveNumber(task?.at),
    completedAt: positiveNumber(task?.completedAt),
    returnedAt,
    returned: task?.returned === true || returnedAt > 0,
  };
}

export function sessionFlowsForSessionKeys(rawSessions, sessionKeys) {
  const keys = [];
  const wanted = new Set();
  for (const raw of Array.isArray(sessionKeys) ? sessionKeys : []) {
    const key = typeof raw === "string" ? raw.trim() : "";
    if (!key || wanted.has(key)) continue;
    wanted.add(key);
    keys.push(key);
  }
  const byKey = new Map();
  if (wanted.size) {
    for (const item of Array.isArray(rawSessions) ? rawSessions : []) {
      const key = typeof item?.sessionKey === "string" ? item.sessionKey.trim() : "";
      if (!key || !wanted.has(key) || byKey.has(key)) continue;
      byKey.set(key, item);
    }
  }
  const targets = {};
  const flows = {};
  const models = {};
  for (const key of keys) {
    const item = byKey.get(key);
    targets[key] = item ? chatTargetOfSession(item) : null;
    flows[key] = item ? flowOfSession(item) : null;
    models[key] = item
      ? {
        model: typeof item.model === "string" ? item.model : "",
        effort: typeof item.effort === "string" ? item.effort : "",
      }
      : null;
  }
  return { targets, flows, models };
}

export function chatTargetsForSessionKeys(rawSessions, sessionKeys) {
  return sessionFlowsForSessionKeys(rawSessions, sessionKeys).targets;
}

export async function readSessionTargets(cli, port, sessionKeys) {
  const keys = (Array.isArray(sessionKeys) ? sessionKeys : [])
    .map((key) => (typeof key === "string" ? key.trim() : ""))
    .filter(Boolean);
  if (!keys.length) return { targets: {}, flows: {}, models: {} };
  const rows = await cli.runJson(
    ["--port", String(port), "sessions", "--limit", String(MAX_SESSIONS), "--full"],
    30000,
  );
  const list = Array.isArray(rows)
    ? rows
    : Array.isArray(rows?.sessions)
      ? rows.sessions
      : [];
  const succession = await readSessionSuccessionFiles();
  return {
    ...sessionFlowsForSessionKeys(list, keys),
    supersededSessionKeys: computeSupersededSessionKeys(list, succession),
  };
}

async function readRawSessions(cli, port) {
  const rows = await cli.runJson(
    ["--port", String(port), "sessions", "--limit", String(MAX_SESSIONS), "--full"],
    30000,
  );
  return Array.isArray(rows)
    ? rows
    : Array.isArray(rows?.sessions)
      ? rows.sessions
      : [];
}

async function readRawSession(cli, port, sessionKey) {
  const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
  if (!key) return null;
  try {
    const list = await readRawSessions(cli, port);
    return list.find((item) =>
      typeof item?.sessionKey === "string" && item.sessionKey.trim() === key
    ) || null;
  } catch {
    return null;
  }
}

export function itemFromChatEvents(events, sessionKey, room = "") {
  const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
  if (!key || !room) return null;
  for (const event of Array.isArray(events) ? events : []) {
    const card = event?.card && typeof event.card === "object" ? event.card : null;
    if (!card || card.type !== "item") continue;
    const cid = typeof event?.cid === "string" ? event.cid.trim() : "";
    if (cid !== `task-item:${key}`) continue;
    const no = positiveNumber(card.no);
    const seq = positiveNumber(event?.seq);
    if (!no || !seq) continue;
    const text = typeof event?.text === "string" ? event.text : "";
    const title = text.split(/\r?\n/)[0].trim()
      || (typeof card.title === "string" ? card.title.trim() : "");
    return { no, key: `T-${no}`, title, room, seq };
  }
  return null;
}

export async function readSessionItems(cli, port, sessionKeys) {
  const keys = [...new Set(
    (Array.isArray(sessionKeys) ? sessionKeys : [])
      .map((key) => (typeof key === "string" ? key.trim() : ""))
      .filter(Boolean),
  )].slice(0, 100);
  if (!keys.length) return { items: {} };
  const rows = await cli.runJson(
    ["--port", String(port), "sessions", "--limit", String(MAX_SESSIONS), "--full"],
    30000,
  );
  const list = Array.isArray(rows)
    ? rows
    : Array.isArray(rows?.sessions)
      ? rows.sessions
      : [];
  const byKey = new Map(
    list
      .filter((item) => typeof item?.sessionKey === "string" && item.sessionKey)
      .map((item) => [item.sessionKey, item]),
  );
  const items = {};
  for (const key of keys) {
    const session = byKey.get(key);
    if (!session) continue;
    const target = chatTargetOfSession(session);
    if (!target) continue;
    const queries = [
      { around: Math.max(1, target.seq - 1), limit: 8 },
      { before: target.seq + 1, limit: 40 },
    ];
    for (const query of queries) {
      try {
        const out = await callAtom(cli, port, "chatHistory", {
          reqId: `session-item-${crypto.randomUUID()}`,
          room: target.room,
          ...query,
        }, 15000);
        const page = frameOf(out, "chatPage");
        const item = itemFromChatEvents(page.events, key, target.room);
        if (item) {
          items[key] = item;
          break;
        }
      } catch {}
    }
  }
  return { items };
}

export async function readChatTargets(cli, port, sessionKeys) {
  return (await readSessionTargets(cli, port, sessionKeys)).targets;
}

export function sanitizeSessions(rawSessions, assistants, supersededKeys = new Set()) {
  const out = [];
  const seen = new Set();
  const hidden = supersededKeys instanceof Set ? supersededKeys : new Set(supersededKeys);
  for (const item of Array.isArray(rawSessions) ? rawSessions : []) {
    const task = item?.task;
    if (!task || typeof task !== "object") continue;
    const sessionKey = typeof item?.sessionKey === "string" ? item.sessionKey.trim() : "";
    if (!sessionKey || seen.has(sessionKey) || hidden.has(sessionKey)) continue;
    const bot = sessionBot(assistants, task);
    if (!bot) continue;
    const lastActivityAt =
      Number.isFinite(item?.updatedAt) && item.updatedAt > 0 ? item.updatedAt : 0;
    if (!lastActivityAt) continue;
    const chatTarget = chatTargetOfSession(item);
    const chatRoom = chatTarget?.room || "";
    const chatSeq = chatTarget?.seq || 0;
    const flow = flowOfSession(item);
    seen.add(sessionKey);
    out.push({
      sessionKey,
      title: typeof item?.title === "string" ? item.title : "",
      agent: typeof item?.agent === "string" ? item.agent : "",
      model: typeof item?.model === "string" ? item.model : "",
      effort: typeof item?.effort === "string" ? item.effort : "",
      status: sessionStatusOf(item),
      updatedAt: lastActivityAt,
      lastActivityAt,
      botId: String(bot.id ?? ""),
      botName: String(bot.name ?? bot.id ?? ""),
      executor: taskExecutor(task),
      dispatcher: typeof task?.dispatcher === "string" ? task.dispatcher : "",
      chatRoom,
      chatSeq,
      doerRoom: flow?.doerRoom || "",
      doerSeq: flow?.doerSeq || 0,
      phase: flow?.phase || "",
      taskAt: flow?.taskAt || 0,
      createdAt: flow?.createdAt || 0,
      completedAt: flow?.completedAt || 0,
      returnedAt: flow?.returnedAt || 0,
      returned: flow?.returned === true,
      ...(positiveNumber(task?.record) || positiveNumber(task?.origin?.taskRecord) || positiveNumber(task?.origin?.seq)
        ? { taskRecord: positiveNumber(task?.record) || positiveNumber(task?.origin?.taskRecord) || positiveNumber(task?.origin?.seq) }
        : {}),
    });
  }
  return out;
}

const SHELL_CHAT_OPEN_TIMEOUT_MS = 6000;
const SHELL_NOT_ATTACHED_RE = /no '[^']*' shell attached|no shell attached/i;

async function shellOpOverWebSocket(port, frame, { env, wsImpl = globalThis.WebSocket, timeoutMs }) {
  if (typeof wsImpl !== "function") return null;
  let token = "";
  try {
    token = (await fs.readFile(
      path.join(mirasimHome(env), "run", `local-${port}.token`),
      "utf8",
    )).trim();
  } catch {
    return { ok: false, error: "无法读取 Mira 本机访问令牌" };
  }
  if (!token) return { ok: false, error: "Mira 本机访问令牌为空" };

  return await new Promise((resolve) => {
    let settled = false;
    let ws = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {}
      resolve(value);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: "打开话题响应超时" }),
      timeoutMs,
    );
    try {
      ws = new wsImpl(
        `ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`,
      );
    } catch (error) {
      finish({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    ws.addEventListener("open", () => {
      try {
        ws.send(JSON.stringify(frame));
      } catch (error) {
        finish({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }, { once: true });
    ws.addEventListener("error", () => {
      finish({ ok: false, error: "无法连接 Mira 本机宿主" });
    }, { once: true });
    ws.addEventListener("close", () => {
      finish({ ok: false, error: "Mira 本机连接提前关闭" });
    }, { once: true });
    ws.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message?.type === "shellOp" && message?.op === "interact") {
        const inner = message.result && typeof message.result === "object"
          ? message.result
          : null;
        const ok = message.ok === true && inner?.ok !== false;
        finish({
          ok,
          error: ok
            ? ""
            : String(
              message.error || inner?.error || message.message || "打开话题未成功",
            ),
          data: inner?.data,
          result: inner,
        });
        return;
      }
      if (message?.type === "error" && !message.clientRef && !message.reqId) {
        finish({
          ok: false,
          error: message.message || "Mira 拒绝了打开话题请求",
        });
      }
    });
  });
}

const SHELL_TRANSPORT_FAILED_RE = /no '[^']*' shell attached|no shell attached|shell unreachable|无法连接 Mira 本机宿主|无法读取 Mira 本机访问令牌|访问令牌为空|通信通道不可用|transportFailed/i;

async function requestShellChatOpen(
  cli,
  port,
  { shell, target, place, command = "chat.open" },
  { env, wsImpl = globalThis.WebSocket, timeoutMs },
) {
  const args = { action: "ui", command, value: place };
  const direct = await shellOpOverWebSocket(
    port,
    {
      type: "shellOp",
      op: "interact",
      ...(shell ? { shell } : {}),
      ...(target ? { target } : {}),
      args,
    },
    { env, wsImpl, timeoutMs },
  );
  if (direct?.ok) return direct;
  if (direct?.transportFailed === true || SHELL_TRANSPORT_FAILED_RE.test(String(direct?.error || ""))) {
    // 只有桌面原生主窗口（shell 为空）且连接未建立/没有壳时才允许 CLI 回退；
    // 超时类错误不重放，避免宿主已执行而重复打开。
    if (!shell) {
      return await requestShellChatOpenViaCli(cli, port, args, { shell, target, timeoutMs })
        ?? direct;
    }
    return direct;
  }
  if (direct) return direct;
  if (!shell) {
    return await requestShellChatOpenViaCli(cli, port, args, { shell, target, timeoutMs });
  }
  return { ok: false, error: "打开话题通道不可用" };
}

async function requestShellChatOpenViaCli(cli, port, args, { shell, target, timeoutMs }) {
  try {
    const atomArgs = {
      op: "interact",
      args,
      ...(shell ? { shell } : {}),
      ...(target ? { target } : {}),
    };
    const out = await cli.runJson(
      [
        "--port",
        String(port),
        "call",
        "shellOp",
        "--args",
        JSON.stringify(atomArgs),
      ],
      timeoutMs,
    );
    const frame = Array.isArray(out?.frames)
      ? out.frames.find((item) => item?.type === "shellOp")
      : out?.type === "shellOp"
        ? out
        : null;
    if (!frame) {
      return { ok: false, error: out?.error || "打开话题没有收到宿主响应" };
    }
    const inner = frame.result && typeof frame.result === "object" ? frame.result : null;
    const ok = frame.ok === true && inner?.ok !== false;
    return {
      ok,
      error: ok ? "" : String(frame.error || inner?.error || "打开话题未成功"),
      data: inner?.data,
      result: inner,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function friendlyChatOpenError(lastError, fallbackMessage, isPhone, { allDetachedForDesktopClient = false } = {}) {
  if (!isPhone && allDetachedForDesktopClient) {
    return "当前网页客户端未注册可跳转的桌面壳，已避免在电脑桌面弹窗。请点「会话」在当前页打开会话，或到桌面端查看话题。";
  }
  const text = String(lastError || "").trim();
  if (isPhone) {
    if (!text || SHELL_NOT_ATTACHED_RE.test(text)) {
      return "手机端暂未找到在线的聊天跳转通道，请保持手机 Mira 在前台联网后重试，或点「会话」打开。";
    }
    if (/超时|did not answer within/i.test(text)) {
      return "手机端打开话题响应超时，请确认手机 Mira 在前台后重试。";
    }
    return `手机端打开话题失败：${text.slice(0, 120)}`;
  }
  if (!text) return fallbackMessage;
  return `${fallbackMessage}（${text.slice(0, 120)}）`;
}

function cssAttrValue(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function defaultMobileSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function openMobileNativeViaInteract(
  port,
  { room: rawRoom, seq: rawSeq = 0, openThread = false, shellName = "mobile", timeoutMs = SHELL_CHAT_OPEN_TIMEOUT_MS, sleepImpl = defaultMobileSleep } = {},
  { env, wsImpl } = {},
) {
  const room = typeof rawRoom === "string" ? rawRoom.trim() : "";
  const seq = Number.isInteger(Number(rawSeq)) && Number(rawSeq) > 0 ? Number(rawSeq) : 0;
  if (!room) return { ok: false, noShell: false, error: "缺少目标房间地址。" };
  const opts = { env, wsImpl, timeoutMs: Math.min(Math.max(Number(timeoutMs) || 6000, 2000), 8000) };

  const call = async (args) => {
    const res = await shellOpOverWebSocket(
      port,
      { type: "shellOp", op: "interact", shell: shellName, args },
      opts,
    );
    if (!res) return { ok: false, noShell: true, matched: 0, elements: [], error: "手机端通信通道不可用" };
    const inner = res.result && typeof res.result === "object" ? res.result : {};
    const errText = String(res.error || inner.error || "");
    const noShell = SHELL_NOT_ATTACHED_RE.test(errText) || /no shell attached/i.test(errText);
    return {
      ok: res.ok === true && inner.ok !== false,
      noShell,
      matched: Number.isFinite(Number(inner.matched)) ? Number(inner.matched) : 0,
      elements: Array.isArray(inner.elements) ? inner.elements : [],
      text: typeof inner.text === "string" ? inner.text : "",
      error: errText,
    };
  };
  const doRead = (selector) => call({ action: "read", selector });
  const doClick = (selector) => call({ action: "click", selector });
  const doList = (selector) => call({ action: "list", ...(selector ? { selector } : {}) });

  const fail = (msg, noShell = false) => ({ ok: false, noShell, shellAttached: !noShell, error: msg });

  const navTabSel = 'nav button[data-mx-tab="chats"]';
  const navRead = await doRead(navTabSel);
  if (navRead.noShell) return fail("手机端暂未连接在线（请保持手机 Mira 在前台联网）", true);
  if (!navRead.ok || navRead.matched < 1) {
    return fail("手机端当前不在主聊天界面，未能找到底部「消息」入口；请先切到「消息」页再试，或点「会话」直接打开会话");
  }

  const navClick = await doClick(navTabSel);
  if (navClick.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台联网后重试", true);
  if (!navClick.ok) return fail("手机端切换「消息」列表未成功，请重试或点「会话」");
  await sleepImpl(220);

  const findFilterTab = async (labelPrefix) => {
    const re = labelPrefix === "话题" ? /^话题/ : /^全部/;
    const pick = (listed) => (Array.isArray(listed?.elements) ? listed.elements : [])
      .find((item) => item && item.role === "tab" && re.test(String(item.text || "").trim()));
    const kinds = await doList("[data-mx-kinds]");
    const fromKinds = pick(kinds);
    if (fromKinds?.selector) return fromKinds.selector;
    const section = await doList("section:nth-of-type(1)");
    const fromSection = pick(section);
    return fromSection?.selector || "";
  };

  const clickFilterTab = async (labelPrefix) => {
    const selector = await findFilterTab(labelPrefix);
    if (selector) return await doClick(selector);
    const kindSelector = labelPrefix === "话题"
      ? '[data-mx-kind="thread"]'
      : '[data-mx-kind="all"]';
    const clicked = await doClick(kindSelector);
    if (!clicked.noShell && clicked.ok && clicked.matched < 1) {
      return { ...clicked, ok: false };
    }
    return clicked;
  };

  const unverifiedResult = () => ({
    ok: false,
    noShell: false,
    shellAttached: true,
    code: "mobile_thread_unverified",
    error: "已在手机端执行跳转，但未能确认已进入目标话题视图。请在手机「消息」页确认，或直接点「会话」打开任务会话。",
  });
  let clickedUnverified = false;

  const threadViewPresent = async () => {
    const v = await doRead("[data-chat-thread-view], [data-chat-thread-panel]");
    return v.ok && v.matched >= 1;
  };

  const waitForSelectorMatch = async (selector, tries = 4, intervalMs = 160) => {
    for (let i = 0; i < tries; i += 1) {
      const r = await doRead(selector);
      if (r.noShell) return { noShell: true, matched: 0 };
      if (r.ok && r.matched >= 1) return { ok: true, matched: r.matched };
      if (i + 1 < tries) await sleepImpl(intervalMs);
    }
    return { ok: false, matched: 0 };
  };

  if (openThread && seq > 0) {
    const topicTabClick = await clickFilterTab("话题");
    if (topicTabClick.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
    if (topicTabClick.ok) await sleepImpl(220);

    const threadItemSel = `[data-chat-thread-item="${cssAttrValue(`${room}#${seq}`)}"]`;
    let found = await waitForSelectorMatch(threadItemSel, 4, 160);
    if (!found.noShell && !found.ok) {
      // 话题列表若被「未读」过滤，切回「全部」再查
      const threadsScope = await doList("[data-chat-threads]");
      const allChip = threadsScope.elements.find((item) => item && String(item.text || "").trim() === "全部");
      if (allChip?.selector) {
        await doClick(allChip.selector);
        await sleepImpl(180);
      }
      found = await waitForSelectorMatch(threadItemSel, 3, 160);
    }
    for (let pageTry = 0; pageTry < 2 && !found.noShell && !found.ok; pageTry += 1) {
      const earlier = await doRead("[data-chat-threads-earlier]");
      if (!earlier.ok || earlier.matched < 1) break;
      await doClick("[data-chat-threads-earlier]");
      await sleepImpl(320);
      found = await waitForSelectorMatch(threadItemSel, 2, 160);
    }
    if (found.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);

    if (found.ok) {
      const itemClick = await doClick(threadItemSel);
      if (itemClick.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
      if (itemClick.ok && itemClick.matched >= 1) {
        await sleepImpl(280);
        const verified = await threadViewPresent();
        if (verified) return { ok: true, route: "mobile-thread-item", verified: true };
        clickedUnverified = true;
      }
    }
  }

  // Fallback: open target room in 消息 list, then click thread summary bar
  const allTabClick = await clickFilterTab("全部");
  if (allTabClick.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
  if (allTabClick.ok) await sleepImpl(180);
  const roomRowSel = `[data-chat-room-row="${cssAttrValue(room)}"]`;
  const roomFound = await waitForSelectorMatch(roomRowSel, 4, 180);
  if (roomFound.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
  if (!roomFound.ok) {
    if (clickedUnverified) return unverifiedResult();
    return fail("手机端消息列表中未找到对应房间，可在手机「消息」页搜索进入，或点「会话」直接打开任务会话");
  }
  const roomClick = await doClick(roomRowSel);
  if (roomClick.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
  if (!roomClick.ok || roomClick.matched < 1) {
    return fail("手机端打开对应房间未成功，请重试或点「会话」直接打开会话");
  }
  await sleepImpl(300);

  if (openThread && seq > 0) {
    const summarySel = `[data-chat-thread-summary="${seq}"]`;
    const summaryFound = await waitForSelectorMatch(summarySel, 4, 180);
    if (summaryFound.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
    if (summaryFound.ok) {
      const sumClick = await doClick(summarySel);
      if (sumClick.noShell) return fail("手机端连接已断开，请保持手机 Mira 在前台后重试", true);
      if (sumClick.ok && sumClick.matched >= 1) {
        await sleepImpl(220);
        const verified = await threadViewPresent();
        if (verified) return { ok: true, route: "mobile-room-thread-summary", verified: true };
      }
    }
    return unverifiedResult();
  }

  return { ok: true, route: "mobile-room", verified: true };
}

async function openChatPlace(
  cli,
  port,
  place,
  fallbackMessage,
  { display = "", shell = "", env, wsImpl, timeoutMs = SHELL_CHAT_OPEN_TIMEOUT_MS } = {},
) {
  const cleanShell = typeof shell === "string" ? shell.trim() : "";
  const isPhone = display === "phone" || cleanShell === "mobile";
  const shells = [];
  const pushShell = (value) => {
    if (!shells.includes(value)) shells.push(value);
  };
  if (isPhone) {
    const canTryMobileNative = !cleanShell || cleanShell === "mobile";
    if (canTryMobileNative) {
      const tm = /^([^#]+)#(\d+)(?:\/(?:thread|beside))?$/.exec(String(place || ""));
      const nativeRoom = tm ? tm[1] : String(place || "").trim();
      const nativeSeq = tm ? Number(tm[2]) : 0;
      const nativeRes = await openMobileNativeViaInteract(
        port,
        { room: nativeRoom, seq: nativeSeq, openThread: nativeSeq > 0, timeoutMs },
        { env: env || cli?.env || process.env, wsImpl },
      );
      if (nativeRes.ok) return { ok: true, route: nativeRes.route };
      if (!nativeRes.noShell) {
        return { ok: false, code: "open_chat_failed", message: nativeRes.error || "手机端未能打开目标话题，可点「会话」直接打开会话。" };
      }
      if (cleanShell === "mobile") {
        return { ok: false, code: "open_chat_failed", message: friendlyChatOpenError(nativeRes.error, fallbackMessage, true) };
      }
    }
    if (cleanShell && cleanShell !== "desktop" && cleanShell !== "native" && cleanShell !== "mobile") {
      pushShell(cleanShell);
    }
    pushShell("desktop-client");
  } else if (cleanShell) {
    pushShell(cleanShell);
  } else {
    pushShell("");
  }

  const places = [place];
  if (place.endsWith("/thread")) {
    const jumpPlace = place.slice(0, -"/thread".length);
    if (jumpPlace && !places.includes(jumpPlace)) places.push(jumpPlace);
  }

  const envValue = env || cli?.env || process.env;
  let lastError = "";
  for (const shellCandidate of shells) {
    const target = shellCandidate ? undefined : "main";
    for (const placeCandidate of places) {
      const res = await requestShellChatOpen(
        cli,
        port,
        { shell: shellCandidate || undefined, target, place: placeCandidate },
        { env: envValue, wsImpl, timeoutMs },
      );
      if (res.ok) return { ok: true };
      lastError = res.error || lastError;
      if (SHELL_NOT_ATTACHED_RE.test(lastError)) break;
    }
  }
  const desktopClientDetached = cleanShell === "desktop-client"
    && SHELL_NOT_ATTACHED_RE.test(lastError);
  return {
    ok: false,
    code: "open_chat_failed",
    message: friendlyChatOpenError(lastError, fallbackMessage, isPhone, {
      allDetachedForDesktopClient: desktopClientDetached,
    }),
  };
}

function itemNoFromArgs(itemNo, itemId) {
  const direct = positiveNumber(itemNo);
  if (direct) return direct;
  if (typeof itemId === "string") {
    const match = /^T-(\d+)$/i.exec(itemId.trim());
    if (match) return positiveNumber(Number(match[1]));
  }
  return 0;
}

function friendlyItemOpenError(lastError, itemNo, isPhone) {
  const text = String(lastError || "").trim();
  if (isPhone) {
    if (!text || SHELL_NOT_ATTACHED_RE.test(text)) {
      return "手机端暂未找到在线的事项跳转通道，请保持手机 Mira 在前台联网后重试。";
    }
    if (/超时|did not answer within/i.test(text)) {
      return `手机端打开事项 T-${itemNo} 响应超时，请确认手机 Mira 在前台后重试。`;
    }
    return `手机端打开事项 T-${itemNo} 失败：${text.slice(0, 120)}`;
  }
  if (!text) return `无法打开事项 T-${itemNo} 页面。`;
  return `无法打开事项 T-${itemNo} 页面（${text.slice(0, 120)}）`;
}

async function readItemRouteState(port, targetInfo, opts) {
  const readOne = (command) => shellOpOverWebSocket(
    port,
    {
      type: "shellOp",
      op: "interact",
      ...(targetInfo.shell ? { shell: targetInfo.shell } : {}),
      ...(targetInfo.target ? { target: targetInfo.target } : {}),
      args: { action: "ui", command, value: "" },
    },
    opts,
  );
  const [chatState, placeState] = await Promise.all([
    readOne("chat.state"),
    readOne("place.state"),
  ]);
  return { chatState, placeState };
}

export async function openItemPage(
  cli,
  port,
  { itemNo: rawItemNo, itemId = "", room: hintRoom = "", seq: hintSeq = 0, display = "", shell = "", wsImpl, env, timeoutMs = SHELL_CHAT_OPEN_TIMEOUT_MS } = {},
) {
  const itemNo = itemNoFromArgs(rawItemNo, itemId);
  if (!itemNo) {
    return { ok: false, code: "invalid", message: "缺少有效的正式事项编号（T 编号）。" };
  }

  let resolved = null;
  let lookupFailed = false;
  try {
    const out = await callAtom(cli, port, "chatItems", {
      reqId: `open-item-${crypto.randomUUID()}`,
      lookupNos: [itemNo],
    }, 15000);
    const frame = frameOf(out, "chatItemList");
    if (frame.ok === false) {
      lookupFailed = true;
    } else {
      const refs = Array.isArray(frame.refs) ? frame.refs : [];
      const hit = refs.find((entry) =>
        Number(entry?.no) === itemNo
        && typeof entry?.room === "string"
        && Boolean(entry.room.trim())
        && Number.isInteger(Number(entry.seq))
        && Number(entry.seq) > 0
      );
      if (!hit) {
        return {
          ok: false,
          code: "item_not_found",
          itemNo,
          message: `未找到事项 T-${itemNo} 的页面位置（事项可能已删除或不在当前空间），不会改开话题或会话。`,
        };
      }
      resolved = { room: hit.room.trim(), seq: Number(hit.seq) };
    }
  } catch {
    lookupFailed = true;
  }

  if (!resolved && lookupFailed) {
    const fallbackRoom = typeof hintRoom === "string" ? hintRoom.trim() : "";
    const fallbackSeq = positiveNumber(hintSeq);
    if (fallbackRoom && fallbackSeq) resolved = { room: fallbackRoom, seq: fallbackSeq };
  }
  if (!resolved) {
    return {
      ok: false,
      code: "item_not_found",
      itemNo,
      message: `无法确认事项 T-${itemNo} 的页面地址。`,
    };
  }

  const cleanShell = typeof shell === "string" ? shell.trim() : "";
  const isPhone = display === "phone" || cleanShell === "mobile";
  const shells = [];
  const pushShell = (value) => {
    if (!shells.includes(value)) shells.push(value);
  };
  if (isPhone) {
    if (cleanShell && cleanShell !== "desktop" && cleanShell !== "native") pushShell(cleanShell);
    pushShell("desktop-client");
    pushShell("mobile");
  } else if (cleanShell) {
    pushShell(cleanShell);
  } else {
    pushShell("");
  }

  const opts = { env: env || cli?.env || process.env, wsImpl, timeoutMs };
  const threadPlace = `${resolved.room}#${resolved.seq}/thread`;
  const besidePlace = `${resolved.room}#${resolved.seq}/beside`;
  const plainPlace = `${resolved.room}#${resolved.seq}`;
  let lastError = "";

  const sendUi = (shellName, target, command, place) =>
    requestShellChatOpen(
      cli,
      port,
      { shell: shellName || undefined, target, place, command },
      opts,
    );

  if (isPhone && (!cleanShell || cleanShell === "mobile")) {
    const nativeRes = await openMobileNativeViaInteract(
      port,
      { room: resolved.room, seq: resolved.seq, openThread: true, timeoutMs },
      { env: opts.env, wsImpl },
    );
    if (nativeRes.ok) {
      return { ok: true, itemNo, itemId: `T-${itemNo}`, room: resolved.room, seq: resolved.seq, route: "item-page-mobile" };
    }
    if (!nativeRes.noShell) {
      return { ok: false, code: "open_item_failed", itemNo, message: nativeRes.error || `无法打开手机事项 T-${itemNo} 页面。` };
    }
  }
  const phoneShells = isPhone && cleanShell === "mobile"
    ? []
    : shells.filter((s) => s !== "mobile");
  for (const shellCandidate of phoneShells) {
    const target = shellCandidate ? undefined : "main";
    const placeRes = await sendUi(shellCandidate, target, "place.open", "items");
    const placeOpened = placeRes.ok;
    const candidates = placeOpened
      ? (isPhone ? [threadPlace, plainPlace] : [besidePlace, threadPlace, plainPlace])
      : [plainPlace, threadPlace];

    for (const place of candidates) {
      const res = await sendUi(shellCandidate, target, "chat.open", place);
      if (!res.ok) {
        lastError = res.error || lastError;
        if (SHELL_NOT_ATTACHED_RE.test(lastError)) break;
        continue;
      }

      const routeMode = placeOpened && !isPhone ? "item-page" : "item-thread";
      if (placeOpened && place !== plainPlace) {
        try {
          const { chatState, placeState } = await readItemRouteState(
            port,
            { shell: shellCandidate, target },
            opts,
          );
          const chatData = chatState?.data;
          const placeData = placeState?.data;
          if (chatData && typeof chatData === "object" && "thread" in chatData) {
            const threadMatches = Number(chatData.thread) === resolved.seq
              && String(chatData.threadRoom || chatData.room || "") === resolved.room;
            const placeMatches = isPhone || !placeData || placeData.place === "items";
            if (!threadMatches || !placeMatches) {
              await sendUi(shellCandidate, target, "place.open", "items");
              const retry = await sendUi(shellCandidate, target, "chat.open", isPhone ? threadPlace : besidePlace);
              if (!retry.ok) {
                lastError = retry.error || lastError;
                continue;
              }
            }
          }
        } catch {}
      }
      return {
        ok: true,
        itemNo,
        itemId: `T-${itemNo}`,
        room: resolved.room,
        seq: resolved.seq,
        route: routeMode,
      };
    }
  }

  return {
    ok: false,
    code: "open_item_failed",
    itemNo,
    message: friendlyItemOpenError(lastError, itemNo, isPhone),
  };
}

export async function openChatCard(
  cli,
  port,
  { room, seq, display = "", shell = "", wsImpl, env } = {},
) {
  const roomValue = typeof room === "string" ? room.trim() : "";
  const seqValue = Number.isInteger(seq) && seq > 0 ? seq : 0;
  if (!roomValue || !seqValue) {
    return {
      ok: false,
      code: "invalid",
      message: "缺少要打开的任务卡片位置。",
    };
  }
  return openChatPlace(
    cli,
    port,
    `${roomValue}#${seqValue}/thread`,
    "无法打开任务话题。",
    { display, shell, wsImpl, env },
  );
}

const botDmRoomCache = new Map();

function directBotDmRoom(botUid, userId) {
  if (!botUid || !userId || !botUid.startsWith("ai-")) return "";
  return `dm-${[botUid, userId].sort().join("+")}`;
}

async function chatRoomExists(room, env = process.env) {
  try {
    const stat = await fs.stat(
      path.join(mirasimHome(env), "chat", "rooms", room),
    );
    return stat.isDirectory();
  } catch {
    return false;
  }
}

function roomFromDmResult(opened) {
  const candidates = [opened?.room, opened?.result?.room];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    if (candidate && typeof candidate === "object") {
      for (const key of ["id", "room"]) {
        if (typeof candidate[key] === "string" && candidate[key].trim()) {
          return candidate[key].trim();
        }
      }
    }
  }
  return "";
}

export async function openBotChat(
  cli,
  port,
  { id, uid, userId, roomExists = chatRoomExists, display = "", shell = "", wsImpl, env } = {},
) {
  const assistantId = typeof id === "string" ? id.trim() : "";
  if (!assistantId) {
    return {
      ok: false,
      code: "invalid",
      message: "缺少 Bot 标识。",
    };
  }
  try {
    let botUid = typeof uid === "string" ? uid.trim() : "";
    if (!botUid) {
      const current = await readAssistants(cli, port);
      const target = current.assistants.find(
        (assistant) => assistant?.id === assistantId || assistant?.uid === assistantId,
      );
      if (!target) {
        return {
          ok: false,
          code: "not-found",
          message: "Bot 已不存在，请刷新后重试。",
        };
      }
      botUid = typeof target.uid === "string" && target.uid.trim()
        ? target.uid.trim()
        : `ai-${assistantId}`;
    }
    const userUid = typeof userId === "string" ? userId.trim() : "";
    const cacheKey = userUid ? `${port}|${botUid}|${userUid}` : "";
    const cached = cacheKey ? botDmRoomCache.get(cacheKey) || "" : "";
    if (cached) {
      const opened = await openChatPlace(cli, port, cached, "无法打开 Bot 对话窗口。", { display, shell, wsImpl, env });
      if (opened.ok) return opened;
      botDmRoomCache.delete(cacheKey);
    }
    const guess = directBotDmRoom(botUid, userUid);
    if (guess && await roomExists(guess)) {
      const opened = await openChatPlace(cli, port, guess, "无法打开 Bot 对话窗口。", { display, shell, wsImpl, env });
      if (opened.ok) {
        botDmRoomCache.set(cacheKey, guess);
        return opened;
      }
    }
    const resolved = await cli.runJson(
      ["--port", String(port), "chat", "dm", botUid],
      20000,
    );
    if (resolved?.ok === false || resolved?.result?.ok === false) {
      return {
        ok: false,
        code: "open_bot_chat_failed",
        message: resolved?.error || resolved?.result?.error || "无法定位 Bot 对话。",
      };
    }
    const room = roomFromDmResult(resolved);
    if (!room) {
      return {
        ok: false,
        code: "open_bot_chat_failed",
        message: "无法定位 Bot 对话。",
      };
    }
    const opened = await openChatPlace(cli, port, room, "无法打开 Bot 对话窗口。", { display, shell, wsImpl, env });
    if (opened.ok && cacheKey) botDmRoomCache.set(cacheKey, room);
    return opened;
  } catch (error) {
    return {
      ok: false,
      code: "open_bot_chat_failed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export function chatTargetForSession(sessions, sessionKey) {
  const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
  if (!key) return null;
  const found = (Array.isArray(sessions) ? sessions : [])
    .find((session) => session?.sessionKey === key);
  if (
    !found
    || typeof found.chatRoom !== "string"
    || !found.chatRoom
    || !Number.isInteger(found.chatSeq)
    || found.chatSeq <= 0
  ) {
    return null;
  }
  return { room: found.chatRoom, seq: found.chatSeq };
}

export async function readSessions(cli, port, assistants) {
  const rows = await cli.runJson(
    ["--port", String(port), "sessions", "--limit", String(MAX_SESSIONS), "--full"],
    30000,
  );
  const list = Array.isArray(rows)
    ? rows
    : Array.isArray(rows?.sessions)
      ? rows.sessions
      : [];
  const succession = await readSessionSuccessionFiles();
  const supersededSessionKeys = computeSupersededSessionKeys(list, succession);
  return {
    sessions: sanitizeSessions(list, assistants, supersededSessionKeys),
    supersededSessionKeys,
    withoutTime: list.filter(
      (item) =>
        item?.task
        && (!Number.isFinite(item?.updatedAt) || item.updatedAt <= 0),
    ).length,
  };
}

export function avatarBlobRelativePath(sha256) {
  const hash = String(sha256 ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) return "";
  return `blobs/sha256/${hash.slice(0, 2)}/${hash.slice(2)}`;
}

export function imageMimeFromBytes(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length > 12
    && buf.toString("latin1", 0, 4) === "RIFF"
    && buf.toString("latin1", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return "";
}

export async function readAvatarDataUrl(sha256, env = process.env) {
  const rel = avatarBlobRelativePath(sha256);
  if (!rel) return "";
  try {
    const file = path.join(mirasimHome(env), "chat", rel);
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 1024 * 1024) return "";
    const bytes = await fs.readFile(file);
    const mime = imageMimeFromBytes(bytes);
    if (!mime) return "";
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch {
    return "";
  }
}

export function computeSupersededSessionKeys(
  rawSessions = [],
  { switchedTo = {}, chatSessions = {} } = {},
) {
  const superseded = new Set();
  const switched = switchedTo && typeof switchedTo === "object" ? switchedTo : {};
  for (const [from, to] of Object.entries(switched)) {
    if (from && typeof to === "string" && to.trim() && from !== to.trim()) {
      superseded.add(from);
    }
  }

  const groups = new Map();
  const ensureEntry = (key) => {
    if (!key) return null;
    const meta = chatSessions?.[key] && typeof chatSessions[key] === "object"
      ? chatSessions[key]
      : null;
    const room = typeof meta?.room === "string" ? meta.room.trim() : "";
    const thread = positiveNumber(meta?.thread);
    const groupKey = room && thread
      ? `thread:${room}#${thread}`
      : "";
    const existing = (groups.get(groupKey) || new Map()).get(key);
    const entry = existing || {
      key,
      groupKey,
      request: 0,
      at: 0,
      updatedAt: 0,
    };
    if (groupKey) {
      if (!groups.has(groupKey)) groups.set(groupKey, new Map());
      groups.get(groupKey).set(key, entry);
    }
    return entry;
  };

  for (const [key] of Object.entries(chatSessions || {})) {
    const entry = ensureEntry(key);
    if (!entry) continue;
    const meta = chatSessions[key];
    entry.request = positiveNumber(meta?.request);
    entry.at = Date.parse(meta?.at || "") || 0;
    entry.updatedAt = entry.at;
  }

  for (const item of Array.isArray(rawSessions) ? rawSessions : []) {
    const key = typeof item?.sessionKey === "string" ? item.sessionKey.trim() : "";
    if (!key) continue;
    const task = item?.task && typeof item.task === "object" ? item.task : null;
    const origin = task?.origin && typeof task.origin === "object" ? task.origin : null;
    const existingMeta = chatSessions?.[key];
    if (!existingMeta?.room || !existingMeta?.thread) {
      const room = typeof origin?.room === "string" ? origin.room.trim() : "";
      const thread = positiveNumber(task?.record) || positiveNumber(origin?.thread);
      if (room && thread) {
        const groupKey = `thread:${room}#${thread}`;
        if (!groups.has(groupKey)) groups.set(groupKey, new Map());
        const entry = { key, groupKey, request: 0, at: 0, updatedAt: 0 };
        groups.get(groupKey).set(key, entry);
      }
    } else {
      ensureEntry(key);
    }
    const groupKey = roomThreadGroupKey(existingMeta, task, origin);
    const bucket = groupKey ? groups.get(groupKey) : null;
    const entry = bucket?.get(key);
    if (entry) {
      entry.updatedAt = positiveNumber(item.updatedAt) || positiveNumber(item.sentAt);
      if (!entry.at) entry.at = entry.updatedAt;
    }
  }

  const rank = (entry) => [
    entry.request || 0,
    entry.at || 0,
    entry.updatedAt || 0,
    superseded.has(entry.key) ? 0 : 1,
  ];
  const compareRank = (a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i += 1) {
      if (ra[i] !== rb[i]) return ra[i] - rb[i];
    }
    return 0;
  };

  for (const group of groups.values()) {
    const entries = [...group.values()];
    if (entries.length < 2) continue;
    entries.sort(compareRank);
    const best = entries[entries.length - 1];
    for (const entry of entries.slice(0, -1)) {
      if (compareRank(entry, best) < 0) superseded.add(entry.key);
    }
  }
  return [...superseded];
}

function roomThreadGroupKey(meta, task, origin) {
  const room = typeof meta?.room === "string" ? meta.room.trim() : "";
  const thread = positiveNumber(meta?.thread);
  if (room && thread) return `thread:${room}#${thread}`;
  const taskRoom = typeof origin?.room === "string" ? origin.room.trim() : "";
  const taskThread = positiveNumber(task?.record) || positiveNumber(origin?.thread);
  return taskRoom && taskThread ? `thread:${taskRoom}#${taskThread}` : "";
}

export async function readSessionSuccessionFiles(env = process.env) {
  const home = mirasimHome(env);
  const readJson = async (file) => {
    try {
      return JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      return null;
    }
  };
  const [successionRaw, chatRaw] = await Promise.all([
    readJson(path.join(home, "session-succession.json")),
    readJson(path.join(home, "chat", "assistants", "sessions.json")),
  ]);
  return {
    switchedTo:
      successionRaw?.switchedTo && typeof successionRaw.switchedTo === "object"
        ? successionRaw.switchedTo
        : {},
    chatSessions:
      chatRaw?.sessions && typeof chatRaw.sessions === "object"
        ? chatRaw.sessions
        : {},
  };
}

export async function readSupersededSessionKeys(cli, port, env = process.env) {
  const [list, succession] = await Promise.all([
    readRawSessions(cli, port),
    readSessionSuccessionFiles(env),
  ]);
  return computeSupersededSessionKeys(list, succession);
}

const ATTENTION_LIMIT = 50;

function attentionSessionKey(item) {
  const taskKey = typeof item?.origin?.taskKey === "string"
    ? item.origin.taskKey.trim()
    : "";
  if (taskKey) return taskKey;
  return typeof item?.namedBy?.session === "string"
    ? item.namedBy.session.trim()
    : "";
}

export async function readAttention(cli, port) {
  const out = await callAtom(
    cli,
    port,
    "triageView",
    { reqId: `attention-${crypto.randomUUID()}` },
    15000,
  );
  const frame = frameOf(out, "triageView");
  const view = frame?.view && typeof frame.view === "object" ? frame.view : {};
  const rows = Array.isArray(view.pending) ? view.pending : [];
  const items = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    if (typeof raw.disposition === "string" && raw.disposition !== "pending") continue;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) continue;
    const origin = raw.origin && typeof raw.origin === "object" ? raw.origin : null;
    const thread = positiveNumber(origin?.thread);
    const oneLineSummary = typeof raw.oneLineSummary === "string" ? raw.oneLineSummary.trim() : "";
    const sideQuestion = typeof raw.sideQuestion === "string" ? raw.sideQuestion.trim() : "";
    const roomName = typeof origin?.roomName === "string" ? origin.roomName.trim() : "";
    const taskRecord =
      positiveNumber(origin?.taskRecord)
      || (origin?.taskKey ? positiveNumber(origin?.thread) : 0);
    const actions = sanitizeAttentionActions(raw.actions);
    const suggestedReplies = (Array.isArray(raw.suggestedReplies) ? raw.suggestedReplies : [])
      .map((entry) => ({
        id: typeof entry?.id === "string" ? entry.id : "",
        label: typeof entry?.label === "string" ? entry.label.trim() : "",
        text: typeof entry?.text === "string" ? entry.text : "",
      }))
      .filter((entry) => entry.label && entry.text)
      .slice(0, 4);
    items.push({
      id,
      title: typeof raw.title === "string" ? raw.title : "",
      summary: typeof raw.summary === "string" ? raw.summary : "",
      whoUid: typeof raw.whoUid === "string" ? raw.whoUid.trim() : "",
      whoName: typeof raw.whoName === "string" ? raw.whoName.trim() : "",
      sessionKey: attentionSessionKey(raw),
      room: typeof origin?.room === "string" ? origin.room.trim() : "",
      seq: Number.isFinite(origin?.seq) && origin.seq > 0 ? origin.seq : 0,
      bucket: typeof raw.bucket === "string" ? raw.bucket : "",
      waitState: typeof raw.waitState === "string" ? raw.waitState : "",
      priority: Number.isFinite(raw.priority) ? raw.priority : 0,
      waitingSince: positiveNumber(raw.waitingSince),
      updatedAt: positiveNumber(raw.updatedAt),
      ...(thread ? { thread } : {}),
      ...(oneLineSummary ? { oneLineSummary: oneLineSummary.slice(0, 240) } : {}),
      ...(sideQuestion ? { sideQuestion: sideQuestion.slice(0, 240) } : {}),
      ...(roomName ? { roomName } : {}),
      ...(taskRecord ? { taskRecord } : {}),
      ...(raw.canReplyInline === true ? { canReplyInline: true } : {}),
      ...(actions.length ? { actions } : {}),
      ...(suggestedReplies.length ? { suggestedReplies } : {}),
    });
    if (items.length >= ATTENTION_LIMIT) break;
  }
  return { items, total: rows.length };
}

export function queuePromptPreview(prompt, maxChars = 80) {
  const text = String(prompt ?? "").trim();
  if (!text) return "";
  const wrapped = /verbatim — what they ask is what to do\):\s*\r?\n([\s\S]*?)(?:\r?\n\s*——|\r?\n\s*\(Answer\b|$)/.exec(text);
  const body = (wrapped ? wrapped[1] : text).replace(/\s+/g, " ").trim();
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : 80;
  return body.length > limit ? `${body.slice(0, limit)}…` : body;
}

export function summarizeQueueItems(items, limit = 5) {
  const list = Array.isArray(items) ? items : [];
  return list
    .slice(0, Math.max(1, limit))
    .map((item) => queuePromptPreview(item?.prompt ?? item?.text ?? item?.title ?? ""))
    .filter(Boolean);
}

export function createSessionQueueMonitor({
  env = process.env,
  WebSocketImpl = globalThis.WebSocket,
  readToken: customReadToken,
  subscribeTimeoutMs = 1200,
  connectTimeoutMs = 5000,
  maxSubscriptions = 120,
} = {}) {
  const clients = new Map();

  const readToken = customReadToken || (async (port) =>
    (await fs.readFile(
      path.join(mirasimHome(env), "run", `local-${port}.token`),
      "utf8",
    )).trim()
  );

  const notify = (client) => {
    for (const check of [...client.waiters]) check();
  };

  const sendFrame = (client, frame) => {
    try {
      if (client.ws && client.open && client.ws.readyState === 1) {
        client.ws.send(JSON.stringify(frame));
      }
    } catch {}
  };

  const ensureClient = (port) => {
    let client = clients.get(port);
    if (!client) {
      client = {
        port,
        ws: null,
        open: false,
        connecting: null,
        subscribed: new Map(),
        items: new Map(),
        waiters: new Set(),
      };
      clients.set(port, client);
    }
    return client;
  };

  const connect = (client) => {
    if (client.open && client.ws) return Promise.resolve(client);
    if (client.connecting) return client.connecting;
    if (typeof WebSocketImpl !== "function") {
      return Promise.reject(new Error("当前环境不支持 WebSocket"));
    }
    client.connecting = (async () => {
      const token = (await readToken(client.port)).trim();
      if (!token) throw new Error("Mira 本机访问令牌为空");
      const url = `ws://127.0.0.1:${client.port}/ws?token=${encodeURIComponent(token)}`;
      await new Promise((resolve, reject) => {
        let settled = false;
        const ws = new WebSocketImpl(url);
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error("连接 Mira 本机宿主超时"));
        }, connectTimeoutMs);
        client.ws = ws;
        client.open = false;
        ws.addEventListener("open", () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          client.open = true;
          client.connecting = null;
          for (const key of client.subscribed.keys()) {
            sendFrame(client, { type: "subscribe", sessionKey: key });
          }
          notify(client);
          resolve();
        });
        ws.addEventListener("message", (event) => {
          let message;
          try { message = JSON.parse(String(event.data)); } catch { return; }
          if (message?.type === "outbox" && typeof message.sessionKey === "string") {
            client.items.set(
              message.sessionKey,
              Array.isArray(message.items) ? message.items : [],
            );
            notify(client);
          }
        });
        ws.addEventListener("close", () => {
          client.open = false;
          client.connecting = null;
          client.items.clear();
          if (client.ws === ws) client.ws = null;
          notify(client);
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error("Mira 本机连接已关闭"));
          }
        });
        ws.addEventListener("error", () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            try { ws.close(); } catch {}
            reject(new Error("无法连接 Mira 本机宿主"));
          }
          notify(client);
        });
      });
      return client;
    })().catch((error) => {
      client.open = false;
      client.connecting = null;
      throw error;
    });
    return client.connecting;
  };

  const waitForKeys = (client, keys, timeoutMs) => {
    if (keys.every((key) => client.items.has(key))) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        client.waiters.delete(check);
        resolve();
      };
      const check = () => {
        if (keys.every((key) => client.items.has(key))) finish();
      };
      const timer = setTimeout(finish, timeoutMs);
      client.waiters.add(check);
    });
  };

  const pruneSubscriptions = (client) => {
    if (client.subscribed.size <= maxSubscriptions) return;
    const sorted = [...client.subscribed.entries()].sort((a, b) => a[1] - b[1]);
    const removeCount = client.subscribed.size - maxSubscriptions;
    for (const [key] of sorted.slice(0, removeCount)) {
      sendFrame(client, { type: "unsubscribe", sessionKey: key });
      client.subscribed.delete(key);
      client.items.delete(key);
    }
  };

  return {
    async readQueues(port, sessionKeys = []) {
      const keys = [...new Set(
        (Array.isArray(sessionKeys) ? sessionKeys : [])
          .map((key) => (typeof key === "string" ? key.trim() : ""))
          .filter(Boolean),
      )].slice(0, 100);
      if (!keys.length || !Number.isInteger(port) || port <= 0) return {};
      const client = ensureClient(port);
      try {
        await connect(client);
      } catch {
        const fallback = {};
        for (const key of keys) {
          const cached = client.items.get(key) || [];
          fallback[key] = {
            count: cached.length,
            previews: summarizeQueueItems(cached, 5),
          };
        }
        return fallback;
      }
      const now = Date.now();
      const freshKeys = keys.filter((key) => !client.subscribed.has(key));
      for (const key of keys) client.subscribed.set(key, now);
      pruneSubscriptions(client);
      for (const key of freshKeys) {
        sendFrame(client, { type: "subscribe", sessionKey: key });
      }
      await waitForKeys(client, keys, subscribeTimeoutMs);
      const out = {};
      for (const key of keys) {
        const items = client.items.get(key) || [];
        out[key] = {
          count: items.length,
          previews: summarizeQueueItems(items, 5),
        };
      }
      return out;
    },
    close() {
      for (const client of clients.values()) {
        client.open = false;
        try { client.ws?.close?.(); } catch {}
        client.ws = null;
        client.waiters.clear();
      }
      clients.clear();
    },
  };
}

function sanitizeAttentionActions(actions) {
  if (!Array.isArray(actions)) return [];
  return actions
    .map((action) => ({
      id: typeof action?.id === "string" ? action.id.trim() : "",
      label: typeof action?.label === "string" ? action.label.trim() : "",
      value: typeof action?.value === "string" ? action.value : "",
      kind: typeof action?.kind === "string" ? action.kind : "",
      risk: typeof action?.risk === "string" ? action.risk : "light",
    }))
    .filter((action) => action.id && action.label)
    .slice(0, 12);
}

function triageErrorMessage(code, fallback, summary = "") {
  const map = {
    invalid: "参数无效或回复内容为空",
    "not-found": "该待办已被处理或已不存在",
    forbidden: "当前账号无权处理该待办",
    io: "写入 Mira 消息失败，请稍后重试",
    answer: "回复投递失败，请到原话题确认后重试",
    "action-not-allowed": "该待办不支持此处理动作",
    "high-risk": "该操作风险较高，请到 Mira 收件箱确认后执行",
    pinned: "事项处于置顶状态，需先取消置顶",
  };
  if (map[code]) return map[code];
  const hostSummary = typeof summary === "string" ? summary.trim() : "";
  if (hostSummary) return hostSummary;
  return fallback.includes("重试") ? fallback : `${fallback}，请稍后重试`;
}

export async function replyAttentionItem(cli, port, { id, text } = {}) {
  const itemId = typeof id === "string" ? id.trim() : "";
  const body = typeof text === "string" ? text.trim() : "";
  if (!itemId) return { ok: false, code: "invalid", message: "缺少待办标识。" };
  if (!body) return { ok: false, code: "invalid", message: "请先输入回复内容。" };
  if (body.length > 8000) {
    return { ok: false, code: "invalid", message: "回复内容过长（最多 8000 字）。" };
  }
  try {
    const out = await callAtom(cli, port, "triageAct", {
      reqId: `triage-reply-${crypto.randomUUID()}`,
      act: { kind: "reply", id: itemId, text: body },
    }, 30000);
    const frame = frameOf(out, "triageActed");
    if (frame.ok !== true) {
      const code = frame.error || "reply-failed";
      return {
        ok: false,
        code,
        message: triageErrorMessage(code, "回复未送达", frame.summary),
      };
    }
    return {
      ok: true,
      id: itemId,
      message: frame.summary || "已回复并同步到原任务话题",
    };
  } catch (error) {
    return {
      ok: false,
      code: "reply-failed",
      message: `回复发送失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export async function actAttentionItem(cli, port, { id, action = "dismiss", actionId, reason } = {}) {
  const itemId = typeof id === "string" ? id.trim() : "";
  const actKind = typeof action === "string" && action.trim() ? action.trim() : "dismiss";
  if (!itemId) return { ok: false, code: "invalid", message: "缺少待办标识。" };
  if (actKind !== "dismiss" && actKind !== "choose") {
    return { ok: false, code: "action-not-allowed", message: "不支持的处理动作。" };
  }
  let unpinned = false;
  let pinCompensated = false;
  const compensatePin = async () => {
    if (!unpinned || pinCompensated) return null;
    pinCompensated = true;
    try {
      const out = await callAtom(cli, port, "triageAct", {
        reqId: `triage-act-${crypto.randomUUID()}`,
        act: { kind: "pin", id: itemId, pinned: true },
      }, 30000);
      const frame = frameOf(out, "triageActed");
      return frame?.ok === true;
    } catch {
      return false;
    }
  };
  const failWithPinCompensation = async (code, baseMessage) => {
    const restored = await compensatePin();
    if (restored === true) {
      return {
        ok: false,
        code,
        message: `${baseMessage}（已恢复原来的置顶状态）`,
        pinRestored: true,
      };
    }
    if (restored === false) {
      return {
        ok: false,
        code,
        message: `${baseMessage}（原置顶已取消且未能自动恢复，请需要时重新置顶）`,
        unpinned: true,
        pinRestored: false,
      };
    }
    return { ok: false, code, message: baseMessage };
  };
  try {
    const out = await callAtom(cli, port, "triageView", {
      reqId: `triage-check-${crypto.randomUUID()}`,
    }, 15000);
    const viewFrame = frameOf(out, "triageView");
    const rows = Array.isArray(viewFrame?.view?.pending) ? viewFrame.view.pending : [];
    const target = rows.find((row) =>
      row?.id === itemId
      && (!row.disposition || row.disposition === "pending"),
    );
    if (!target) {
      return {
        ok: false,
        code: "not-found",
        message: "该待办已被处理或已不存在，请刷新后查看。",
      };
    }
    const allowed = sanitizeAttentionActions(target.actions);
    let act;
    if (actKind === "dismiss") {
      const hasDismiss = !allowed.length || allowed.some((entry) =>
        entry.kind === "dismiss" || entry.id === "dismiss" || entry.value === "dismiss",
      );
      if (!hasDismiss) {
        return {
          ok: false,
          code: "action-not-allowed",
          message: triageErrorMessage("action-not-allowed", "处理未执行"),
        };
      }
      act = {
        kind: "dismiss",
        id: itemId,
        ...(typeof reason === "string" && reason.trim() ? { reason: reason.trim() } : {}),
      };
    } else {
      const wanted = typeof actionId === "string" ? actionId.trim() : "";
      const match = wanted
        ? allowed.find((entry) => entry.id === wanted || entry.value === wanted)
        : null;
      if (!match) {
        return {
          ok: false,
          code: "action-not-allowed",
          message: "该处理动作不属于当前待办事项，未执行。",
        };
      }
      if (match.risk === "high") {
        return {
          ok: false,
          code: "high-risk",
          message: triageErrorMessage("high-risk", "处理未执行"),
        };
      }
      act = { kind: "choose", id: itemId, actionId: match.id };
    }
    const runTriageAct = async (action) => {
      const acted = await callAtom(cli, port, "triageAct", {
        reqId: `triage-act-${crypto.randomUUID()}`,
        act: action,
      }, 30000);
      return frameOf(acted, "triageActed");
    };
    const unpinOnce = async () => {
      const unpinFrame = await runTriageAct({ kind: "pin", id: itemId, pinned: false });
      if (unpinFrame?.ok === true) return null;
      const code = unpinFrame?.error || "pinned";
      return {
        ok: false,
        code,
        message: triageErrorMessage(code, "取消置顶未成功，请点「重试」再试一次", unpinFrame?.summary),
      };
    };

    const targetPinned = target.pinned === true || Number(target.pinnedAt) > 0;
    if (actKind === "dismiss" && targetPinned) {
      const unpinError = await unpinOnce();
      if (unpinError) return unpinError;
      unpinned = true;
    }
    let frame = await runTriageAct(act);
    if (actKind === "dismiss" && frame?.ok !== true && frame?.error === "pinned" && !unpinned) {
      const unpinError = await unpinOnce();
      if (unpinError) return unpinError;
      unpinned = true;
      frame = await runTriageAct(act);
    }
    const wasPinned = targetPinned || unpinned;
    if (frame?.ok !== true) {
      const code = frame?.error || "act-failed";
      if (actKind === "dismiss" && unpinned && code === "not-found") {
        return {
          ok: true,
          id: itemId,
          action: actKind,
          unpinned: true,
          ...(wasPinned ? { wasPinned: true } : {}),
          message: "已知道了",
        };
      }
      return await failWithPinCompensation(
        code,
        triageErrorMessage(code, "待办处理失败，请点「重试」再试一次", frame?.summary),
      );
    }
    return {
      ok: true,
      id: itemId,
      action: actKind,
      ...(unpinned ? { unpinned: true } : {}),
      ...(actKind === "dismiss" && wasPinned ? { wasPinned: true } : {}),
      message: frame.summary || (actKind === "dismiss" ? "已知道了" : "已处理"),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return await failWithPinCompensation("act-failed", `待办处理失败：${detail}`);
  }
}

const ATOM_REPLY_TYPES = {
  triageView: "triageView",
  triageAct: "triageActed",
  chatDelegations: "chatDelegationList",
  getTurnFacts: "turnFacts",
  getTrafficStats: "trafficStats",
  chatHistory: "chatPage",
  chatItems: "chatItemList",
};

export async function callAtomsBatch(cli, port, requests, { timeoutMs = 15000 } = {}) {
  const list = Array.isArray(requests) ? requests.filter((r) => r?.atom) : [];
  if (!list.length) return [];
  const prepared = list.map((req) => {
    const args = { ...(req.args || {}) };
    if (!args.reqId) args.reqId = `batch-${crypto.randomUUID()}`;
    return { atom: req.atom, args, replyType: ATOM_REPLY_TYPES[req.atom] || `${req.atom}` };
  });
  const env = cli?.env || process.env;
  const canSocket = env.MIRASIM_BRIDGE_TRANSPORT !== "cli"
    && typeof globalThis.WebSocket === "function";

  if (!canSocket) {
    return await Promise.all(prepared.map(async (req) => {
      try {
        const out = await callAtom(cli, port, req.atom, req.args, timeoutMs);
        return frameOf(out, req.replyType) || null;
      } catch {
        return null;
      }
    }));
  }

  const token = (await fs.readFile(
    path.join(mirasimHome(env), "run", `local-${port}.token`),
    "utf8",
  )).trim();
  if (!token) throw new Error("Mira 本机访问令牌为空");

  return await new Promise((resolve, reject) => {
    const results = new Array(prepared.length).fill(null);
    const pending = new Map(prepared.map((req, index) => [req.args.reqId, { index, replyType: req.replyType }]));
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`,
    );
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (error && pending.size === prepared.length) reject(error);
      else resolve(results);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    ws.addEventListener("open", () => {
      try {
        for (const req of prepared) {
          ws.send(JSON.stringify({ type: req.atom, ...req.args }));
        }
      } catch (error) {
        finish(error);
      }
    }, { once: true });
    ws.addEventListener("error", () => {
      finish(new Error("无法连接 Mira 本机宿主"));
    }, { once: true });
    ws.addEventListener("close", () => {
      finish(new Error("Mira 本机连接已关闭"));
    }, { once: true });
    ws.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const key = message?.reqId;
      if (!key || !pending.has(key)) return;
      const entry = pending.get(key);
      pending.delete(key);
      if (message.type === entry.replyType) results[entry.index] = message;
      if (pending.size === 0) finish(null);
    });
  });
}

export function cleanInlineText(text, maxLen = 110) {
  let value = typeof text === "string" ? text : "";
  value = value
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*`~]+/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(value);
  if (maxLen > 0 && chars.length > maxLen) return `${chars.slice(0, maxLen).join("")}…`;
  return value;
}

function shortPathTail(value) {
  const cleaned = value.replace(/…$/, "").trim();
  if (!/[:\\/]/.test(cleaned)) return cleaned;
  const parts = cleaned.split(/[\\/]+/).filter(Boolean);
  return parts.slice(-2).join("/") || cleaned;
}

export function formatPlanPosition(plan) {
  if (!plan || !Number.isFinite(plan.total) || plan.total < 2) {
    return { short: "", full: "" };
  }
  const total = Math.floor(plan.total);
  const done = Math.max(0, Math.floor(Number(plan.done) || 0));
  if (done >= total) {
    return { short: `${total}/${total} 步`, full: `${total} 步都做完了，在收尾` };
  }
  const n = Math.min(done + 1, total);
  const now = cleanInlineText(plan.now, 80);
  return {
    short: `${n}/${total} 步`,
    full: now ? `第 ${n}/${total} 步：${now}` : `第 ${n}/${plan.total} 步`,
  };
}

const LIVE_SUMMARY_MAX_WEIGHT = 48;
const LIVE_CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
const LIVE_HAN_RE = /\p{Script=Han}/u;
const LIVE_KANA_RE = /[\u3040-\u30ff]/;

function stripMdLine(text) {
  return String(text || "")
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function hbSummary(text) {
  if (typeof text !== "string" || !text.trim()) return "";
  const lines = text
    .split("\n")
    .map((line) => (/^\s*```/.test(line) ? "" : line))
    .filter((line) => Boolean(stripMdLine(line)));
  const chosen = stripMdLine(lines.find((line) => !/^\s*#{1,6}\s/.test(line)) ?? lines[0] ?? "");
  const sentenceEnd = /[。！？!?]|[.;；](?=\s|$)/u.exec(chosen);
  const head = (sentenceEnd ? chosen.slice(0, sentenceEnd.index + (/[！？!?]/u.test(sentenceEnd[0]) ? 1 : 0)) : chosen).trim();
  let weight = 0;
  let out = "";
  let commaPrefix = "";
  let weightAtComma = 0;
  for (const ch of head) {
    weight += LIVE_CJK_RE.test(ch) ? 2 : 1;
    if (weight > LIVE_SUMMARY_MAX_WEIGHT) {
      const trimmedTail = out.replace(/[\w#./@-]+$/u, "");
      const base = commaPrefix && weightAtComma >= LIVE_SUMMARY_MAX_WEIGHT / 3
        ? commaPrefix
        : [...trimmedTail].length >= [...out].length / 2
          ? trimmedTail
          : out;
      const cleaned = base.replace(/[\s,，、:：;；(（\-—]+$/u, "");
      const result = `${cleaned}…`;
      return LIVE_HAN_RE.test(result) && !LIVE_KANA_RE.test(result) ? result : "";
    }
    if (/[，、：；,:;]/u.test(ch)) { commaPrefix = out; weightAtComma = weight - 2; }
    out += ch;
  }
  const trimmed = out.trim();
  return LIVE_HAN_RE.test(trimmed) && !LIVE_KANA_RE.test(trimmed) ? trimmed : "";
}

function safeLiveDetail(value, maxLen = 28) {
  const clean = String(value || "").trim();
  if (!clean || /[\n\r]/.test(clean) || clean.includes("<<") || /[<>{}`]/.test(clean)) return "";
  if ([...clean].length > maxLen) return "";
  return clean;
}

export function formatLiveDoing(live) {
  if (!live || typeof live !== "object") return "";
  const note = cleanInlineText(live.note, 110);
  if (note) return note;
  const step = live.step && typeof live.step === "object" ? live.step : null;
  const said = hbSummary(live.said);
  if (step && (step.command === true || step.k === "shell" || step.k === "tool") && said) return said;

  if (step?.words && String(step.words).trim()) {
    const w = cleanInlineText(step.words, 70);
    if (w && !/^(?:python|node|cd|bash|sh)\s+.*(?:<<|-e\s|-c\s)/i.test(w)) return w;
  }
  const kind = typeof step?.k === "string" ? step.k : "";
  if (!kind) return said || "正在思考";
  const detail = typeof step.detail === "string" ? step.detail.trim() : "";
  const fileTail = detail ? shortPathTail(detail.replace(/[""]/g, "")) : "";
  switch (kind) {
    case "read":
      return fileTail && fileTail.length <= 30 ? `在读取文件 ${fileTail}` : "在读取文件";
    case "edit":
      return fileTail && fileTail.length <= 30 ? `在修改文件 ${fileTail}` : "在修改文件";
    case "find":
      return "在查找文件";
    case "test":
      return "在跑测试";
    case "check":
      return "在跑构建或检查";
    case "git":
      return "在查看 Git 变更";
    case "web":
      return "在查网上的资料";
    case "chat":
      return "在翻聊天记录";
    case "send":
      return "在发消息";
    case "shot":
      return "在截图";
    case "branches":
      return step.n > 1 ? `子任务进行中（${step.n} 个）` : "子任务进行中";
    case "queued":
      return "排队等待执行";
    case "shell": {
      const cmd = safeLiveDetail(detail, 32);
      return cmd ? `在执行命令 ${cmd}` : "在执行命令";
    }
    case "tool":
    default: {
      const short = safeLiveDetail(detail, 24);
      return short ? `正在处理 · ${short}` : "正在调用工具";
    }
  }
}

export function createSessionLiveMonitor({
  WebSocketImpl = globalThis.WebSocket,
  readToken: customReadToken,
  env = process.env,
  connectTimeoutMs = 5000,
  staleMs = 15000,
  retryMs = 2000,
} = {}) {
  const clients = new Map();
  const readToken = customReadToken || (async (port) =>
    (await fs.readFile(path.join(mirasimHome(env), "run", `local-${port}.token`), "utf8")).trim()
  );

  function ensureClient(port) {
    let client = clients.get(port);
    if (client) return client;
    client = {
      port,
      ws: null,
      socketOpen: false,
      connecting: null,
      closed: false,
      retryTimer: null,
      entries: new Map(),
      byThread: new Map(),
    };
    clients.set(port, client);
    return client;
  }

  function clearClosedThreadEntries(client, message) {
    for (const [key, entry] of [...client.entries.entries()]) {
      if (entry.room !== message.room) continue;
      if (message.thread && entry.thread && Number(message.thread) !== Number(entry.thread)) continue;
      if (message.uid && entry.uid && message.uid !== entry.uid) continue;
      client.entries.delete(key);
      for (const [tk, sk] of client.byThread) if (sk === key) client.byThread.delete(tk);
    }
  }

  function connect(client) {
    if (client.closed || client.socketOpen || client.connecting) return client.connecting || Promise.resolve();
    if (typeof WebSocketImpl !== "function") return Promise.resolve();
    client.connecting = (async () => {
      let token = "";
      try {
        token = String((await readToken(client.port)) || "").trim();
      } catch {
        token = "";
      }
      if (!token || client.closed) {
        client.connecting = null;
        return;
      }
      const ws = new WebSocketImpl(`ws://127.0.0.1:${client.port}/ws?token=${encodeURIComponent(token)}`);
      client.ws = ws;
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(); } };
        const timer = setTimeout(finish, connectTimeoutMs);
        ws.addEventListener("open", () => {
          clearTimeout(timer);
          client.socketOpen = true;
          client.connecting = null;
          try {
            ws.send(JSON.stringify({ type: "chatOpen", reqId: `plugin-live-${Date.now()}`, liveAgainMs: 3500 }));
          } catch {}
          finish();
        }, { once: true });
        ws.addEventListener("message", (event) => {
          let message;
          try { message = JSON.parse(String(event.data)); } catch { return; }
          if (message?.type !== "chatTyping" || typeof message.room !== "string") return;
          if (message.live && typeof message.live === "object") {
            const live = message.live;
            const sessionKey = typeof live.session === "string" && live.session.trim() ? live.session.trim() : "";
            if (!sessionKey) return;
            client.entries.set(sessionKey, {
              live,
              room: message.room,
              thread: Number(message.thread || 0) || 0,
              uid: typeof message.uid === "string" ? message.uid : "",
              receivedAt: Date.now(),
            });
            if (message.thread) client.byThread.set(`${message.room}#${Number(message.thread)}`, sessionKey);
          } else {
            clearClosedThreadEntries(client, message);
          }
        });
        const onEnd = () => {
          clearTimeout(timer);
          client.socketOpen = false;
          if (client.ws === ws) client.ws = null;
          client.connecting = null;
          finish();
          if (!client.closed && !client.retryTimer) {
            client.retryTimer = setTimeout(() => {
              client.retryTimer = null;
              void connect(client);
            }, retryMs);
            client.retryTimer.unref?.();
          }
        };
        ws.addEventListener("close", onEnd);
        ws.addEventListener("error", () => {});
      });
      client.connecting = null;
    })().catch(() => { client.connecting = null; });
    return client.connecting;
  }

  return {
    ensureStarted(port) {
      if (!Number.isInteger(Number(port)) || Number(port) <= 0) return;
      const client = ensureClient(Number(port));
      void connect(client).catch(() => {});
    },
    getLiveFor(sessionKey) {
      const cleanKey = typeof sessionKey === "string" ? sessionKey.trim() : "";
      const now = Date.now();
      for (const client of clients.values()) {
        const direct = client.entries.get(cleanKey);
        if (direct && now - direct.receivedAt <= staleMs) return direct;
      }
      return null;
    },
    close() {
      for (const client of clients.values()) {
        client.closed = true;
        if (client.retryTimer) clearTimeout(client.retryTimer);
        client.retryTimer = null;
        try { client.ws?.close(); } catch {}
        client.ws = null;
        client.socketOpen = false;
        client.entries.clear();
        client.byThread.clear();
      }
      clients.clear();
    },
  };
}

export function formatToolDoing(tool) {
  const cleanMcp = (value) => String(value || "").replace(/\bmcp__[a-z0-9_-]+__/gi, "");
  const raw = cleanMcp(cleanInlineText(tool?.summary, 110)) || cleanMcp(cleanInlineText(tool?.name, 30));
  let match = /^Running:\s*(.+)$/i.exec(raw);
  if (match) {
    if (/<<|\n/.test(match[1]) || Array.from(match[1]).length > 60) return "正在执行命令";
    return `执行命令 · ${cleanInlineText(match[1], 80)}`;
  }
  match = /^Reading\s+(.+)$/i.exec(raw);
  if (match) return `读取文件 · ${shortPathTail(match[1])}`;
  match = /^Launching\s+(?:explore\s+)?agent:\s*(.+)$/i.exec(raw);
  if (match) return `派发子任务 · ${cleanInlineText(match[1], 70)}`;
  const name = typeof tool?.name === "string" ? tool.name : "";
  if (!raw || raw === name) {
    const byName = {
      Bash: "正在执行命令",
      Read: "正在读取文件",
      Edit: "正在修改文件",
      MultiEdit: "正在修改文件",
      Write: "正在写入文件",
      Grep: "正在搜索内容",
      Glob: "正在查找文件",
      Agent: "子任务执行中",
      TodoList: "正在更新任务清单",
      WebFetch: "正在读取网页",
    };
    return byName[name] || (name ? `调用工具 · ${name}` : "正在执行");
  }
  return raw;
}

export function summarizeTurnFacts(turn) {
  if (!turn || typeof turn !== "object") return null;
  const trace = Array.isArray(turn.trace) ? turn.trace : [];
  const planInfo = formatPlanPosition(turn.plan);
  const lastRunningTool = [...trace].reverse().find(
    (entry) => entry?.kind === "tool" && entry.running === true,
  );
  const lastSay = [...trace].reverse().find(
    (entry) => entry?.kind === "say" && typeof entry.text === "string" && entry.text.trim(),
  );
  let stage = "running";
  let doing = "";
  if (turn.state === "waiting") {
    stage = "waiting";
    doing = cleanInlineText(lastSay?.text || "等待你确认或输入", 120);
  } else if (turn.state === "failed") {
    stage = "error";
    doing = cleanInlineText(lastSay?.text || "执行失败", 120);
  } else if (turn.state === "done" && !lastRunningTool) {
    stage = "done";
    doing = cleanInlineText(lastSay?.text || "本轮已完成", 120);
  } else if (lastRunningTool) {
    stage = "running";
    const toolName = String(lastRunningTool.name || "");
    const saidSummary = hbSummary(lastSay?.text);
    if (saidSummary && (toolName === "Bash" || toolName === "Shell" || lastRunningTool.summary === toolName || /^mcp__/.test(toolName))) {
      doing = saidSummary;
    } else {
      doing = formatToolDoing(lastRunningTool);
    }
  } else if (lastSay) {
    const text = lastSay.text.trim();
    doing = /^Model request failed/i.test(text)
      ? "模型请求重试中…"
      : hbSummary(text) || cleanInlineText(text, 120);
  } else {
    doing = "思考中…";
  }
  return {
    state: typeof turn.state === "string" ? turn.state : "",
    stage,
    doing,
    planShort: planInfo.short,
    planFull: planInfo.full,
    startedAt: positiveNumber(turn.startedAt),
  };
}

function parseItemRef(itemRef) {
  if (typeof itemRef !== "string") return { room: "", seq: 0 };
  const idx = itemRef.lastIndexOf("#");
  if (idx <= 0) return { room: "", seq: 0 };
  const room = itemRef.slice(0, idx).trim();
  const seq = Number(itemRef.slice(idx + 1));
  return { room, seq: Number.isFinite(seq) && seq > 0 ? seq : 0 };
}

function delegationItemNo(deleg) {
  return positiveNumber(deleg?.itemNo) || positiveNumber(deleg?.under?.no);
}

function delegationBadge(deleg) {
  if (!deleg) return { kind: "none", text: "", room: "", seq: 0 };
  const no = delegationItemNo(deleg);
  const room = typeof (deleg.under?.room || deleg.room) === "string"
    ? (deleg.under?.room || deleg.room)
    : "";
  if (no) {
    const itemSeq = positiveNumber(deleg.under?.seq) || positiveNumber(deleg.thread) || positiveNumber(deleg.seq);
    return { kind: "item", text: `T-${no}`, no, room, seq: itemSeq };
  }
  const recordNo = positiveNumber(deleg.thread) || positiveNumber(deleg.seq);
  return {
    kind: recordNo ? "task" : "none",
    text: recordNo ? `#${recordNo}` : "",
    room: typeof deleg.room === "string" ? deleg.room : "",
    seq: recordNo || positiveNumber(deleg.seq),
  };
}

function attentionBadge(raw, deleg, itemNoFromSession = 0) {
  const origin = raw?.origin && typeof raw.origin === "object" ? raw.origin : {};
  const ref = parseItemRef(origin.itemRef);
  const itemNo = positiveNumber(origin.itemNo)
    || (deleg ? delegationItemNo(deleg) : 0)
    || positiveNumber(itemNoFromSession);
  const room = (typeof origin.room === "string" && origin.room) || ref.room || deleg?.room || "";
  if (itemNo) {
    const seq = ref.seq
      || positiveNumber(deleg?.under?.seq)
      || positiveNumber(origin.taskRecord)
      || positiveNumber(origin.thread)
      || positiveNumber(origin.seq);
    return { kind: "item", text: `T-${itemNo}`, no: itemNo, room, seq };
  }
  const recordNo = positiveNumber(origin.taskRecord)
    || positiveNumber(origin.thread)
    || (deleg ? positiveNumber(deleg.thread) || positiveNumber(deleg.seq) : 0);
  if (recordNo && room) {
    return { kind: "task", text: `#${recordNo}`, room, seq: recordNo };
  }
  const seq = positiveNumber(origin.seq);
  return { kind: "none", text: "", room, seq };
}

function isSameLocalDay(a, b) {
  if (!(a > 0) || !(b > 0)) return false;
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear()
    && da.getMonth() === db.getMonth()
    && da.getDate() === db.getDate();
}

function enrichBoardAttentionItem(raw, context) {
  const { deleg, sessionItemNo } = context;
  const origin = raw.origin && typeof raw.origin === "object" ? raw.origin : {};
  const thread = positiveNumber(origin.thread);
  const actions = sanitizeAttentionActions(raw.actions);
  const suggestedReplies = (Array.isArray(raw.suggestedReplies) ? raw.suggestedReplies : [])
    .map((entry) => ({
      id: typeof entry?.id === "string" ? entry.id : "",
      label: typeof entry?.label === "string" ? entry.label.trim() : "",
      text: typeof entry?.text === "string" ? entry.text : "",
    }))
    .filter((entry) => entry.label && entry.text)
    .slice(0, 4);
  const bucket = typeof raw.bucket === "string" ? raw.bucket : "";
  const waitState = typeof raw.waitState === "string" ? raw.waitState : "";
  const priority = Number.isFinite(raw.priority) ? raw.priority : 2;
  const needsReply = bucket === "must_decide" || waitState === "asking";
  const isAction = needsReply || priority === 0 || waitState === "failed";
  const oneLineSummary = cleanInlineText(raw.oneLineSummary, 120);
  const lineSummary = oneLineSummary
    || cleanInlineText(raw.askText || raw.sideQuestion || raw.summary || raw.detail, 120);
  const pinnedAt = positiveNumber(raw.pinnedAt);
  const itemNo = positiveNumber(origin.itemNo)
    || (deleg ? delegationItemNo(deleg) : 0)
    || positiveNumber(sessionItemNo);
  const taskRecord = positiveNumber(origin.taskRecord)
    || (origin.taskKey ? positiveNumber(origin.thread) : 0)
    || (!itemNo && deleg ? positiveNumber(deleg.thread) : 0);
  return {
    id: raw.id,
    ...(taskRecord ? { taskRecord } : {}),
    title: cleanInlineText(raw.title, 90) || cleanInlineText(raw.summary, 60) || raw.id,
    summary: typeof raw.summary === "string" ? raw.summary : "",
    oneLineSummary,
    lineSummary,
    kind: typeof raw.kind === "string" ? raw.kind : "",
    sourceType: typeof raw.sourceType === "string" ? raw.sourceType : "",
    reasonTag: typeof raw.reasonTag === "string" ? raw.reasonTag : "",
    priority,
    isAction,
    pinned: pinnedAt > 0,
    ...(pinnedAt ? { pinnedAt } : {}),
    seen: Boolean(raw.seenAt),
    whoUid: typeof raw.whoUid === "string" ? raw.whoUid.trim() : "",
    whoName: typeof raw.whoName === "string" ? raw.whoName.trim() : "",
    sessionKey: attentionSessionKey(raw),
    room: typeof origin.room === "string" ? origin.room.trim() : "",
    roomName: typeof origin.roomName === "string" ? origin.roomName.trim() : "",
    seq: Number.isFinite(origin.seq) && origin.seq > 0 ? origin.seq : 0,
    bucket,
    waitState,
    waitingSince: positiveNumber(raw.waitingSince),
    updatedAt: positiveNumber(raw.updatedAt),
    badge: attentionBadge(raw, deleg, sessionItemNo),
    ...(itemNo ? { itemNo } : {}),
    ...(thread ? { thread } : {}),
    ...(raw.canReplyInline === true ? { canReplyInline: true } : {}),
    ...(actions.length ? { actions } : {}),
    ...(suggestedReplies.length ? { suggestedReplies } : {}),
  };
}

const ACTIVE_DELEG_STATES = new Set(["working", "queued", "asking"]);
const INBOX_BOARD_MAX_PROGRESS = 60;

export function sessionKindLabel(row) {
  if (row?.task) return "助手事项";
  if (row?.chat) return "助手对话";
  if (row?.scheduled) return "定时";
  if (row?.spawned || row?.spawnedFrom) return "子会话";
  if (row?.readonly) return "只读";
  if (row?.forkedFrom) return "分支";
  return "会话";
}

function formatUsdValue(usd) {
  if (usd >= 1) return usd.toFixed(2);
  if (usd > 0 && usd < 1e-4) return "<0.0001";
  return usd.toFixed(usd === 0 ? 2 : 4);
}

function formatCompactTokens(n) {
  const v = Math.abs(n);
  if (v >= 1e9) return `${(n / 1e9).toFixed(v >= 1e10 ? 0 : 2)}B`;
  if (v >= 1e6) return `${(n / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `${(n / 1e3).toFixed(v >= 1e4 ? 0 : 1)}K`;
  return String(Math.round(n));
}

export function summarizeSessionCost(raw) {
  if (!raw || typeof raw !== "object" || !(raw.calls > 0)) return null;
  const metered = Number(raw.meteredCalls) || 0;
  const unpriced = Number(raw.unpricedCalls) || 0;
  const unrecorded = (Number(raw.unmeteredCalls) || 0)
    + (Number(raw.pendingCalls) || 0)
    + (Number(raw.noRecordCalls) || 0);
  const allUnmetered = metered === 0;
  const usd = !allUnmetered && unpriced < metered && typeof raw.costUsd === "number" ? raw.costUsd : null;
  const floor = !allUnmetered && (unrecorded > 0 || unpriced > 0);
  const tokens = allUnmetered
    ? null
    : (Number(raw.input) || 0) + (Number(raw.output) || 0) + (Number(raw.cacheRead) || 0) + (Number(raw.cacheWrite) || 0);
  const own = Number.isFinite(raw.routes?.own?.calls) ? raw.routes.own.calls : null;
  const platform = Number.isFinite(raw.routes?.platform?.calls) ? raw.routes.platform.calls : null;
  const sourceParts = [
    own !== null && own > 0 ? `自有账号 ${own} 次` : "",
    platform !== null && platform > 0 ? `额度 ${platform} 次` : "",
  ].filter(Boolean);
  return {
    usd,
    floor,
    tokens,
    calls: Number(raw.calls) || 0,
    own,
    platform,
    usdText: usd == null ? "—" : `${floor ? "≥ " : ""}${formatUsdValue(usd)} 额度`,
    tokensText: tokens == null ? "—" : formatCompactTokens(tokens),
    sourceText: sourceParts.join(" · "),
    hasOwnRoute: Boolean(own && own > 0),
  };
}

export function workdirShortName(workdir) {
  const parts = String(workdir || "").split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

const nativeSessionIdOf = (key) => {
  const idx = String(key).indexOf(":");
  return idx < 0 ? String(key) : String(key).slice(idx + 1);
};

export function buildSessionOverviewData(sessionsList, { unreadKeys = [], costMap = {}, noteBySession = {}, now = Date.now() } = {}) {
  const unreadSet = new Set(Array.isArray(unreadKeys) ? unreadKeys : []);
  const sessionMeta = {};
  const costsBySession = {};
  for (const row of (Array.isArray(sessionsList) ? sessionsList : []).slice(0, 400)) {
    const key = typeof row?.sessionKey === "string" ? row.sessionKey.trim() : "";
    if (!key) continue;
    const lastAt = positiveNumber(row.updatedAt);
    const running = row.runState === "running";
    const nativeId = nativeSessionIdOf(key);
    const cost = costMap && Object.prototype.hasOwnProperty.call(costMap, key)
      ? costMap[key]
      : costMap && Object.prototype.hasOwnProperty.call(costMap, nativeId)
        ? costMap[nativeId]
        : null;
    if (cost) costsBySession[key] = cost;
    const failureRaw = typeof row.failed?.error === "string" ? row.failed.error : "";
    const failedAt = positiveNumber(row.failed?.at);
    sessionMeta[key] = {
      kindLabel: sessionKindLabel(row),
      turns: Number.isFinite(row.numTurns) && row.numTurns >= 0 ? row.numTurns : null,
      workdir: typeof row.workdir === "string" ? row.workdir : "",
      workdirShort: workdirShortName(row.workdir),
      branch: typeof (row.lastCheckout?.branch || row.branch) === "string" ? (row.lastCheckout?.branch || row.branch) : "",
      agent: typeof row.agent === "string" ? row.agent : "",
      model: typeof row.model === "string" ? row.model : "",
      createdAt: positiveNumber(row.createdAt),
      lastAt,
      runStartedAt: running ? positiveNumber(row.sentAt) || positiveNumber(row.createdAt) : 0,
      preview: cleanInlineText(noteBySession[key] || row.preview, 220),
      creatorLabel: cleanInlineText(row.people?.creator?.label || "", 40),
      creatorUid: typeof row.people?.creator?.userId === "string" ? row.people.creator.userId : "",
      dispatcher: typeof row.task?.dispatcher === "string" ? row.task.dispatcher.trim() : "",
      taskExecutor: taskExecutor(row.task),
      taskRecord: positiveNumber(row.task?.record) || positiveNumber(row.task?.origin?.seq),
      room: typeof (row.task?.origin?.room || row.chat?.room) === "string" ? (row.task?.origin?.room || row.chat?.room) : "",
      chatAssistant: typeof row.chat?.assistant === "string" ? row.chat.assistant.trim() : "",
      archived: row.archived === true,
      forked: Boolean(row.forkedFrom),
      failedAt,
      hasFailure: Boolean(row.failed),
      failureText: cleanInlineText(failureRaw || (row.runState === "incomplete" ? "本轮未完成（已被新会话接替或中断）" : ""), 240),
      unread: unreadSet.has(key),
    };
  }
  const todaySessions = (Array.isArray(sessionsList) ? sessionsList : [])
    .filter((row) => {
      const at = positiveNumber(row?.updatedAt) || positiveNumber(row?.createdAt);
      return at > 0 && isSameLocalDay(at, now);
    })
    .sort((a, b) => (positiveNumber(b.updatedAt) || 0) - (positiveNumber(a.updatedAt) || 0))
    .slice(0, 150)
    .map((row) => {
      const rawStatus = sessionStatusOf(row);
      const status = rawStatus === "waiting"
        ? "waiting"
        : rawStatus === "running"
          ? "running"
          : rawStatus === "incomplete" || rawStatus === "failed"
            ? "error"
            : "completed";
      const task = row.task && typeof row.task === "object" ? row.task : null;
      const origin = task?.origin && typeof task.origin === "object" ? task.origin : {};
      const room = typeof origin.room === "string" ? origin.room : "";
      const seq = positiveNumber(task?.record) || positiveNumber(origin.seq);
      const botRef = taskExecutor(task) || (typeof row.chat?.assistant === "string" ? `ai-${row.chat.assistant}` : "") || (typeof row.assistant === "string" ? row.assistant : "");
      return {
        sessionKey: row.sessionKey,
        title: cleanInlineText(String(row.title || row.task?.title || "").replace(/^\s*↪\s*/, ""), 120),
        botKey: normalizedBotKey(botRef),
        botUid: botRef.startsWith("ai-") ? botRef : (botRef ? `ai-${botRef}` : ""),
        model: typeof row.model === "string" ? row.model : "",
        status,
        activity: typeof row.phase === "string" ? row.phase : "",
        updatedAt: positiveNumber(row.updatedAt) || positiveNumber(row.createdAt),
        archived: row.archived === true,
        taskRecord: positiveNumber(task?.record) || 0,
        chatRoom: room,
        chatSeq: seq,
      };
    });
  return { sessionMeta, costsBySession, todaySessions };
}

export async function readUnreadSessionKeys(env = process.env, uid = "") {
  if (!uid) return [];
  try {
    const file = path.join(mirasimHome(env), "session-marks.json");
    const data = JSON.parse(await fs.readFile(file, "utf8"));
    const map = data?.people?.[uid];
    if (!map || typeof map !== "object") return [];
    return Object.keys(map).filter((key) => map[key] && typeof map[key] === "object");
  } catch {
    return [];
  }
}

const SESSION_COST_TTL_MS = 120000;
const SESSION_COST_RETRY_BACKOFF_MS = 30000;
let sessionCostCache = { at: 0, map: null, pending: null, failedAt: 0 };

export function resetSessionCostCacheForTests() {
  sessionCostCache = { at: 0, map: null, pending: null, failedAt: 0 };
}

async function readSessionCostMapCached(cli, port, now = Date.now()) {
  if (
    sessionCostCache.at > 0
    && sessionCostCache.map
    && now - sessionCostCache.at < SESSION_COST_TTL_MS
  ) return sessionCostCache.map;
  if (
    sessionCostCache.failedAt
    && now - sessionCostCache.failedAt < SESSION_COST_RETRY_BACKOFF_MS
  ) {
    return sessionCostCache.map || {};
  }
  if (sessionCostCache.pending) return sessionCostCache.pending;
  sessionCostCache.pending = (async () => {
    const fromMs = Math.floor((now - 90 * 86400000) / 3600000) * 3600000;
    try {
      const out = await callAtom(cli, port, "getTrafficStats", {
        reqId: `traffic-${crypto.randomUUID()}`,
        fromMs,
        toMs: now,
        bucket: "week",
        groupBy: "kind",
      }, 15000);
      const frame = frameOf(out, "trafficStats");
      const stats = frame?.stats || frame;
      const rows = Array.isArray(stats?.breakdowns?.sessions) ? stats.breakdowns.sessions : [];
      const map = {};
      for (const row of rows) {
        if (typeof row?.key !== "string" || !row.key) continue;
        const summary = summarizeSessionCost(row);
        if (summary) map[row.key] = summary;
      }
      sessionCostCache = { at: now, map, pending: null, failedAt: 0 };
      return map;
    } catch {
      sessionCostCache = {
        at: sessionCostCache.map ? sessionCostCache.at : 0,
        map: sessionCostCache.map || {},
        pending: null,
        failedAt: now || Date.now(),
      };
      return sessionCostCache.map || {};
    }
  })();
  return sessionCostCache.pending;
}

async function runSingleSocket(port, env, timeoutMs, work) {
  const token = (await fs.readFile(path.join(mirasimHome(env), "run", `local-${port}.token`), "utf8")).trim();
  if (!token) throw new Error("Mira 本机访问令牌为空");
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
    let settled = false;
    let waiter = null;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error("会话操作超时未确认")), timeoutMs);
    ws.addEventListener("message", (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (waiter && waiter.test(message)) {
        const fn = waiter.resolve;
        waiter = null;
        fn(message);
      }
    });
    ws.addEventListener("error", () => finish(new Error("无法连接 Mira 本机宿主")), { once: true });
    ws.addEventListener("close", () => finish(new Error("Mira 本机连接已关闭")), { once: true });
    const helpers = {
      send: (frame) => {
        try { ws.send(JSON.stringify(frame)); } catch (error) { finish(error); }
      },
      waitFor: (test, stepMs = timeoutMs) => new Promise((res, rej) => {
        const stepTimer = setTimeout(() => {
          waiter = null;
          rej(new Error("等待宿主确认帧超时"));
        }, stepMs);
        waiter = {
          test,
          resolve: (msg) => { clearTimeout(stepTimer); res(msg); },
        };
      }),
    };
    ws.addEventListener("open", () => {
      work(helpers).then((value) => finish(null, value), (error) => finish(error));
    }, { once: true });
  });
}

export async function markSessionUnread(cli, port, { sessionKey, unread } = {}, options = {}) {
  const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
  if (!key || typeof unread !== "boolean") {
    return { ok: false, code: "invalid", message: "缺少会话标识或未读标记值。" };
  }
  try {
    const result = await runSingleSocket(port, options.env || cli?.env || process.env, 12000, async ({ send, waitFor }) => {
      send({ type: "setSessionMark", sessionKey: key, unread });
      const marksPromise = waitFor((m) => m.type === "sessionMarks", 10000);
      send({ type: "watchSessionMarks", on: true });
      const frame = await marksPromise;
      send({ type: "watchSessionMarks", on: false });
      const marked = Boolean(frame.marks && frame.marks[key]);
      return marked === unread
        ? { ok: true, sessionKey: key, unread: marked }
        : { ok: false, code: "not-verified", message: "未读标记写入后未通过回读确认" };
    });
    return {
      ...result,
      message: result.ok ? (result.unread ? "已标为未读" : "已标为已读") : (result.message || "操作未生效"),
    };
  } catch (error) {
    return { ok: false, code: "failed", message: `标为未读操作失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function archiveSession(cli, port, { sessionKey, archived } = {}, options = {}) {
  const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
  if (!key || typeof archived !== "boolean") {
    return { ok: false, code: "invalid", message: "缺少会话标识或归档标记值。" };
  }
  try {
    const result = await runSingleSocket(port, options.env || cli?.env || process.env, 12000, async ({ send, waitFor }) => {
      send({ type: "setSessionArchived", sessionKey: key, archived });
      const reqId = `arch-check-${crypto.randomUUID()}`;
      const rowPromise = waitFor((m) => m.type === "sessionRow" && m.reqId === reqId, 10000);
      send({ type: "getSessionRow", reqId, sessionKey: key });
      const frame = await rowPromise;
      if (!frame.row) return { ok: false, code: "not-found", message: "该会话已不存在" };
      const actual = frame.row.archived === true;
      return actual === archived
        ? { ok: true, sessionKey: key, archived: actual }
        : { ok: false, code: "not-verified", message: "会话归档状态回读不一致" };
    });
    return {
      ...result,
      message: result.ok
        ? (result.archived ? "已归档会话（打开「含已归档」可找回）" : "已取消归档")
        : (result.message || "归档操作未生效"),
    };
  } catch (error) {
    return { ok: false, code: "failed", message: `归档会话失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function readInboxBoard(cli, port, { sessionKeys = [], now = Date.now(), liveMonitor = null } = {}) {
  const [triageOut, delegOut, rawSessions, succession, costMap] = await Promise.all([
    callAtom(cli, port, "triageView", { reqId: `board-tv-${crypto.randomUUID()}` }, 15000),
    callAtom(cli, port, "chatDelegations", { reqId: `board-del-${crypto.randomUUID()}` }, 15000).catch(() => null),
    cli.runJson(["--port", String(port), "sessions", "--limit", String(MAX_SESSIONS), "--full"], 30000).catch(() => []),
    readSessionSuccessionFiles(cli?.env || process.env).catch(() => null),
    readSessionCostMapCached(cli, port, now),
  ]);
  const view = frameOf(triageOut, "triageView")?.view || {};
  const delegFrame = delegOut ? frameOf(delegOut, "chatDelegationList") : null;
  const delegations = Array.isArray(delegFrame?.items)
    ? delegFrame.items
    : Array.isArray(delegOut?.items)
      ? delegOut.items
      : [];
  const sessionsList = Array.isArray(rawSessions) ? rawSessions : Array.isArray(rawSessions?.sessions) ? rawSessions.sessions : [];
  const sessionByKey = new Map(
    sessionsList
      .filter((row) => typeof row?.sessionKey === "string" && row.sessionKey)
      .map((row) => [row.sessionKey, row]),
  );

  const delegBySession = new Map();
  const activeDelegBySession = new Map();
  for (const d of delegations) {
    const keys = new Set([
      typeof d?.session === "string" ? d.session : "",
      ...(Array.isArray(d?.sessions) ? d.sessions.map((s) => s?.key).filter(Boolean) : []),
    ].filter(Boolean));
    for (const key of keys) {
      if (!delegBySession.has(key)) delegBySession.set(key, d);
      if (ACTIVE_DELEG_STATES.has(d?.state) && d?.session === key) {
        activeDelegBySession.set(key, d);
      }
    }
  }

  const pendingRaw = (Array.isArray(view.pending) ? view.pending : [])
    .filter((row) => row && typeof row === "object")
    .filter((row) => !row.disposition || row.disposition === "pending")
    .slice(0, ATTENTION_LIMIT);

  const findDelegForItem = (raw) => {
    const origin = raw?.origin || {};
    const taskKey = typeof origin.taskKey === "string" ? origin.taskKey.trim() : "";
    if (taskKey) {
      for (const d of delegations) {
        if (d?.session === taskKey || (Array.isArray(d?.sessions) && d.sessions.some((s) => s?.key === taskKey))) {
          return d;
        }
      }
    }
    const t = positiveNumber(origin.thread) || positiveNumber(origin.taskRecord);
    const room = typeof origin.room === "string" ? origin.room : "";
    if (t && room) {
      const found = delegations.find((d) =>
        d?.room === room && (d.thread === t || d.itemThread === t),
      );
      if (found) return found;
    }
    return null;
  };

  const sessionItemNos = {};
  const badgesBySession = {};
  const tasksBySession = {};
  for (const key of sessionByKey.keys()) {
    const session = sessionByKey.get(key);
    const deleg = delegBySession.get(key);
    let badge = deleg ? delegationBadge(deleg) : null;
    if (badge && badge.kind !== "none") sessionItemNos[key] = badge.kind === "item" ? badge.no : 0;
    if (!badge || badge.kind === "none") {
      const taskRecord = positiveNumber(session?.task?.record);
      if (taskRecord) {
        const origin = session.task?.origin || {};
        badge = {
          kind: "task",
          text: `#${taskRecord}`,
          room: typeof origin.room === "string" ? origin.room : "",
          seq: taskRecord,
        };
      }
    }
    if (badge && badge.kind !== "none") badgesBySession[key] = badge;
    if (deleg) {
      tasksBySession[key] = {
        room: deleg.room || "",
        thread: positiveNumber(deleg.thread),
        seq: positiveNumber(deleg.seq),
        state: deleg.state || "",
        note: cleanInlineText(deleg.note, 120),
        question: cleanInlineText(deleg.question, 120),
        itemNo: delegationItemNo(deleg),
        badge: delegationBadge(deleg),
      };
    }
  }

  const progressKeys = [];
  const seenProgress = new Set();
  const addProgressKey = (key) => {
    if (typeof key !== "string" || !key.trim() || seenProgress.has(key.trim())) return;
    if (progressKeys.length >= INBOX_BOARD_MAX_PROGRESS) return;
    seenProgress.add(key.trim());
    progressKeys.push(key.trim());
  };
  for (const key of Array.isArray(sessionKeys) ? sessionKeys : []) addProgressKey(key);
  for (const d of delegations) {
    if (ACTIVE_DELEG_STATES.has(d?.state) && typeof d.session === "string") addProgressKey(d.session);
  }

  const turnRequests = progressKeys.map((sessionKey) => ({
    atom: "getTurnFacts",
    args: { sessionKey, ids: [], latest: true, trace: true },
  }));
  liveMonitor?.ensureStarted?.(port);
  const turnFrames = turnRequests.length
    ? await callAtomsBatch(cli, port, turnRequests, { timeoutMs: 12000 })
    : [];

  const progressBySession = {};
  const sessionForKey = (key) => sessionByKey.get(key) || {};
  const roomForKey = (key) => sessionForKey(key).chatRoom || sessionForKey(key).task?.origin?.room || activeDelegBySession.get(key)?.room || "";
  const threadForKey = (key) => positiveNumber(sessionForKey(key).task?.record) || positiveNumber(activeDelegBySession.get(key)?.thread) || 0;
  const applyLiveOverlay = (key, base, deleg) => {
    const entry = liveMonitor?.getLiveFor ? liveMonitor.getLiveFor(key) : null;
    if (!entry) return base;
    const lockedByDeleg = deleg?.state === "queued" || deleg?.state === "asking";
    const terminalTurn = base && (base.stage === "done" || base.stage === "error");
    const liveDoing = formatLiveDoing(entry.live);
    if (!liveDoing || lockedByDeleg || terminalTurn) return base;
    return {
      ...(base || { state: "running", stage: "running", planShort: "", planFull: "", startedAt: positiveNumber(entry.live.since) }),
      doing: liveDoing,
      liveAt: entry.receivedAt,
      room: roomForKey(key),
      thread: threadForKey(key),
      source: "chat-live",
    };
  };
  for (let index = 0; index < turnRequests.length; index += 1) {
    const key = turnRequests[index].args.sessionKey;
    const frame = turnFrames[index];
    const summary = summarizeTurnFacts(frame?.turn || null);
    const deleg = activeDelegBySession.get(key);
    if (summary) {
      if (deleg?.state === "queued") {
        summary.stage = "queued";
        summary.queueState = "queued";
        if (!summary.doing || summary.doing === "思考中…") summary.doing = "排队等待执行";
      } else if (deleg?.state === "asking") {
        summary.stage = "waiting";
        if (deleg.question) summary.doing = `等你回答 · ${deleg.question}`;
      }
      const merged = applyLiveOverlay(key, summary, deleg);
      if (merged) progressBySession[key] = merged;
    } else if (deleg) {
      progressBySession[key] = applyLiveOverlay(key, {
        state: deleg.state,
        stage: deleg.state === "queued" ? "queued" : deleg.state === "asking" ? "waiting" : "running",
        doing: deleg.state === "asking" && deleg.question
          ? `等你回答 · ${cleanInlineText(deleg.question, 100)}`
          : cleanInlineText(deleg.note, 120) || (deleg.state === "queued" ? "排队等待执行" : "进行中"),
        planShort: "",
        planFull: "",
        startedAt: 0,
      }, deleg);
    }
  }
  if (liveMonitor?.getLiveFor) {
    for (const rawKey of Array.isArray(sessionKeys) ? sessionKeys : []) {
      const key = typeof rawKey === "string" ? rawKey.trim() : "";
      if (!key || progressBySession[key]) continue;
      const entry = liveMonitor.getLiveFor(key);
      const liveDoing = formatLiveDoing(entry?.live);
      if (!entry || !liveDoing) continue;
      progressBySession[key] = {
        state: "running",
        stage: "running",
        doing: liveDoing,
        planShort: "",
        planFull: "",
        startedAt: positiveNumber(entry.live.since),
        liveAt: entry.receivedAt,
        room: roomForKey(key),
        thread: threadForKey(key),
        source: "chat-live",
      };
    }
  }

  const items = pendingRaw.map((raw) => {
    const deleg = findDelegForItem(raw);
    const sessionKey = attentionSessionKey(raw) || deleg?.session || "";
    return enrichBoardAttentionItem(raw, { deleg, sessionItemNo: sessionItemNos[sessionKey] || 0 });
  });
  items.sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    if ((a.priority === 0) !== (b.priority === 0)) return a.priority === 0 ? -1 : 1;
    if (a.isAction !== b.isAction) return a.isAction ? -1 : 1;
    if (b.pinned && a.pinned) return (b.pinnedAt || 0) - (a.pinnedAt || 0);
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  const keptRaw = (Array.isArray(view.keptTasks) ? view.keptTasks : []).slice(0, 30);
  const kept = keptRaw.map((k) => {
    const room = typeof k?.room === "string" ? k.room : "";
    const thread = positiveNumber(k?.thread) || positiveNumber(k?.seq);
    return {
      id: typeof k?.id === "string" ? k.id : "",
      title: cleanInlineText(k?.title || k?.summary, 80) || "稍后处理的事项",
      lineSummary: cleanInlineText(k?.summary, 120),
      room,
      thread,
      seq: positiveNumber(k?.seq) || thread,
      snoozeUntil: positiveNumber(k?.snoozeUntil),
      keptAt: positiveNumber(k?.keptAt),
      assistantUid: typeof k?.assistantUid === "string" ? k.assistantUid : "",
    };
  }).filter((k) => k.id);

  const recentRaw = (Array.isArray(view.recentActed) ? view.recentActed : [])
    .filter((r) => r && isSameLocalDay(positiveNumber(r.actedAt) || positiveNumber(r.updatedAt), now))
    .slice(0, 40);
  const recent = recentRaw.map((raw) => {
    const origin = raw.origin || {};
    const deleg = findDelegForItem(raw);
    return {
      id: raw.id,
      title: cleanInlineText(raw.title, 90) || "事项",
      lineSummary: cleanInlineText(raw.oneLineSummary || raw.summary, 120),
      actedLabel: cleanInlineText(raw.actedLabel, 30) || "已处理",
      actedAt: positiveNumber(raw.actedAt) || positiveNumber(raw.updatedAt),
      whoUid: typeof raw.whoUid === "string" ? raw.whoUid.trim() : "",
      room: typeof origin.room === "string" ? origin.room : "",
      seq: positiveNumber(origin.thread) || positiveNumber(origin.seq),
      badge: attentionBadge(raw, deleg, 0),
    };
  });

  const targets = {};
  for (const key of sessionByKey.keys()) {
    targets[key] = chatTargetOfSession(sessionByKey.get(key));
  }

  const firstP0 = items.find((item) => item.priority === 0) || null;
  const unreadKeys = await readUnreadSessionKeys(cli?.env || process.env, view.uid);
  const noteBySession = {};
  for (const d of delegations) {
    if (typeof d?.note !== "string" || !d.note.trim()) continue;
    const keys = [...(d.session ? [d.session] : []), ...(Array.isArray(d.sessions) ? d.sessions.map((x) => x?.key) : [])].filter(Boolean);
    for (const k of keys) if (!noteBySession[k]) noteBySession[k] = d.note;
  }
  const overviewData = buildSessionOverviewData(sessionsList, {
    unreadKeys,
    costMap: costMap || {},
    noteBySession,
    now,
  });
  return {
    ok: true,
    fetchedAt: now,
    supersededSessionKeys: computeSupersededSessionKeys(sessionsList, succession || {}),
    sessionMeta: overviewData.sessionMeta,
    costsBySession: overviewData.costsBySession,
    unreadKeys: [...new Set(unreadKeys)],
    todaySessions: overviewData.todaySessions,
    items,
    total: Array.isArray(view.pending) ? view.pending.length : items.length,
    kept,
    recent,
    p0: firstP0
      ? {
        id: firstP0.id,
        title: firstP0.title,
        lineSummary: firstP0.lineSummary,
        room: firstP0.room,
        seq: firstP0.seq,
        sessionKey: firstP0.sessionKey,
      }
      : null,
    boardLead: cleanInlineText(view.board?.lead, 120),
    autoClearedCount: positiveNumber(view.board?.autoClearedCount),
    counts: {
      total: items.length,
      action: items.filter((item) => item.isAction).length,
      fyi: items.filter((item) => item.bucket === "fyi").length,
      snoozed: kept.length,
      recentToday: recent.length,
    },
    badgesBySession,
    tasksBySession,
    progressBySession,
    targets,
  };
}

const SNOOZE_PRESETS_MS = {
  "1h": () => 60 * 60 * 1000,
  "3h": () => 3 * 60 * 60 * 1000,
  tonight: (now) => {
    const d = new Date(now);
    d.setHours(20, 0, 0, 0);
    if (d.getTime() <= now + 5 * 60 * 1000) d.setDate(d.getDate() + 1);
    return d.getTime() - now;
  },
  tomorrow: (now) => {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d.getTime() - now;
  },
};

export async function actInboxItem(cli, port, options = {}) {
  const action = typeof options.action === "string" ? options.action.trim() : "";
  const id = typeof options.id === "string" ? options.id.trim() : "";
  try {
    let act = null;
    if (action === "pin") {
      if (!id) return { ok: false, code: "invalid", message: "缺少事项标识。" };
      act = { kind: "pin", id, pinned: options.pinned !== false };
    } else if (action === "snooze") {
      if (!id) return { ok: false, code: "invalid", message: "缺少事项标识。" };
      const now = Date.now();
      const preset = typeof options.preset === "string" ? options.preset : "1h";
      let until = Number(options.until);
      if (!(until > 0)) until = SNOOZE_PRESETS_MS[preset] ? now + SNOOZE_PRESETS_MS[preset](now) : now + 3600_000;
      if (!(until > now + 30 * 1000)) {
        return { ok: false, code: "invalid", message: "延后的时间需要晚于当前时间。" };
      }
      act = { kind: "snooze", id, until: Math.round(until) };
    } else if (action === "reopen") {
      if (!id) return { ok: false, code: "invalid", message: "缺少事项标识。" };
      act = { kind: "reopen", id };
    } else if (action === "reopen_many") {
      const ids = [...new Set((Array.isArray(options.ids) ? options.ids : []).map((v) => String(v || "").trim()).filter(Boolean))].slice(0, 50);
      if (!ids.length) return { ok: false, code: "invalid", message: "缺少要恢复的事项标识。" };
      act = { kind: "reopenMany", ids };
    } else if (action === "ack_many") {
      const wantedIds = [...new Set((Array.isArray(options.ids) ? options.ids : []).map((v) => String(v || "").trim()).filter(Boolean))].slice(0, 50);
      if (!wantedIds.length) return { ok: false, code: "invalid", message: "没有可批量收起的知会事项。" };
      const viewOut = await callAtom(cli, port, "triageView", {
        reqId: `ack-many-check-${crypto.randomUUID()}`,
      }, 15000);
      const pending = frameOf(viewOut, "triageView")?.view?.pending || [];
      const fyiRows = (Array.isArray(pending) ? pending : [])
        .filter((row) => row && row.bucket === "fyi" && (!row.disposition || row.disposition === "pending"));
      const fyiSet = new Set(fyiRows.map((row) => row.id));
      const unpinnedFyiSet = new Set(
        fyiRows
          .filter((row) => !(row.pinned === true || Number(row.pinnedAt) > 0))
          .map((row) => row.id),
      );
      const matchedFyiIds = wantedIds.filter((itemId) => fyiSet.has(itemId));
      const allowedIds = wantedIds.filter((itemId) => unpinnedFyiSet.has(itemId));
      if (!allowedIds.length) {
        if (matchedFyiIds.length > 0) {
          return {
            ok: false,
            code: "pinned-only",
            message: "所选知会事项均已置顶，请单独点「知道了」（会自动取消置顶）或先手动取消置顶。",
          };
        }
        return { ok: false, code: "not-fyi", message: "所选事项中没有可收起的知会类条目，未批量收起。" };
      }
      const out = await callAtom(cli, port, "triageAct", {
        reqId: `inbox-act-${crypto.randomUUID()}`,
        act: { kind: "ackMany", ids: allowedIds, archive: false },
      }, 30000);
      const frame = frameOf(out, "triageActed");
      if (frame.ok !== true) {
        const code = frame.error || "act-failed";
        return { ok: false, code, message: triageErrorMessage(code, "批量处理失败") };
      }
      const skippedPinned = matchedFyiIds.length - allowedIds.length;
      const baseSummary = frame.summary || `已知道了 ${allowedIds.length} 项`;
      return {
        ok: true,
        action,
        ids: allowedIds,
        count: allowedIds.length,
        ...(skippedPinned ? { skippedPinned } : {}),
        message: skippedPinned ? `${baseSummary}（${skippedPinned} 项已置顶保留）` : baseSummary,
      };
    } else {
      return { ok: false, code: "action-not-allowed", message: "不支持的收件箱操作。" };
    }

    const out = await callAtom(cli, port, "triageAct", {
      reqId: `inbox-act-${crypto.randomUUID()}`,
      act,
    }, 30000);
    const frame = frameOf(out, "triageActed");
    if (frame.ok !== true) {
      const code = frame.error || "act-failed";
      const special = code === "pinned"
        ? "置顶事项请先取消置顶，再延后处理"
        : triageErrorMessage(code, "操作未完成");
      return { ok: false, code, message: frame.summary && code === "pinned" ? frame.summary : special };
    }
    const fallbackText = {
      pin: act.pinned ? "已置顶" : "已取消置顶",
      snooze: "已延后，到时会重新回到待处理",
      reopen: "已恢复待处理",
      reopen_many: "已恢复待处理",
    }[action] || "已处理";
    let pinsRestored = null;
    let pinRestoreFailed = null;
    if (
      (action === "reopen" || action === "reopen_many")
      && Array.isArray(options.restorePinnedIds)
    ) {
      const reopenedSet = new Set(
        (Array.isArray(frame?.ids)
          ? frame.ids
          : Array.isArray(frame?.reopened)
            ? frame.reopened
            : Array.isArray(frame?.reopenedIds)
              ? frame.reopenedIds
              : action === "reopen" ? [id] : act.ids)
          .map((value) => String(value || "").trim())
          .filter(Boolean),
      );
      const restoreIds = [
        ...new Set(
          options.restorePinnedIds
            .map((value) => String(value || "").trim())
            .filter(Boolean),
        ),
      ].filter((value) => reopenedSet.has(value)).slice(0, 50);
      let restored = 0;
      let failed = 0;
      for (const restoreId of restoreIds) {
        try {
          const pinOut = await callAtom(cli, port, "triageAct", {
            reqId: `inbox-pin-restore-${crypto.randomUUID()}`,
            act: { kind: "pin", id: restoreId, pinned: true },
          }, 30000);
          const pinFrame = frameOf(pinOut, "triageActed");
          if (pinFrame?.ok === true) restored += 1;
          else failed += 1;
        } catch {
          failed += 1;
        }
      }
      pinsRestored = restored;
      pinRestoreFailed = failed;
    }
    const baseMessage = frame.summary || fallbackText;
    const message = pinRestoreFailed > 0
      ? `${baseMessage}，其中 ${pinRestoreFailed} 条置顶未能恢复`
      : baseMessage;
    return {
      ok: true,
      action,
      ...(id ? { id } : {}),
      ...(pinsRestored !== null ? { pinsRestored, pinRestoreFailed } : {}),
      message,
    };
  } catch (error) {
    return {
      ok: false,
      code: "act-failed",
      message: `收件箱操作失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function sanitizeRungs(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item.id !== "string" || !item.id || item.unavailable === true) {
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({
      id: item.id,
      label: typeof item.label === "string" && item.label ? item.label : item.id,
      default: item.default === true,
    });
  }
  return out;
}

function sanitizeModels(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item.id !== "string" || !item.id || item.unavailable === true) {
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({
      id: item.id,
      ...(typeof item.label === "string" && item.label
        ? { label: item.label }
        : {}),
      ...(typeof item.provider === "string" && item.provider
        ? { provider: item.provider }
        : {}),
      ...(typeof item.providerName === "string" && item.providerName
        ? { providerName: item.providerName }
        : {}),
      ...(typeof item.maker === "string" && item.maker
        ? { maker: item.maker }
        : {}),
      ...(typeof item.tier === "string" && item.tier
        ? { tier: item.tier }
        : {}),
      ...(typeof item.availableOn === "string" && item.availableOn
        ? { availableOn: item.availableOn }
        : {}),
    });
  }
  return out;
}

export function modelAllowedForCredit(options, model, credit) {
  const id = typeof model === "string" ? model : model?.id;
  if (!id) return false;
  if (!credit) return true;
  const item = Array.isArray(options?.models)
    ? options.models.find((candidate) => candidate?.id === id)
    : null;
  const tier = item?.tier;
  const route = options?.routeByModel?.[id];
  const profileModel = id.startsWith("profile:");
  if (credit === "account") {
    return route !== "relay"
      && tier !== "builtin"
      && (!options?.ownLegRefused || profileModel);
  }
  if (credit === "credit" || credit === "space") {
    return route !== "direct"
      && route !== "local"
      && !profileModel
      && !(Array.isArray(options?.ownOnlyModels)
        && options.ownOnlyModels.includes(id));
  }
  return true;
}

async function readAgentOptionsFrame(cli, port, agent) {
  const out = await cli.runJson(
    [
      "--port",
      String(port),
      "chat",
      "assistants",
      "options",
      "--agent",
      String(agent),
    ],
    30000,
  );
  return out;
}

function sanitizeAgentOptions(catalog) {
  if (!catalog || typeof catalog !== "object") {
    return { models: [], effort: [], effortByModel: {} };
  }

  const effortByModel = {};
  if (
    catalog.effortByModel
    && typeof catalog.effortByModel === "object"
    && !Array.isArray(catalog.effortByModel)
  ) {
    for (const [model, rungs] of Object.entries(catalog.effortByModel)) {
      effortByModel[model] = sanitizeRungs(rungs);
    }
  }

  return {
    models: sanitizeModels(catalog.models),
    effort: sanitizeRungs(catalog.effort),
    effortByModel,
    ...(catalog.routeByModel
      && typeof catalog.routeByModel === "object"
      && !Array.isArray(catalog.routeByModel)
      ? { routeByModel: { ...catalog.routeByModel } }
      : {}),
    ...(Array.isArray(catalog.ownOnlyModels)
      ? { ownOnlyModels: [...catalog.ownOnlyModels] }
      : {}),
    ...(catalog.ownLegRefused === true ? { ownLegRefused: true } : {}),
  };
}

export async function readAgentOptions(cli, port, agent) {
  const out = await readAgentOptionsFrame(cli, port, agent);
  return sanitizeAgentOptions(out?.catalog);
}

async function readAgentDirectory(cli, port, agent) {
  const out = await cli.runJson(
    [
      "--port",
      String(port),
      "chat",
      "assistants",
      "options",
      "--agent",
      String(agent || "codex"),
    ],
    30000,
    { preferCli: true },
  );
  return Array.isArray(out?.agents) ? out.agents : [];
}

export async function readSnapshot(cli, port) {
  const list = await readAssistants(cli, port);
  const agents = [
    ...new Set(
      list.assistants
        .map((assistant) => assistant?.agent)
        .filter((agent) => typeof agent === "string" && agent),
    ),
  ];

  const optionsByAgent = {};
  const optionErrors = {};
  const availableAgents = new Map();
  for (const agent of agents) {
    try {
      const out = await readAgentOptionsFrame(cli, port, agent);
      optionsByAgent[agent] = sanitizeAgentOptions(out?.catalog);
      for (const item of Array.isArray(out?.agents) ? out.agents : []) {
        const id = typeof item?.id === "string" ? item.id.trim() : "";
        if (!id || item?.installed === false || item?.canBeAssistant === false) {
          continue;
        }
        availableAgents.set(id, {
          id,
          label: typeof item.label === "string" && item.label
            ? item.label
            : typeof item.name === "string" && item.name
              ? item.name
              : id,
        });
      }
    } catch (error) {
      optionErrors[agent] = error instanceof Error ? error.message : String(error);
      optionsByAgent[agent] = { models: [], effort: [], effortByModel: {} };
    }
  }
  if (!availableAgents.size) {
    try {
      for (const item of await readAgentDirectory(cli, port, agents[0] || "codex")) {
        const id = typeof item?.id === "string" ? item.id.trim() : "";
        if (!id || item?.installed === false || item?.canBeAssistant === false) {
          continue;
        }
        availableAgents.set(id, {
          id,
          label: typeof item.label === "string" && item.label
            ? item.label
            : typeof item.name === "string" && item.name
              ? item.name
              : id,
        });
      }
    } catch (error) {
      optionErrors["(agents)"] = error instanceof Error ? error.message : String(error);
    }
  }
  for (const agent of availableAgents.keys()) {
    if (optionsByAgent[agent]) continue;
    try {
      optionsByAgent[agent] = await readAgentOptions(cli, port, agent);
    } catch (error) {
      optionErrors[agent] = error instanceof Error ? error.message : String(error);
      optionsByAgent[agent] = { models: [], effort: [], effortByModel: {} };
    }
  }

  let sessions = [];
  let sessionsWithoutTime = 0;
  let sessionsError = "";
  let supersededSessionKeys = [];
  try {
    const read = await readSessions(cli, port, list.assistants);
    sessions = read.sessions;
    sessionsWithoutTime = read.withoutTime;
    supersededSessionKeys = read.supersededSessionKeys || [];
  } catch (error) {
    sessionsError = error instanceof Error ? error.message : String(error);
  }

  const assistants = await Promise.all(list.assistants.map(async (assistant) => {
    const avatarUrl = await readAvatarDataUrl(assistant?.avatar);
    return avatarUrl ? { ...assistant, avatarUrl } : assistant;
  }));

  return {
    assistants,
    canEdit: list.canEdit,
    optionsByAgent,
    optionErrors,
    agents: [...availableAgents.values()],
    sessions,
    supersededSessionKeys,
    sessionsWithoutTime,
    sessionsError,
  };
}

export function sanitizeAssistant(assistant) {
  return {
    id: String(assistant?.id ?? ""),
    name: String(assistant?.name ?? assistant?.id ?? ""),
    agent: String(assistant?.agent ?? ""),
    agentLabel: assistant?.agentLabel ? String(assistant.agentLabel) : "",
    model: assistant?.model ? String(assistant.model) : "",
    effort: assistant?.effort ? String(assistant.effort) : "",
    ...(assistant?.credit ? { credit: String(assistant.credit) } : {}),
    uid: assistant?.uid ? String(assistant.uid) : "",
    face: assistant?.face ? String(assistant.face) : "",
    ...(assistant?.avatar ? { avatar: String(assistant.avatar) } : {}),
    ...(assistant?.avatarUrl ? { avatarUrl: String(assistant.avatarUrl) } : {}),
    disabled: assistant?.disabled === true,
    runnable: assistant?.runnable !== false,
  };
}

export function visibleAssistant(assistant) {
  const out = {};
  for (const [key, value] of Object.entries(assistant ?? {})) {
    if (key === "uid" || key === "runnable" || key === "agentLabel"
      || key === "unsupported" || key === "health" || key === "avatarUrl") {
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function clientSnapshot(snapshot, snapshotId) {
  return {
    ok: true,
    snapshotId,
    pluginVersion: typeof snapshot.pluginVersion === "string"
      ? snapshot.pluginVersion
      : "",
    pluginMode: typeof snapshot.pluginMode === "string"
      ? snapshot.pluginMode
      : "",
    canEdit: snapshot.canEdit,
    assistants: (snapshot.assistants || []).map(sanitizeAssistant),
    agents: Array.isArray(snapshot.agents) ? snapshot.agents : [],
    optionsByAgent: snapshot.optionsByAgent,
    optionErrors: snapshot.optionErrors,
    sessions: snapshot.sessions,
    supersededSessionKeys: Array.isArray(snapshot.supersededSessionKeys)
      ? snapshot.supersededSessionKeys
      : [],
    sessionsWithoutTime: snapshot.sessionsWithoutTime,
    sessionsError: snapshot.sessionsError,
  };
}

export async function setAssistantEnabled(cli, port, { id, enabled } = {}) {
  const assistantId = typeof id === "string" ? id.trim() : "";
  if (!assistantId || typeof enabled !== "boolean") {
    return {
      ok: false,
      code: "invalid",
      message: "缺少 Bot 标识或启用状态。",
    };
  }
  if (assistantId === "matrix" && !enabled) {
    return {
      ok: false,
      code: "preset",
      message: "Mira Bot 不能停用。",
    };
  }

  const current = await readAssistants(cli, port);
  if (!current.canEdit) {
    return {
      ok: false,
      code: "forbidden",
      message: "当前账号只能查看，只有 owner 或 admin 可以启停 Bot。",
    };
  }
  const target = current.assistants.find((item) => item?.id === assistantId);
  if (!target) {
    return {
      ok: false,
      code: "not-found",
      message: "Bot 已不存在，请刷新后重试。",
    };
  }
  if ((target.disabled === true) === !enabled) {
    return {
      ok: true,
      unchanged: true,
      assistant: sanitizeAssistant(target),
    };
  }

  const upsert = {
    ...visibleAssistant(target),
    disabled: enabled ? false : true,
  };
  const args = {
    upsert,
    ifMatch: visibleAssistant(target),
  };
  let updated = null;
  if (JSON.stringify(args).length <= MAX_ARG_CHARS) {
    const frame = frameOf(
      await callAtom(cli, port, "chatAssistantsSave", args, 30000),
      "chatAssistantsSaved",
    );
    if (frame.ok !== true) {
      const message = frame.reason === "taken"
        ? "Bot 配置刚发生变化，请刷新后重试。"
        : hostError(frame);
      return {
        ok: false,
        code: frame.reason || "refused",
        message,
        ...(Array.isArray(frame.problems) ? { problems: frame.problems } : {}),
      };
    }
    updated = Array.isArray(frame.assistants)
      ? frame.assistants.find((item) => item?.id === assistantId)
      : null;
  } else {
    try {
      const out = await cli.runJson(
        [
          "--port",
          String(port),
          "chat",
          "assistants",
          "save",
          assistantId,
          enabled ? "--on" : "--off",
        ],
        30000,
      );
      if (out?.ok !== true) {
        return {
          ok: false,
          code: out?.reason || "refused",
          message: hostError(out),
          ...(Array.isArray(out?.problems) ? { problems: out.problems } : {}),
        };
      }
      const after = await readAssistants(cli, port);
      updated = after.assistants.find((item) => item?.id === assistantId) || null;
    } catch (error) {
      return {
        ok: false,
        code: "save_failed",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return {
    ok: true,
    assistant: sanitizeAssistant(updated || { ...target, disabled: !enabled }),
  };
}

export function allowedEfforts(options, model) {
  if (
    options?.effortByModel
    && Object.prototype.hasOwnProperty.call(options.effortByModel, model)
  ) {
    return Array.isArray(options.effortByModel[model])
      ? options.effortByModel[model]
      : [];
  }
  return Array.isArray(options?.effort) ? options.effort : [];
}

function configOnly(assistant) {
  return JSON.stringify(visibleAssistant(assistant));
}

export function preflightUpdates(snapshot, currentAssistants, updates, { allowEmpty = false } = {}) {
  const problems = [];
  if (!Array.isArray(updates) || updates.length === 0) {
    if (allowEmpty) {
      return { problems: [], plans: [], unchanged: [] };
    }
    return {
      problems: [{ field: "updates", code: "empty" }],
      plans: [],
      unchanged: [],
    };
  }
  if (updates.length > MAX_UPDATES) {
    return {
      problems: [{ field: "updates", code: "too-many", value: String(updates.length) }],
      plans: [],
      unchanged: [],
    };
  }

  const currentById = new Map(currentAssistants.map((assistant) => [assistant.id, assistant]));
  const snapshotById = new Map(snapshot.assistants.map((assistant) => [assistant.id, assistant]));
  const seen = new Set();
  const plans = [];
  const unchanged = [];

  for (const raw of updates) {
    const id = typeof raw?.id === "string" ? raw.id.trim() : "";
    const model = typeof raw?.model === "string" ? raw.model.trim() : "";
    const effort = raw?.effort === undefined || raw?.effort === null || raw?.effort === ""
      ? undefined
      : String(raw.effort).trim();
    const requestedAgent = raw?.agent === undefined || raw?.agent === null || raw?.agent === ""
      ? ""
      : String(raw.agent).trim();

    if (!id) {
      problems.push({ id: "(missing)", field: "id", code: "invalid" });
      continue;
    }
    if (!model) {
      problems.push({ id, field: "model", code: "empty" });
      continue;
    }
    if (seen.has(id)) {
      problems.push({ id, field: "id", code: "duplicate" });
      continue;
    }
    seen.add(id);

    const expected = snapshotById.get(id);
    const current = currentById.get(id);
    if (!expected) {
      problems.push({ id, field: "id", code: "not-found" });
      continue;
    }
    if (!current) {
      problems.push({ id, field: "id", code: "removed" });
      continue;
    }
    if (configOnly(expected) !== configOnly(current)) {
      problems.push({ id, field: "id", code: "changed" });
      continue;
    }

    const agent = requestedAgent || expected.agent;
    if (!agent) {
      problems.push({ id, field: "agent", code: "invalid" });
      continue;
    }
    const options = snapshot.optionsByAgent?.[agent];
    if (!options || !Array.isArray(options.models) || options.models.length === 0) {
      problems.push({
        id,
        field: "agent",
        code: snapshot.optionErrors?.[agent]
          ? "options-unavailable"
          : "model-menu-unavailable",
      });
      continue;
    }
    if (!options.models.some((item) => item.id === model)) {
      problems.push({ id, field: "model", code: "not-on-menu", value: model });
      continue;
    }
    if (!modelAllowedForCredit(options, model, current.credit)) {
      problems.push({
        id,
        field: "model",
        code: "model-not-for-credit",
        value: model,
        credit: current.credit,
      });
      continue;
    }
    if (
      effort !== undefined
      && !allowedEfforts(options, model).some((item) => item.id === effort)
    ) {
      problems.push({ id, field: "effort", code: "not-on-model", value: effort });
      continue;
    }

    const keptEffort = typeof expected.effort === "string"
      ? expected.effort.trim()
      : "";
    if (
      effort === undefined
      && (agent !== current.agent || model !== current.model)
      && keptEffort
    ) {
      const rungs = allowedEfforts(options, model);
      if (rungs.length && !rungs.some((item) => item.id === keptEffort)) {
        problems.push({
          id,
          field: "effort",
          code: "kept-effort-not-on-model",
          value: keptEffort,
        });
        continue;
      }
    }

    const fallbackModel = typeof expected.fallbackModel === "string"
      ? expected.fallbackModel.trim()
      : "";
    const keepFallback = agent === expected.agent
      || !fallbackModel
      || options.models.some((item) => item.id === fallbackModel);

    if (
      agent === current.agent
      && model === current.model
      && (effort === undefined || effort === current.effort)
    ) {
      unchanged.push(id);
      continue;
    }

    plans.push({
      id,
      agent,
      model,
      ...(effort !== undefined ? { effort } : {}),
      ...(keepFallback ? {} : { clearFallback: true }),
      expected,
    });
  }

  return { problems, plans, unchanged };
}

export function preflightSessionUpdates(
  snapshot,
  currentAssistants,
  updates,
  sessionUpdates,
  { rangeMs = 0, now = Date.now() } = {},
) {
  const problems = [];
  const skipped = [];
  if (sessionUpdates === undefined || sessionUpdates === null) {
    return { problems, plans: [], unchanged: [], skipped };
  }
  if (!Array.isArray(sessionUpdates)) {
    return {
      problems: [{ field: "sessionUpdates", code: "invalid" }],
      plans: [],
      unchanged: [],
      skipped,
    };
  }
  if (sessionUpdates.length > MAX_SESSIONS) {
    return {
      problems: [{
        field: "sessionUpdates",
        code: "session-too-many",
        value: String(sessionUpdates.length),
      }],
      plans: [],
      unchanged: [],
      skipped,
    };
  }
  if (sessionUpdates.length === 0) {
    return { problems, plans: [], unchanged: [], skipped };
  }
  if (!rangeMs) {
    return {
      problems: [{ field: "sessionRange", code: "session-range-required" }],
      plans: [],
      unchanged: [],
      skipped,
    };
  }

  const targetByBot = new Map();
  for (const raw of Array.isArray(updates) ? updates : []) {
    const id = typeof raw?.id === "string" ? raw.id.trim() : "";
    const model = typeof raw?.model === "string" ? raw.model.trim() : "";
    if (!id || !model) continue;
    targetByBot.set(id, {
      model,
      agent: typeof raw?.agent === "string" ? raw.agent.trim() : "",
    });
  }

  const currentById = new Map(currentAssistants.map((assistant) => [assistant.id, assistant]));
  const snapshotByKey = new Map(
    (Array.isArray(snapshot.sessions) ? snapshot.sessions : [])
      .map((session) => [session.sessionKey, session]),
  );
  const seen = new Set();
  const plans = [];
  const unchanged = [];

  for (const raw of sessionUpdates) {
    const sessionKey = typeof raw?.sessionKey === "string" ? raw.sessionKey.trim() : "";
    if (!sessionKey) {
      problems.push({ sessionKey: "(missing)", field: "sessionKey", code: "session-empty" });
      continue;
    }
    if (seen.has(sessionKey)) {
      problems.push({ sessionKey, field: "sessionKey", code: "session-duplicate" });
      continue;
    }
    seen.add(sessionKey);

    const session = snapshotByKey.get(sessionKey);
    if (!session) {
      problems.push({ sessionKey, field: "sessionKey", code: "session-not-found" });
      continue;
    }
    const lastActivityAt =
      Number.isFinite(session.lastActivityAt) && session.lastActivityAt > 0
        ? session.lastActivityAt
        : 0;
    if (!lastActivityAt) {
      skipped.push({
        sessionKey,
        title: session.title || sessionKey,
        code: "session-time-unknown",
      });
      continue;
    }
    if (lastActivityAt > now + SESSION_FUTURE_TOLERANCE_MS) {
      skipped.push({
        sessionKey,
        title: session.title || sessionKey,
        code: "session-time-invalid",
      });
      continue;
    }
    if (now - lastActivityAt > rangeMs) {
      skipped.push({
        sessionKey,
        title: session.title || sessionKey,
        code: "session-out-of-range",
      });
      continue;
    }
    const botId = typeof session.botId === "string" ? session.botId : "";
    const bot = currentById.get(botId);
    if (!botId || !bot) {
      problems.push({ sessionKey, field: "bot", code: "session-bot-missing" });
      continue;
    }
    const target = targetByBot.get(botId);
    const model = target?.model || (typeof bot.model === "string" ? bot.model.trim() : "");
    if (!model) {
      problems.push({ sessionKey, field: "model", code: "session-bot-model-missing" });
      continue;
    }
    const agent = target?.agent || bot.agent;
    const options = snapshot.optionsByAgent?.[agent];
    if (!options || !Array.isArray(options.models) || options.models.length === 0) {
      problems.push({
        sessionKey,
        field: "agent",
        code: snapshot.optionErrors?.[agent]
          ? "session-options-unavailable"
          : "session-model-menu-unavailable",
      });
      continue;
    }
    if (!options.models.some((item) => item.id === model)) {
      problems.push({
        sessionKey,
        field: "model",
        code: "session-model-not-on-menu",
        value: model,
      });
      continue;
    }
    if (!modelAllowedForCredit(options, model, bot.credit)) {
      problems.push({
        sessionKey,
        field: "model",
        code: "session-model-not-for-credit",
        value: model,
        credit: bot.credit,
      });
      continue;
    }

    if (modelsSame(session.model, model)) {
      unchanged.push({
        sessionKey,
        botId,
        botName: bot.name || bot.id,
        title: session.title || sessionKey,
        model,
      });
      continue;
    }

    plans.push({
      sessionKey,
      botId,
      botName: bot.name || bot.id,
      title: session.title || sessionKey,
      agent,
      model,
      expectedModel: session.model,
    });
  }

  return { problems, plans, unchanged, skipped };
}

async function saveOne(cli, port, plan) {
  const upsert = {
    ...visibleAssistant(plan.expected),
    agent: plan.agent,
    model: plan.model,
    ...(plan.effort !== undefined ? { effort: plan.effort } : {}),
  };
  if (plan.clearFallback) delete upsert.fallbackModel;

  const args = { upsert };
  const withMatch = { upsert, ifMatch: visibleAssistant(plan.expected) };
  if (JSON.stringify(withMatch).length <= MAX_IF_MATCH_CHARS) {
    args.ifMatch = withMatch.ifMatch;
  }

  if (JSON.stringify(args).length <= MAX_ARG_CHARS) {
    const frame = frameOf(
      await callAtom(cli, port, "chatAssistantsSave", args, 30000),
      "chatAssistantsSaved",
    );
    return frame;
  }

  const commandArgs = [
    "--port",
    String(port),
    "chat",
    "assistants",
    "save",
    plan.id,
    "--agent",
    plan.agent,
    "--model",
    plan.model,
  ];
  if (plan.effort !== undefined) commandArgs.push("--effort", plan.effort);
  try {
    const out = await cli.runJson(commandArgs, 30000);
    if (out?.ok === true) {
      return { type: "chatAssistantsSaved", ok: true };
    }
    return {
      type: "chatAssistantsSaved",
      ok: false,
      reason: out?.reason ?? "invalid",
      problems: Array.isArray(out?.problems) ? out.problems : [],
    };
  } catch (error) {
    return {
      type: "chatAssistantsSaved",
      ok: false,
      reason: "cli",
      problems: [{
        field: "save",
        code: "cli",
        value: error instanceof Error ? error.message : String(error),
      }],
    };
  }
}

function assistantMatchesPlan(assistant, plan) {
  if (!assistant || String(assistant.id ?? "") !== plan.id) return false;
  if (String(assistant.agent ?? "") !== plan.agent) return false;
  if (!sameSessionModel(assistant.model, plan.model)) return false;
  return plan.effort === undefined || String(assistant.effort ?? "") === plan.effort;
}

async function writeSessionModel(cli, port, plan) {
  const reqId = `session-${crypto.randomUUID()}`;
  try {
    const frame = frameOf(
      await callAtom(
        cli,
        port,
        "setSessionModel",
        {
          reqId,
          sessionKey: plan.sessionKey,
          model: plan.model,
        },
        30000,
      ),
      "sessionModelSet",
    );
    if (frame.ok !== true) {
      return {
        ok: false,
        code: frame.reason || "refused",
      };
    }
    return {
      ok: true,
      model: typeof frame.model === "string" ? frame.model : plan.model,
    };
  } catch (error) {
    return {
      ok: false,
      code: "session-write-failed",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function sessionSyncErrorMessage(code) {
  const messages = {
    "session-empty": "缺少会话标识",
    "session-not-found": "会话已不存在或已移除",
    "session-bot-missing": "找不到会话对应的执行 Bot",
    "session-bot-model-missing": "执行 Bot 还没设置模型",
    "session-options-unavailable": "无法读取执行 Bot 的模型菜单",
    "session-model-menu-unavailable": "执行 Bot 没有可用模型菜单",
    "session-model-not-on-menu": "目标模型不在执行 Bot 的模型菜单中",
    "session-model-not-for-credit": "目标模型不适用于该 Bot 的额度来源",
    "session-time-unknown": "无法确认会话的活动时间",
    "session-time-invalid": "会话活动时间异常",
    "session-write-failed": "Mira 拒绝修改这个会话的模型",
  };
  return messages[code] || "同步会话模型的条件不满足";
}

export async function syncSessionModel(
  cli,
  { port, snapshot, sessionKey, model, agent = "" },
) {
  const key = typeof sessionKey === "string" ? sessionKey.trim() : "";
  const targetModel = typeof model === "string" ? model.trim() : "";
  if (!key || !targetModel) {
    return { ok: false, code: "invalid", message: "缺少会话标识或目标模型。" };
  }
  let snap = snapshot;
  if (!snap || !Array.isArray(snap.sessions)) {
    snap = await readSnapshot(cli, port);
  }
  const current = await readAssistants(cli, port);
  const snapshotSession = (snap.sessions || []).find((item) => item?.sessionKey === key) || null;
  let rawSessions;
  try {
    rawSessions = await readRawSessions(cli, port);
  } catch {
    return {
      ok: false,
      code: "session-list-unavailable",
      message: "暂时无法读取最新会话状态，请稍后重试",
    };
  }
  const raw = rawSessions.find((item) =>
    typeof item?.sessionKey === "string" && item.sessionKey.trim() === key
  ) || null;
  if (!raw) {
    return {
      ok: false,
      code: "session-not-found",
      message: sessionSyncErrorMessage("session-not-found"),
    };
  }
  const bot = sessionOwnerBot(current.assistants, raw);
  const freshBotId = bot ? String(bot.id ?? "") : (typeof snapshotSession?.botId === "string" ? snapshotSession.botId : "");
  const freshBotName = bot
    ? String(bot.name ?? bot.id ?? "")
    : (typeof snapshotSession?.botName === "string" ? snapshotSession.botName : "");
  const session = {
    ...(snapshotSession || {}),
    sessionKey: key,
    title: typeof raw.title === "string" ? raw.title : (snapshotSession?.title || ""),
    agent: typeof raw.agent === "string" ? raw.agent : (snapshotSession?.agent || ""),
    model: typeof raw.model === "string" ? raw.model : "",
    effort: typeof raw.effort === "string" ? raw.effort : "",
    status: sessionStatusOf(raw),
    updatedAt: positiveNumber(raw.updatedAt),
    lastActivityAt: positiveNumber(raw.updatedAt),
    botId: freshBotId,
    botName: freshBotName,
  };
  const otherSessions = (snap.sessions || []).filter((item) => item?.sessionKey !== key);
  const workingSnap = {
    ...snap,
    sessions: [...otherSessions, session],
  };
  const botId = typeof session.botId === "string" ? session.botId : "";
  if (!botId) {
    return {
      ok: false,
      code: "session-bot-missing",
      message: sessionSyncErrorMessage("session-bot-missing"),
    };
  }
  const targetAgent = typeof agent === "string" ? agent.trim() : "";
  const preflight = preflightSessionUpdates(
    workingSnap,
    current.assistants,
    [{
      id: botId,
      model: targetModel,
      ...(targetAgent ? { agent: targetAgent } : {}),
    }],
    [{ sessionKey: key }],
    { rangeMs: Number.MAX_SAFE_INTEGER, now: Date.now() },
  );
  if (preflight.problems.length) {
    const problem = preflight.problems[0];
    return {
      ok: false,
      code: problem.code || "session-sync-failed",
      message: sessionSyncErrorMessage(problem.code),
      ...(problem.value ? { value: problem.value } : {}),
    };
  }
  if (preflight.skipped.length) {
    const skipped = preflight.skipped[0];
    return {
      ok: false,
      code: skipped.code || "session-sync-failed",
      message: sessionSyncErrorMessage(skipped.code),
    };
  }
  if (preflight.unchanged.length) {
    return {
      ok: true,
      unchanged: true,
      sessionKey: key,
      model: targetModel,
      effortCleared: false,
      message: "会话当前已是目标模型，未做修改（会话强度覆盖保持不变）",
    };
  }
  const plan = preflight.plans[0];
  if (!plan) {
    return {
      ok: false,
      code: "session-sync-failed",
      message: sessionSyncErrorMessage("session-sync-failed"),
    };
  }
  const written = await writeSessionModel(cli, port, plan);
  if (!written.ok) {
    const code = written.code || "session-write-failed";
    return {
      ok: false,
      code,
      message: written.reason
        ? `${sessionSyncErrorMessage(code)}：${written.reason}`
        : sessionSyncErrorMessage(code),
      ...(written.reason ? { reason: written.reason } : {}),
    };
  }
  return {
    ok: true,
    sessionKey: key,
    model: written.model || targetModel,
    effortCleared: true,
    message: SESSION_EFFORT_NOTE,
  };
}

export async function applyUpdates(
  cli,
  {
    port,
    snapshot,
    updates,
    sessionUpdates = [],
    sessionRange = "",
    sessionRangeHours,
    maxDurationMs = 240000,
    nowFn = () => Date.now(),
  },
) {
  const hasBotUpdates = Array.isArray(updates) && updates.length > 0;
  const hasSessionUpdates =
    Array.isArray(sessionUpdates) && sessionUpdates.length > 0;
  if (!hasBotUpdates && !hasSessionUpdates) {
    return {
      ok: false,
      code: "invalid",
      message: "没有需要保存的 Bot 或任务会话。",
      problems: [{ field: "updates", code: "empty" }],
    };
  }
  const rangeMs = sessionRangeHours !== undefined
    ? sessionRangeHoursMs(sessionRangeHours)
    : sessionRangeMs(sessionRange);
  if (hasSessionUpdates && !rangeMs) {
    return {
      ok: false,
      code: "invalid",
      message: "同步任务会话前必须设置 0.1–24 小时之间的有效时间范围。",
      problems: [{ field: "sessionRange", code: "session-range-required" }],
    };
  }

  const current = await readAssistants(cli, port);
  const preflight = preflightUpdates(
    snapshot,
    current.assistants,
    updates,
    { allowEmpty: hasSessionUpdates },
  );
  const sessionPreflight = preflightSessionUpdates(
    snapshot,
    current.assistants,
    updates,
    sessionUpdates,
    { rangeMs, now: Date.now() },
  );
  const problems = [...preflight.problems, ...sessionPreflight.problems];
  if (problems.length) {
    return {
      ok: false,
      code: "invalid",
      message: "有 Bot 或任务会话不满足保存条件，未做任何修改。",
      problems,
    };
  }
  const botNotes = preflight.plans.some((plan) => plan.clearFallback)
    ? [FALLBACK_MODEL_CLEARED_NOTE]
    : [];
  const startedAt = nowFn();
  const budgetMs = Number.isFinite(Number(maxDurationMs)) && Number(maxDurationMs) > 0
    ? Number(maxDurationMs)
    : 240000;
  const budgetReason = "批量保存已达到时间预算上限，已停止剩余写入，请刷新后重试剩余项";
  const overBudget = () => nowFn() - startedAt > budgetMs;
  let stoppedEarly = false;
  let timeBudgetExceeded = false;
  const botFailures = [];

  const results = [];
  for (const plan of preflight.plans) {
    if (overBudget()) {
      stoppedEarly = true;
      timeBudgetExceeded = true;
      results.push({
        id: plan.id,
        ok: false,
        model: plan.model,
        effort: plan.effort ?? null,
        code: "batch-time-budget",
        reason: budgetReason,
      });
      continue;
    }
    let frame;
    try {
      frame = await saveOne(cli, port, plan);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      results.push({
        id: plan.id,
        ok: false,
        model: plan.model,
        effort: plan.effort ?? null,
        code: "save-failed",
        reason,
      });
      botFailures.push({
        id: plan.id,
        reason: "save-failed",
        problems: [{ field: "save", code: "cli", value: reason }],
      });
      continue;
    }
    if (frame.ok !== true) {
      let finalAssistants;
      try {
        finalAssistants = (await readAssistants(cli, port)).assistants.map(sanitizeAssistant);
      } catch {
        finalAssistants = [];
      }
      return {
        ok: false,
        code: "apply_failed",
        message: "保存被 Mira 拒绝，已保存的 Bot 不会回滚。",
        partial: results.some((item) => item.ok === true),
        applied: results.filter((item) => item.ok === true).length,
        results,
        sessionsSkipped:
          sessionPreflight.plans.length
          + sessionPreflight.unchanged.length
          + sessionPreflight.skipped.length,
        failure: {
          id: plan.id,
          reason: frame.reason ?? "invalid",
          problems: Array.isArray(frame.problems) ? frame.problems : [],
        },
        assistants: finalAssistants,
      };
    }
    results.push({
      id: plan.id,
      ok: true,
      model: plan.model,
      effort: plan.effort ?? null,
    });
  }
  const botSavedCount = results.filter((item) => item.ok === true).length;

  if (botFailures.length) {
    let finalAssistants;
    try {
      finalAssistants = (await readAssistants(cli, port)).assistants.map(sanitizeAssistant);
    } catch {
      finalAssistants = [];
    }
    return {
      ok: false,
      code: "apply_failed",
      message: "部分 Bot 保存中途异常中断，已保存的 Bot 不会回滚。",
      partial: botSavedCount > 0 || timeBudgetExceeded,
      applied: botSavedCount,
      unchanged: preflight.unchanged.length,
      results,
      sessionsSkipped:
        sessionPreflight.plans.length
        + sessionPreflight.unchanged.length
        + sessionPreflight.skipped.length,
      failure: botFailures[0],
      ...(stoppedEarly ? { stoppedEarly: true, timeBudgetExceeded: true } : {}),
      assistants: finalAssistants,
    };
  }

  let final;
  try {
    final = await readAssistants(cli, port);
  } catch (error) {
    return {
      ok: false,
      code: "apply_failed",
      message: "保存后无法回读 Bot 配置，请刷新后确认实际结果。",
      partial: botSavedCount > 0,
      applied: botSavedCount,
      results,
      failure: {
        reason: "verify-read-failed",
        problems: [{
          field: "read",
          code: "verify-read-failed",
          value: error instanceof Error ? error.message : String(error),
        }],
      },
    };
  }

  const verifiedById = new Map(
    final.assistants.map((assistant) => [assistant.id, assistant]),
  );
  const succeededIds = new Set(
    results.filter((item) => item.ok === true).map((item) => item.id),
  );
  for (const plan of preflight.plans) {
    if (!succeededIds.has(plan.id)) continue;
    const actual = verifiedById.get(plan.id);
    if (!assistantMatchesPlan(actual, plan)) {
      return {
        ok: false,
        code: "apply_failed",
        message: "保存后的实际配置与目标不一致，未同步任务会话。",
        partial: botSavedCount > 0,
        applied: botSavedCount,
        results,
        sessionsSkipped:
          sessionPreflight.plans.length
          + sessionPreflight.unchanged.length
          + sessionPreflight.skipped.length,
        failure: {
          id: plan.id,
          reason: "verify-failed",
          problems: [{
            field: "assistant",
            code: "verify-failed",
            expected: {
              agent: plan.agent,
              model: plan.model,
              ...(plan.effort !== undefined ? { effort: plan.effort } : {}),
            },
            actual: actual
              ? {
                agent: String(actual.agent ?? ""),
                model: String(actual.model ?? ""),
                effort: String(actual.effort ?? ""),
              }
              : null,
          }],
        },
        assistants: final.assistants.map(sanitizeAssistant),
        canEdit: final.canEdit,
      };
    }
  }

  const sessionResults = [];
  const sessionFailures = [];
  const sessionSkips = [...sessionPreflight.skipped];
  if (sessionPreflight.plans.length && timeBudgetExceeded) {
    for (const plan of sessionPreflight.plans) {
      sessionSkips.push({
        sessionKey: plan.sessionKey,
        title: plan.title,
        code: "batch-time-budget",
        reason: budgetReason,
      });
    }
  } else if (sessionPreflight.plans.length) {
    let currentSessions;
    try {
      currentSessions = (await readSessions(cli, port, current.assistants)).sessions;
    } catch (error) {
      for (const plan of sessionPreflight.plans) {
        sessionFailures.push({
          sessionKey: plan.sessionKey,
          botId: plan.botId,
          code: "session-list-unavailable",
          reason: error instanceof Error ? error.message : String(error),
        });
      }
      currentSessions = null;
    }

    if (currentSessions) {
      const freshByKey = new Map(
        currentSessions.map((session) => [session.sessionKey, session]),
      );
      const sessionNow = Date.now();
      for (const plan of sessionPreflight.plans) {
        const fresh = freshByKey.get(plan.sessionKey);
        if (!fresh) {
          sessionFailures.push({
            sessionKey: plan.sessionKey,
            botId: plan.botId,
            code: "session-not-found",
          });
          continue;
        }
        const freshActivity =
          Number.isFinite(fresh.lastActivityAt) && fresh.lastActivityAt > 0
            ? fresh.lastActivityAt
            : 0;
        if (!freshActivity) {
          sessionSkips.push({
            sessionKey: plan.sessionKey,
            title: plan.title,
            code: "session-time-unknown",
          });
          continue;
        }
        if (freshActivity > sessionNow + SESSION_FUTURE_TOLERANCE_MS) {
          sessionSkips.push({
            sessionKey: plan.sessionKey,
            title: plan.title,
            code: "session-time-invalid",
          });
          continue;
        }
        if (sessionNow - freshActivity > rangeMs) {
          sessionSkips.push({
            sessionKey: plan.sessionKey,
            title: plan.title,
            code: "session-out-of-range",
          });
          continue;
        }
        if (!sameSessionModel(fresh.model, plan.expectedModel)) {
          sessionFailures.push({
            sessionKey: plan.sessionKey,
            botId: plan.botId,
            code: "session-changed",
            value: `${plan.expectedModel} -> ${fresh.model}`,
          });
          continue;
        }
        if (sameSessionModel(fresh.model, plan.model)) {
          continue;
        }
        if (overBudget()) {
          stoppedEarly = true;
          timeBudgetExceeded = true;
          sessionSkips.push({
            sessionKey: plan.sessionKey,
            title: plan.title,
            code: "batch-time-budget",
            reason: budgetReason,
          });
          continue;
        }
        const written = await writeSessionModel(cli, port, plan);
        if (!written.ok) {
          sessionFailures.push({
            sessionKey: plan.sessionKey,
            botId: plan.botId,
            code: written.code,
            ...(written.reason ? { reason: written.reason } : {}),
          });
          continue;
        }
        sessionResults.push({
          sessionKey: plan.sessionKey,
          botId: plan.botId,
          botName: plan.botName,
          title: plan.title,
          model: written.model,
          effortCleared: true,
        });
      }
    }
  }

  const sessionSkipped =
    sessionPreflight.unchanged.length + sessionSkips.length;
  const notes = [
    ...botNotes,
    ...(sessionResults.length ? [SESSION_EFFORT_NOTE] : []),
  ];
  const budgetFields = timeBudgetExceeded
    ? { partial: true, stoppedEarly: true, timeBudgetExceeded: true }
    : {};
  if (timeBudgetExceeded) {
    return {
      ok: false,
      code: "apply_failed",
      message: budgetReason,
      ...budgetFields,
      applied: botSavedCount,
      savedCount: botSavedCount,
      unchanged: preflight.unchanged.length,
      results,
      sessionApplied: sessionResults.length,
      sessionSkipped,
      sessionResults,
      sessionSkips,
      sessionFailures,
      notes,
      assistants: final.assistants.map(sanitizeAssistant),
      canEdit: final.canEdit,
    };
  }
  if (sessionFailures.length) {
    return {
      ok: false,
      code: "session_apply_failed",
      message: "Bot 已保存，但部分任务会话同步失败；已成功的不回滚。",
      partial: botSavedCount > 0 || sessionResults.length > 0,
      applied: botSavedCount,
      savedCount: botSavedCount,
      unchanged: preflight.unchanged.length,
      results,
      sessionApplied: sessionResults.length,
      sessionSkipped,
      sessionResults,
      sessionSkips,
      sessionFailures,
      notes,
      assistants: final.assistants.map(sanitizeAssistant),
      canEdit: final.canEdit,
    };
  }

  return {
    ok: true,
    applied: botSavedCount,
    savedCount: botSavedCount,
    unchanged: preflight.unchanged.length,
    results,
    sessionApplied: sessionResults.length,
    sessionSkipped,
    sessionResults,
    sessionSkips,
    notes,
    assistants: final.assistants.map(sanitizeAssistant),
    canEdit: final.canEdit,
  };
}
