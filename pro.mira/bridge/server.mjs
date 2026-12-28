import crypto from "node:crypto";
import {
  applyUpdates,
  createCli,
  readSnapshot,
  sanitizeAssistant,
} from "./bridge-core.mjs";

const cli = createCli();
const snapshots = new Map();
const SNAPSHOT_TTL_MS = 10 * 60 * 1000;
let clientName = "";
let queue = Promise.resolve();

const TOOLS = [
  {
    name: "get_snapshot",
    description: "Read Mira bots and their available model and reasoning menus.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "apply_batch",
    description: "Apply model and reasoning changes to selected Mira bots.",
    inputSchema: {
      type: "object",
      properties: {
        snapshotId: { type: "string" },
        updates: {
          type: "array",
          minItems: 1,
          maxItems: 300,
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              model: { type: "string" },
              effort: { type: "string" },
            },
            required: ["id", "model"],
            additionalProperties: false,
          },
        },
      },
      required: ["snapshotId", "updates"],
      additionalProperties: false,
    },
  },
];

function pruneSnapshots() {
  const cutoff = Date.now() - SNAPSHOT_TTL_MS;
  for (const [id, snapshot] of snapshots) {
    if (snapshot.createdAt < cutoff) snapshots.delete(id);
  }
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
  const snapshotId = crypto.randomUUID();
  snapshots.set(snapshotId, {
    ...snapshot,
    port,
    createdAt: Date.now(),
  });
  return {
    ok: true,
    snapshotId,
    canEdit: snapshot.canEdit,
    assistants: snapshot.assistants.map(sanitizeAssistant),
    optionsByAgent: snapshot.optionsByAgent,
    optionErrors: snapshot.optionErrors,
  };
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
  if (!Array.isArray(args.updates)) {
    return {
      ok: false,
      code: "invalid",
      message: "updates 必须是数组。",
    };
  }

  const result = await applyUpdates(cli, {
    port: snapshot.port,
    snapshot,
    updates: args.updates,
  });
  snapshots.delete(snapshotId);
  return result;
}

async function callTool(name, args) {
  if (clientName !== "mira-plugin-service") {
    return toolFailure(
      "not_allowed",
      "此桥接服务只能由 Mira 插件页面调用。",
    );
  }
  if (name === "get_snapshot") return toolResult(await getSnapshot());
  if (name === "apply_batch") return toolResult(await applyBatch(asObject(args)));
  return toolFailure("not_found", `未知工具：${name}`);
}

function enqueue(work) {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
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
      const result = await enqueue(() => callTool(name, args));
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
  process.exit(0);
});
