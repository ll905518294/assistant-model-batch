import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 32 * 1024 * 1024;
const MAX_UPDATES = 300;
const MAX_ARG_CHARS = 28000;
const MAX_IF_MATCH_CHARS = 20000;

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
        if (
          message?.type === "error"
          && !message.clientRef
          && !message.reqId
        ) {
          finish(new Error(message.message || "Mira 拒绝了请求"));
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
      const rawArgs = args[args.indexOf("--args") + 1] || "{}";
      const parsed = JSON.parse(rawArgs);
      if (atom === "chatAssistants") {
        const reqId = `ws-${crypto.randomUUID()}`;
        const frame = await socketRoundTrip(
          port,
          { type: "chatAssistants", reqId },
          (message) => message?.type === "chatAssistantList" && message.reqId === reqId,
          timeoutMs,
        );
        return { ok: true, frames: [frame] };
      }
      if (atom === "chatAssistantsSave") {
        const reqId = `ws-${crypto.randomUUID()}`;
        const frame = await socketRoundTrip(
          port,
          { ...parsed, type: "chatAssistantsSave", reqId },
          (message) => message?.type === "chatAssistantsSaved" && message.reqId === reqId,
          timeoutMs,
        );
        return { ok: true, frames: [frame] };
      }
      return null;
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
      return { agents: [], agent, catalog: frame };
    }

    return null;
  }

  async function runJson(args, timeoutMs = 30000) {
    const direct = await trySocket(args, timeoutMs);
    if (direct) return direct;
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

  async function resolvePort(force = false) {
    if (!force && cachedPort) return cachedPort;

    const explicit = Number(env.MIRASIM_BRIDGE_PORT || env.MIRASIM_HOST_PORT);
    if (Number.isInteger(explicit) && explicit > 0 && explicit <= 65535) {
      cachedPort = explicit;
      return explicit;
    }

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
      ...(typeof item.provider === "string" && item.provider
        ? { provider: item.provider }
        : {}),
    });
  }
  return out;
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
  };
}

export async function readAgentOptions(cli, port, agent) {
  const out = await readAgentOptionsFrame(cli, port, agent);
  return sanitizeAgentOptions(out?.catalog);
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
        if (!id) continue;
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
  for (const agent of availableAgents.keys()) {
    if (optionsByAgent[agent]) continue;
    try {
      optionsByAgent[agent] = await readAgentOptions(cli, port, agent);
    } catch (error) {
      optionErrors[agent] = error instanceof Error ? error.message : String(error);
      optionsByAgent[agent] = { models: [], effort: [], effortByModel: {} };
    }
  }

  return {
    assistants: list.assistants,
    canEdit: list.canEdit,
    optionsByAgent,
    optionErrors,
    agents: [...availableAgents.values()],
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
    uid: assistant?.uid ? String(assistant.uid) : "",
    face: assistant?.face ? String(assistant.face) : "",
    disabled: assistant?.disabled === true,
    runnable: assistant?.runnable !== false,
  };
}

export function visibleAssistant(assistant) {
  const out = {};
  for (const [key, value] of Object.entries(assistant ?? {})) {
    if (key === "uid" || key === "runnable" || key === "agentLabel"
      || key === "unsupported" || key === "health") {
      continue;
    }
    out[key] = value;
  }
  return out;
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

export function preflightUpdates(snapshot, currentAssistants, updates) {
  const problems = [];
  if (!Array.isArray(updates) || updates.length === 0) {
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
    if (
      effort !== undefined
      && !allowedEfforts(options, model).some((item) => item.id === effort)
    ) {
      problems.push({ id, field: "effort", code: "not-on-model", value: effort });
      continue;
    }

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
      expected,
    });
  }

  return { problems, plans, unchanged };
}

async function saveOne(cli, port, plan) {
  const upsert = {
    ...visibleAssistant(plan.expected),
    agent: plan.agent,
    model: plan.model,
    ...(plan.effort !== undefined ? { effort: plan.effort } : {}),
  };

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

export async function applyUpdates(cli, { port, snapshot, updates }) {
  const current = await readAssistants(cli, port);
  const preflight = preflightUpdates(snapshot, current.assistants, updates);
  if (preflight.problems.length) {
    return {
      ok: false,
      code: "invalid",
      message: "有 Bot 不满足保存条件，未做任何修改。",
      problems: preflight.problems,
    };
  }

  const results = [];
  for (const plan of preflight.plans) {
    const frame = await saveOne(cli, port, plan);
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
        partial: results.length > 0,
        results,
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

  const final = await readAssistants(cli, port);
  return {
    ok: true,
    applied: results.length,
    unchanged: preflight.unchanged.length,
    results,
    assistants: final.assistants.map(sanitizeAssistant),
    canEdit: final.canEdit,
  };
}
