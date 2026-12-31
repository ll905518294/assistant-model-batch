import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import {
  actAttentionItem,
  applyUpdates,
  avatarBlobRelativePath,
  chatTargetOfSession,
  chatTargetForSession,
  chatTargetsForSessionKeys,
  clientSnapshot,
  computeSupersededSessionKeys,
  createCli,
  createSessionQueueMonitor,
  flowOfSession,
  imageMimeFromBytes,
  itemFromChatEvents,
  modelAllowedForCredit,
  modelsSame,
  normalizeModelId,
  openBotChat,
  openChatCard,
  openItemPage,
  openMobileNativeViaInteract,
  pruneSnapshotMap,
  preflightUpdates,
  preflightSessionUpdates,
  queuePromptPreview,
  summarizeQueueItems,
  readAvatarDataUrl,
  readChatTargets,
  readAttention,
  readSessionSuccessionFiles,
  readSessionTargets,
  readSnapshot,
  readSupersededSessionKeys,
  replyAttentionItem,
  sanitizeAssistant,
  sessionStatusOf,
  sessionFlowsForSessionKeys,
  sessionRangeMs,
  sessionRangeHoursMs,
  setAssistantEnabled,
  syncSessionModel,
  toolConcurrencyLane,
} from "../pro.mira/bridge/bridge-core.mjs";

function makeAssistant(overrides = {}) {
  return {
    id: "matrix",
    name: "Mira Bot",
    agent: "codex",
    model: "group/mg-dgz",
    fallbackModel: "profile:magpie~group/mg-dgz",
    effort: "high",
    job: "Keep the job",
    skills: ["one", "two"],
    mcp: ["github"],
    workdir: "C:\\project",
    createdAt: "2026-12-26T19:05:23+08:00",
    updatedAt: "2026-12-28T00:43:46+08:00",
    uid: "ai-matrix",
    runnable: true,
    agentLabel: "Codex",
    ...overrides,
  };
}

function makeSession(overrides = {}) {
  return {
    sessionKey: "codex:session-1",
    title: "Task one",
    agent: "codex",
    model: "group/mg-dgz",
    effort: "high",
    effortOverride: "high",
    runState: "done",
    updatedAt: Date.now(),
    task: {
      dispatcher: "ai-matrix",
      requester: "usr_test",
      origin: { room: "dm-ai-matrix+usr_test", seq: 1, thread: null },
    },
    ...overrides,
  };
}

function makeFakeCli(initialAssistants, initialSessions = [], agentDirectory = [], initialTriages = []) {
  let assistants = initialAssistants.map((item) => ({ ...item }));
  let sessions = initialSessions.map((item) => ({
    ...item,
    task: item.task ? { ...item.task } : item.task,
  }));
  let triages = initialTriages.map((item) => ({ ...item }));
  const calls = [];
  const catalogs = {
    codex: {
      models: [
        { id: "group/mg-dgz" },
        { id: "shared/model" },
        { id: "gpt-6.2-sol", label: "GPT-6.2-Sol", maker: "openai" },
      ],
      routeByModel: {
        "shared/model": "relay",
        "gpt-6.2-sol": "direct",
      },
      ownOnlyModels: ["group/mg-dgz", "gpt-6.2-sol"],
      effort: [
        { id: "low", label: "low" },
        { id: "medium", label: "medium" },
        { id: "high", label: "high" },
      ],
      effortByModel: {
        "group/mg-dgz": [
          { id: "low", label: "low" },
          { id: "high", label: "high" },
          { id: "ultra", label: "ultra" },
        ],
        "shared/model": [
          { id: "low", label: "low" },
          { id: "high", label: "high" },
        ],
      },
    },
    claude: {
      models: [
        { id: "claude-a" },
        { id: "shared/model" },
      ],
      effort: [
        { id: "low", label: "low" },
        { id: "medium", label: "medium" },
        { id: "high", label: "high" },
      ],
      effortByModel: {
        "shared/model": [
          { id: "high", label: "high" },
        ],
      },
    },
    "acp-sigmaagents": {
      models: [
        { id: "console-deepseek/deepseek-flash" },
        { id: "vipai/gpt-6.1-sol" },
      ],
      effort: [],
      effortByModel: {
        "console-deepseek/deepseek-flash": [],
        "vipai/gpt-6.1-sol": [],
      },
    },
  };

  async function runJson(args) {
    calls.push(args);
    const atomIndex = args.indexOf("call");
    if (atomIndex >= 0) {
      const atom = args[atomIndex + 1];
      const rawArgs = args[args.indexOf("--args") + 1] || "{}";
      const parsed = JSON.parse(rawArgs);
      if (atom === "chatAssistants") {
        return {
          ok: true,
          frames: [{
            type: "chatAssistantList",
            ok: true,
            canEdit: true,
            assistants: assistants.map((item) => ({ ...item })),
          }],
        };
      }
      if (atom === "chatAssistantsSave") {
        const target = assistants.find((item) => item.id === parsed.upsert.id);
        if (!target) {
          return {
            ok: true,
            frames: [{
              type: "chatAssistantsSaved",
              ok: false,
              reason: "not-found",
            }],
          };
        }
        const agentChanged = Boolean(parsed.upsert.agent)
          && parsed.upsert.agent !== target.agent;
        if (parsed.upsert.fallbackModel && agentChanged) {
          return {
            ok: true,
            frames: [{
              type: "chatAssistantsSaved",
              ok: false,
              reason: "invalid",
              problems: [{
                field: "fallbackModel",
                code: "not-offered",
                value: parsed.upsert.fallbackModel,
              }],
            }],
          };
        }
        if (parsed.ifMatch) {
          const strip = (value) => {
            const copy = { ...value };
            delete copy.uid;
            delete copy.runnable;
            delete copy.agentLabel;
            delete copy.unsupported;
            delete copy.health;
            return copy;
          };
          const expected = strip(parsed.ifMatch);
          const current = strip(target);
          const keys = new Set([...Object.keys(expected), ...Object.keys(current)]);
          for (const key of keys) {
            if (JSON.stringify(expected[key]) !== JSON.stringify(current[key])) {
              return {
                ok: true,
                frames: [{
                  type: "chatAssistantsSaved",
                  ok: false,
                  reason: "taken",
                }],
              };
            }
          }
        }
        Object.assign(target, parsed.upsert);
        if (agentChanged && !Object.prototype.hasOwnProperty.call(parsed.upsert, "fallbackModel")) {
          delete target.fallbackModel;
        }
        if (parsed.upsert.disabled === false) delete target.disabled;
        if (parsed.upsert.disabled === true) target.disabled = true;
        target.updatedAt = new Date().toISOString();
        return {
          ok: true,
          frames: [{
            type: "chatAssistantsSaved",
            ok: true,
            assistants: assistants.map((item) => ({ ...item })),
          }],
        };
      }
      if (atom === "setSessionModel") {
        const target = sessions.find((item) => item.sessionKey === parsed.sessionKey);
        if (!target) {
          return {
            ok: true,
            frames: [{
              type: "sessionModelSet",
              ok: false,
              reason: "not-found",
            }],
          };
        }
        target.model = typeof parsed.model === "string" ? parsed.model : "";
        target.effortOverride = null;
        return {
          ok: true,
          frames: [{
            type: "sessionModelSet",
            ok: true,
            sessionKey: target.sessionKey,
            model: target.model,
          }],
        };
      }
      if (atom === "triageView") {
        return {
          ok: true,
          frames: [{
            type: "triageView",
            view: { pending: triages.map((item) => ({ ...item })) },
          }],
        };
      }
    }

    if (args.includes("sessions")) {
      return sessions.map((item) => ({
        ...item,
        task: item.task ? { ...item.task } : item.task,
      }));
    }

    const optionsIndex = args.indexOf("options");
    if (optionsIndex >= 0) {
      const agent = args[args.indexOf("--agent") + 1];
      return {
        agents: agentDirectory.map((item) => ({ ...item })),
        agent,
        catalog: catalogs[agent],
      };
    }

    if (args.includes("save")) {
      const id = args[args.indexOf("save") + 1];
      const model = args[args.indexOf("--model") + 1];
      const agentIndex = args.indexOf("--agent");
      const effortIndex = args.indexOf("--effort");
      const target = assistants.find((item) => item.id === id);
      if (!target) return { ok: false, reason: "not-found" };
      if (agentIndex >= 0) {
        const nextAgent = args[agentIndex + 1];
        if (nextAgent !== target.agent) delete target.fallbackModel;
        target.agent = nextAgent;
      }
      target.model = model;
      if (effortIndex >= 0) target.effort = args[effortIndex + 1];
      target.updatedAt = new Date().toISOString();
      return { ok: true };
    }

    throw new Error(`Unexpected fake CLI call: ${args.join(" ")}`);
  }

  return {
    calls,
    runJson,
    get assistants() {
      return assistants;
    },
    get sessions() {
      return sessions;
    },
    get triages() {
      return triages;
    },
  };
}

async function snapshotFrom(cli) {
  const snapshot = await readSnapshot(cli, 4970);
  return {
    ...snapshot,
    snapshotId: "test-snapshot",
    createdAt: Date.now(),
  };
}

async function testSnapshotAndSanitize() {
  const cli = makeFakeCli([
    makeAssistant(),
    makeAssistant({
      id: "reviewer",
      name: "Reviewer",
      agent: "claude",
      model: "claude-a",
      effort: "medium",
      uid: "ai-reviewer",
      agentLabel: "Claude",
    }),
  ]);
  const snapshot = await snapshotFrom(cli);
  assert.equal(snapshot.assistants.length, 2);
  assert.deepEqual(snapshot.optionsByAgent.codex.models.map((item) => item.id), [
    "group/mg-dgz",
    "shared/model",
    "gpt-6.2-sol",
  ]);
  const gptModel = snapshot.optionsByAgent.codex.models.find(
    (item) => item.id === "gpt-6.2-sol",
  );
  assert.equal(gptModel.label, "GPT-6.2-Sol");
  assert.equal(gptModel.maker, "openai");
  assert.equal(snapshot.optionsByAgent.codex.routeByModel["shared/model"], "relay");
  assert.deepEqual(snapshot.optionsByAgent.codex.ownOnlyModels, [
    "group/mg-dgz",
    "gpt-6.2-sol",
  ]);
  assert.equal(
    modelAllowedForCredit(snapshot.optionsByAgent.codex, "shared/model", "account"),
    false,
  );
  assert.equal(
    modelAllowedForCredit(snapshot.optionsByAgent.codex, "shared/model", "credit"),
    true,
  );
  assert.equal(
    modelAllowedForCredit(snapshot.optionsByAgent.codex, "gpt-6.2-sol", "credit"),
    false,
  );
  assert.deepEqual(snapshot.optionsByAgent.codex.effortByModel["group/mg-dgz"].map((item) => item.id), [
    "low",
    "high",
    "ultra",
  ]);
  const summary = sanitizeAssistant(snapshot.assistants[0]);
  assert.deepEqual(summary, {
    id: "matrix",
    name: "Mira Bot",
    agent: "codex",
    agentLabel: "Codex",
    model: "group/mg-dgz",
    effort: "high",
    uid: "ai-matrix",
    face: "",
    disabled: false,
    runnable: true,
  });
  assert.equal(
    sanitizeAssistant(makeAssistant({ credit: "account" })).credit,
    "account",
  );
}

async function testPreflightRejectsIncompatibleAndUnchanged() {
  const cli = makeFakeCli([
    makeAssistant(),
    makeAssistant({
      id: "reviewer",
      name: "Reviewer",
      agent: "claude",
      model: "claude-a",
      effort: "medium",
    }),
  ]);
  const snapshot = await snapshotFrom(cli);
  const current = await cli.runJson(["--port", "4970", "call", "chatAssistants", "--args", "{}"]);
  const currentAssistants = current.frames[0].assistants;

  const incompatible = preflightUpdates(snapshot, currentAssistants, [
    { id: "matrix", model: "shared/model", effort: "high" },
    { id: "reviewer", model: "shared/model", effort: "low" },
  ]);
  assert.equal(incompatible.problems.length, 1);
  assert.equal(incompatible.problems[0].field, "effort");

  const unchanged = preflightUpdates(snapshot, currentAssistants, [
    { id: "matrix", model: "group/mg-dgz" },
  ]);
  assert.equal(unchanged.problems.length, 0);
  assert.deepEqual(unchanged.unchanged, ["matrix"]);
  assert.equal(unchanged.plans.length, 0);
}

async function testSnapshotIncludesAvailableAgents() {
  const cli = makeFakeCli(
    [makeAssistant({ credit: "account" })],
    [],
    [
      { id: "codex", label: "Codex", installed: true, canBeAssistant: true },
      {
        id: "acp-sigmaagents",
        label: "SigmaAgents",
        installed: true,
        canBeAssistant: true,
      },
      {
        id: "echo",
        label: "echo",
        installed: false,
        canBeAssistant: false,
      },
    ],
  );
  const snapshot = await snapshotFrom(cli);
  assert.ok(snapshot.agents.some((agent) => agent.id === "acp-sigmaagents"));
  assert.ok(!snapshot.agents.some((agent) => agent.id === "echo"));
  assert.ok(snapshot.optionsByAgent["acp-sigmaagents"]);
  const client = clientSnapshot(snapshot, "test-snapshot");
  assert.deepEqual(client.agents, snapshot.agents);
  assert.equal(client.assistants[0].credit, "account");
  const versioned = clientSnapshot(
    { ...snapshot, pluginVersion: "0.9.17", pluginMode: "dev" },
    "versioned-snapshot",
  );
  assert.equal(versioned.pluginVersion, "0.9.17");
  assert.equal(versioned.pluginMode, "dev");
}

async function testCreditSourceIsRespected() {
  const cli = makeFakeCli([
    makeAssistant({
      credit: "account",
      model: "group/mg-dgz",
    }),
  ]);
  const snapshot = await snapshotFrom(cli);
  const current = await cli.runJson([
    "--port",
    "4970",
    "call",
    "chatAssistants",
    "--args",
    "{}",
  ]);
  const blocked = preflightUpdates(snapshot, current.frames[0].assistants, [{
    id: "matrix",
    model: "shared/model",
  }]);
  assert.equal(blocked.problems.length, 1);
  assert.equal(blocked.problems[0].code, "model-not-for-credit");
  assert.equal(blocked.problems[0].credit, "account");

  const applied = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "gpt-6.2-sol" }],
  });
  assert.equal(applied.ok, true);
  assert.equal(cli.assistants[0].credit, "account");
  const saveCall = cli.calls
    .filter((args) => args.includes("chatAssistantsSave"))
    .at(-1);
  const saveArgs = JSON.parse(saveCall[saveCall.indexOf("--args") + 1]);
  assert.equal(saveArgs.upsert.credit, "account");
}

async function testApplyPreservesConfigAndUsesIfMatch() {
  const cli = makeFakeCli([
    makeAssistant(),
    makeAssistant({
      id: "reviewer",
      name: "Reviewer",
      agent: "claude",
      model: "claude-a",
      effort: "medium",
      uid: "ai-reviewer",
      agentLabel: "Claude",
    }),
  ]);
  const snapshot = await snapshotFrom(cli);
  const beforeSaveCalls = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [
      { id: "matrix", model: "shared/model", effort: "high" },
      { id: "reviewer", model: "shared/model", effort: "high" },
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.applied, 2);
  assert.equal(cli.assistants[0].model, "shared/model");
  assert.equal(cli.assistants[0].effort, "high");
  assert.equal(cli.assistants[0].job, "Keep the job");
  assert.deepEqual(cli.assistants[0].skills, ["one", "two"]);
  assert.deepEqual(cli.assistants[0].mcp, ["github"]);
  assert.equal(cli.assistants[0].workdir, "C:\\project");
  assert.equal(cli.assistants[0].fallbackModel, "profile:magpie~group/mg-dgz");
  assert.equal(cli.assistants[1].model, "shared/model");
  assert.equal(cli.assistants[1].effort, "high");
  assert.equal(cli.assistants[1].job, "Keep the job");

  const saveCalls = cli.calls.slice(beforeSaveCalls).filter((args) => args.includes("chatAssistantsSave"));
  assert.equal(saveCalls.length, 2);
  const firstArgs = JSON.parse(saveCalls[0][saveCalls[0].indexOf("--args") + 1]);
  assert.ok(firstArgs.ifMatch);
  assert.equal(firstArgs.upsert.job, "Keep the job");
  assert.deepEqual(firstArgs.upsert.skills, ["one", "two"]);
  assert.equal(Object.prototype.hasOwnProperty.call(firstArgs.upsert, "agentLabel"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(firstArgs.upsert, "runnable"), false);
}

async function testRejectsStaleSnapshotWithoutWrites() {
  const cli = makeFakeCli([makeAssistant()]);
  const snapshot = await snapshotFrom(cli);
  cli.assistants[0].name = "Changed elsewhere";
  cli.assistants[0].updatedAt = "2026-12-28T01:00:00+08:00";
  const before = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "shared/model", effort: "high" }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "invalid");
  assert.equal(result.problems[0].code, "changed");
  const writes = cli.calls.slice(before).filter((args) => args.includes("chatAssistantsSave"));
  assert.equal(writes.length, 0);
}

async function testHostRefusalIsReported() {
  const cli = makeFakeCli([makeAssistant()]);
  const originalRun = cli.runJson;
  cli.runJson = async (args) => {
    if (args.includes("chatAssistantsSave")) {
      cli.calls.push(args);
      return {
        ok: true,
        frames: [{
          type: "chatAssistantsSaved",
          ok: false,
          reason: "taken",
        }],
      };
    }
    return originalRun(args);
  };
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "shared/model", effort: "high" }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "apply_failed");
  assert.equal(result.failure.reason, "taken");
  assert.equal(result.partial, false);
}

async function testLargeObjectOmitsIfMatchButKeepsUpsert() {
  const large = makeAssistant({
    job: "x".repeat(24000),
  });
  const cli = makeFakeCli([large]);
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "shared/model", effort: "high" }],
  });
  assert.equal(result.ok, true);
  const saveCall = cli.calls.find((args) => args.includes("chatAssistantsSave"));
  const parsed = JSON.parse(saveCall[saveCall.indexOf("--args") + 1]);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, "ifMatch"), false);
  assert.equal(parsed.upsert.job.length, 24000);
}

async function testLargeAgentSwitchFallbackUsesTargetAgent() {
  const cli = makeFakeCli([
    makeAssistant({ job: "x".repeat(40000) }),
    makeAssistant({
      id: "reviewer",
      name: "Reviewer",
      agent: "claude",
      model: "claude-a",
      effort: "medium",
      uid: "ai-reviewer",
    }),
  ]);
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", agent: "claude", model: "claude-a", effort: "medium" }],
  });
  assert.equal(result.ok, true);
  const saveCall = cli.calls.find((args) =>
    args.includes("save") && !args.includes("chatAssistantsSave"));
  assert.ok(saveCall, "large config should use the CLI fallback");
  assert.equal(saveCall[saveCall.indexOf("--agent") + 1], "claude");
  assert.equal(cli.assistants[0].agent, "claude");
  assert.equal(cli.assistants[0].model, "claude-a");
}

async function testSaveResultIsVerified() {
  const cli = makeFakeCli([makeAssistant()]);
  const originalRun = cli.runJson;
  cli.runJson = async (args) => {
    const output = await originalRun(args);
    if (args.includes("chatAssistantsSave")) {
      cli.assistants[0].model = "group/mg-dgz";
    }
    return output;
  };
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "shared/model", effort: "high" }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "apply_failed");
  assert.equal(result.failure.reason, "verify-failed");
  assert.equal(result.failure.problems[0].expected.model, "shared/model");
  assert.equal(result.failure.problems[0].actual.model, "group/mg-dgz");
}

async function testModelSwitchRejectsKeptEffortNotOnMenu() {
  const cli = makeFakeCli([
    makeAssistant({ effort: "ultra" }),
    makeAssistant({ id: "developer", name: "Developer", effort: "ultra" }),
  ]);
  const snapshot = await snapshotFrom(cli);
  const before = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "gpt-6.2-sol" }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "invalid");
  assert.equal(result.problems.length, 1);
  assert.equal(result.problems[0].id, "matrix");
  assert.equal(result.problems[0].field, "effort");
  assert.equal(result.problems[0].code, "kept-effort-not-on-model");
  assert.equal(result.problems[0].value, "ultra");
  assert.equal(cli.assistants[0].model, "group/mg-dgz");
  const writes = cli.calls.slice(before)
    .filter((args) => args.includes("chatAssistantsSave"));
  assert.equal(writes.length, 0);
}

async function testKeptEffortAllowedOnNewModelWrites() {
  const cli = makeFakeCli([makeAssistant({ effort: "high" })]);
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "gpt-6.2-sol" }],
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(cli.assistants[0].model, "gpt-6.2-sol");
  assert.equal(cli.assistants[0].effort, "high");
}

async function testAgentSwitchKeepsConfig() {
  const cli = makeFakeCli([
    makeAssistant(),
    makeAssistant({
      id: "reviewer",
      name: "Reviewer",
      agent: "claude",
      model: "claude-a",
      effort: "medium",
      agentLabel: "Claude",
    }),
  ]);
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", agent: "claude", model: "claude-a", effort: "medium" }],
  });
  assert.equal(result.ok, true);
  assert.equal(cli.assistants[0].agent, "claude");
  assert.equal(cli.assistants[0].model, "claude-a");
  assert.equal(cli.assistants[0].effort, "medium");
  assert.equal(cli.assistants[0].job, "Keep the job");
  assert.deepEqual(cli.assistants[0].skills, ["one", "two"]);
  assert.equal(
    Object.prototype.hasOwnProperty.call(cli.assistants[0], "fallbackModel"),
    false,
  );
}

async function testAgentSwitchToSigmaAgentsDropsStaleFallback() {
  const cli = makeFakeCli(
    [
      makeAssistant({ credit: "account" }),
      makeAssistant({
        id: "developer",
        name: "Developer",
        uid: "ai-developer",
        credit: "account",
      }),
    ],
    [],
    [
      { id: "codex", label: "Codex", installed: true, canBeAssistant: true },
      {
        id: "acp-sigmaagents",
        label: "SigmaAgents",
        installed: true,
        canBeAssistant: true,
      },
    ],
  );
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [
      {
        id: "matrix",
        agent: "acp-sigmaagents",
        model: "console-deepseek/deepseek-flash",
      },
      {
        id: "developer",
        agent: "acp-sigmaagents",
        model: "vipai/gpt-6.1-sol",
      },
    ],
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.applied, 2);
  assert.equal(cli.assistants[0].agent, "acp-sigmaagents");
  assert.equal(cli.assistants[0].model, "console-deepseek/deepseek-flash");
  assert.equal(cli.assistants[1].agent, "acp-sigmaagents");
  assert.equal(cli.assistants[1].model, "vipai/gpt-6.1-sol");
  assert.equal(
    Object.prototype.hasOwnProperty.call(cli.assistants[0], "fallbackModel"),
    false,
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(cli.assistants[1], "fallbackModel"),
    false,
  );
  assert.ok(result.notes.some((note) => note.includes("备用模型")));

  const saveCall = cli.calls.find((args) => args.includes("chatAssistantsSave"));
  const parsed = JSON.parse(saveCall[saveCall.indexOf("--args") + 1]);
  assert.equal(
    Object.prototype.hasOwnProperty.call(parsed.upsert, "fallbackModel"),
    false,
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(parsed.ifMatch, "fallbackModel"),
    true,
  );
}

async function testSessionMappingUsesExecutorOrDispatcher() {
  const cli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({
        id: "developer",
        name: "Developer",
        uid: "ai-developer",
      }),
    ],
    [
      makeSession({
        sessionKey: "codex:matrix-own",
        title: "Matrix own task",
        task: {
          dispatcher: "ai-matrix",
          requester: "usr_test",
          origin: { room: "dm-ai-matrix+usr_test", seq: 5, thread: null },
          record: 9,
        },
      }),
      makeSession({
        sessionKey: "codex:developer-task",
        title: "Developer task",
        task: {
          dispatcher: "ai-matrix",
          assistant: "ai-developer",
          requester: "usr_test",
        },
      }),
      makeSession({
        sessionKey: "codex:not-a-task",
        task: null,
      }),
    ],
  );
  const snapshot = await snapshotFrom(cli);
  assert.deepEqual(
    snapshot.sessions.map((session) => [session.sessionKey, session.botId]),
    [
      ["codex:matrix-own", "matrix"],
      ["codex:developer-task", "developer"],
    ],
  );
  const matrixOwn = snapshot.sessions.find(
    (session) => session.sessionKey === "codex:matrix-own",
  );
  assert.equal(matrixOwn.chatRoom, "dm-ai-matrix+usr_test");
  assert.equal(matrixOwn.chatSeq, 9);
  assert.deepEqual(
    chatTargetForSession(snapshot.sessions, "codex:matrix-own"),
    { room: "dm-ai-matrix+usr_test", seq: 9 },
  );
  assert.equal(chatTargetForSession(snapshot.sessions, "codex:missing"), null);
}

async function testFlowMappingForSessions() {
  const rawTask = {
    sessionKey: "codex:flow-task",
    title: "接入真实任务流转",
    agent: "codex",
    model: "gpt-6.2-sol",
    effort: "high",
    runState: "running",
    phase: "streaming",
    updatedAt: 1798591717432,
    createdAt: 1798591715632,
    task: {
      dispatcher: "ai-matrix",
      assistant: "ai-developer-uvjoiv",
      origin: { room: "dm-ai-matrix+usr_test", seq: 1346, thread: null },
      record: 1348,
      doerDm: { room: "dm-ai-developer-uvjoiv+usr_test", seq: 46 },
      title: "接入真实任务流转",
      at: 1798591715577,
    },
  };
  assert.deepEqual(flowOfSession(rawTask), {
    sessionKey: "codex:flow-task",
    title: "接入真实任务流转",
    dispatcher: "ai-matrix",
    executor: "ai-developer-uvjoiv",
    selfExecuted: false,
    chatRoom: "dm-ai-matrix+usr_test",
    chatSeq: 1348,
    doerRoom: "dm-ai-developer-uvjoiv+usr_test",
    doerSeq: 46,
    status: "running",
    phase: "streaming",
    updatedAt: 1798591717432,
    createdAt: 1798591715632,
    taskAt: 1798591715577,
    completedAt: 0,
    returnedAt: 0,
    returned: false,
  });
  assert.equal(
    flowOfSession({
      sessionKey: "codex:self-task",
      runState: "completed",
      task: { dispatcher: "ai-matrix", origin: { room: "dm-ai-matrix+usr_test", seq: 2 } },
    }).selfExecuted,
    true,
  );
  assert.equal(flowOfSession({ sessionKey: "codex:plain-chat", runState: "idle" }), null);
  assert.equal(flowOfSession({ sessionKey: "codex:no-dispatcher", task: { assistant: "ai-x" } }), null);
  const returned = flowOfSession({
    sessionKey: "codex:returned",
    runState: "completed",
    task: {
      dispatcher: "ai-matrix",
      assistant: "ai-developer",
      returnedAt: 1798591800000,
      completedAt: 1798591799000,
    },
  });
  assert.equal(returned.returned, true);
  assert.equal(returned.returnedAt, 1798591800000);
  assert.equal(returned.completedAt, 1798591799000);
  const awaitingFlow = flowOfSession({
    sessionKey: "codex:awaiting-task",
    runState: "running",
    awaiting: true,
    phase: "streaming",
    updatedAt: 1798591717432,
    task: {
      dispatcher: "ai-matrix",
      assistant: "ai-developer",
      origin: { room: "dm-ai-matrix+usr_test", seq: 3 },
    },
  });
  assert.equal(awaitingFlow.status, "waiting");
  assert.equal(sessionStatusOf({ awaiting: true, runState: "completed" }), "waiting");
  assert.equal(sessionStatusOf({ runState: "completed" }), "completed");

  const rawSessions = [
    rawTask,
    { sessionKey: "codex:plain-chat", runState: "idle" },
  ];
  assert.deepEqual(
    sessionFlowsForSessionKeys(rawSessions, [
      "codex:flow-task",
      "codex:plain-chat",
      "codex:missing",
      "codex:flow-task",
    ]).flows,
    {
      "codex:flow-task": flowOfSession(rawTask),
      "codex:plain-chat": null,
      "codex:missing": null,
    },
  );
  assert.deepEqual(
    sessionFlowsForSessionKeys(rawSessions, [
      "codex:flow-task",
      "codex:plain-chat",
      "codex:missing",
      "codex:flow-task",
    ]).models,
    {
      "codex:flow-task": { model: "gpt-6.2-sol", effort: "high" },
      "codex:plain-chat": { model: "", effort: "" },
      "codex:missing": null,
    },
  );
  const cli = { async runJson() { return rawSessions; } };
  const read = await readSessionTargets(cli, 4970, ["codex:flow-task", "codex:plain-chat"]);
  assert.deepEqual(read.targets, {
    "codex:flow-task": { room: "dm-ai-matrix+usr_test", seq: 1348 },
    "codex:plain-chat": null,
  });
  assert.deepEqual(read.flows, {
    "codex:flow-task": flowOfSession(rawTask),
    "codex:plain-chat": null,
  });
  assert.deepEqual(read.models, {
    "codex:flow-task": { model: "gpt-6.2-sol", effort: "high" },
    "codex:plain-chat": { model: "", effort: "" },
  });
  assert.deepEqual(
    await readSessionTargets(cli, 4970, []),
    { targets: {}, flows: {}, models: {} },
  );

  const assistants = [
    makeAssistant(),
    makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer-uvjoiv" }),
  ];
  const snapshot = await readSnapshot(
    makeFakeCli(assistants, [{ ...rawTask }]),
    4970,
  );
  const session = snapshot.sessions[0];
  assert.equal(session.doerRoom, "dm-ai-developer-uvjoiv+usr_test");
  assert.equal(session.doerSeq, 46);
  assert.equal(session.phase, "streaming");
  assert.equal(session.taskAt, 1798591715577);
  assert.equal(session.returned, false);
  const awaitingSnapshot = await readSnapshot(
    makeFakeCli(assistants, [{ ...rawTask, awaiting: true }]),
    4970,
  );
  assert.equal(awaitingSnapshot.sessions[0].status, "waiting");
}

async function testSyncSessionModel() {
  const cli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({
        id: "developer",
        name: "Developer",
        uid: "ai-developer",
      }),
    ],
    [
      makeSession({
        sessionKey: "codex:sync-session",
        model: "group/mg-dgz",
        runState: "running",
        task: {
          dispatcher: "ai-matrix",
          assistant: "ai-developer",
          requester: "usr_test",
        },
      }),
    ],
  );
  const snapshot = await snapshotFrom(cli);
  const synced = await syncSessionModel(cli, {
    port: 4970,
    snapshot,
    sessionKey: "codex:sync-session",
    model: "shared/model",
    agent: "codex",
  });
  assert.equal(synced.ok, true);
  assert.equal(synced.model, "shared/model");
  assert.equal(synced.effortCleared, true);
  const writes = cli.calls.filter((args) => args.includes("setSessionModel"));
  assert.equal(writes.length, 1);
  const writeArgs = JSON.parse(writes[0][writes[0].indexOf("--args") + 1]);
  assert.equal(writeArgs.sessionKey, "codex:sync-session");
  assert.equal(writeArgs.model, "shared/model");

  const invalid = await syncSessionModel(cli, {
    port: 4970,
    snapshot,
    sessionKey: "codex:sync-session",
    model: "not-on-menu",
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "session-model-not-on-menu");
  assert.equal(cli.calls.filter((args) => args.includes("setSessionModel")).length, 1);

  const dmCli = makeFakeCli(
    [makeAssistant()],
    [
      makeSession({
        sessionKey: "codex:dm-chat",
        title: "主 Bot 私聊",
        model: "gpt-6.2-sol",
        runState: "running",
        task: null,
        chat: { assistant: "ai-matrix", room: "dm-ai-matrix+usr_test", thread: null },
      }),
      makeSession({
        sessionKey: "codex:profile-chat",
        title: "走 profile 的同款模型",
        model: "profile:magpie~group/mg-dgz",
        runState: "running",
        task: null,
        chat: { assistant: "ai-matrix", room: "dm-ai-matrix+usr_test", thread: null },
      }),
    ],
  );
  const dmSnapshot = await snapshotFrom(dmCli);
  assert.equal(
    dmSnapshot.sessions.some((item) => item.sessionKey === "codex:dm-chat"),
    false,
  );
  const dmSynced = await syncSessionModel(dmCli, {
    port: 4970,
    snapshot: dmSnapshot,
    sessionKey: "codex:dm-chat",
    model: "group/mg-dgz",
    agent: "codex",
  });
  assert.equal(dmSynced.ok, true);
  assert.equal(dmSynced.model, "group/mg-dgz");
  assert.equal(dmSynced.effortCleared, true);
  assert.equal(
    dmCli.calls.filter((args) => args.includes("setSessionModel")).length,
    1,
  );
  assert.equal(
    dmCli.sessions.find((item) => item.sessionKey === "codex:dm-chat").model,
    "group/mg-dgz",
  );
  const dmUnchanged = await syncSessionModel(dmCli, {
    port: 4970,
    snapshot: dmSnapshot,
    sessionKey: "codex:dm-chat",
    model: "group/mg-dgz",
    agent: "codex",
  });
  assert.equal(dmUnchanged.ok, true);
  assert.equal(dmUnchanged.unchanged, true);
  assert.equal(
    dmCli.calls.filter((args) => args.includes("setSessionModel")).length,
    1,
  );
  const profileSynced = await syncSessionModel(dmCli, {
    port: 4970,
    snapshot: dmSnapshot,
    sessionKey: "codex:profile-chat",
    model: "group/mg-dgz",
    agent: "codex",
  });
  assert.equal(profileSynced.ok, true);
  assert.equal(profileSynced.model, "group/mg-dgz");
  assert.equal(profileSynced.effortCleared, true);
  assert.equal(
    dmCli.calls.filter((args) => args.includes("setSessionModel")).length,
    2,
  );
  assert.equal(
    dmCli.sessions.find((item) => item.sessionKey === "codex:profile-chat").model,
    "group/mg-dgz",
  );
}

async function testAttentionItems() {
  const cli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer" }),
    ],
    [],
    [],
    [
      {
        id: "tr_wait_1",
        disposition: "pending",
        title: "等你确认的发布",
        summary: "确认是否一起发布",
        whoUid: "ai-developer",
        whoName: "Developer",
        bucket: "must_decide",
        waitState: "asking",
        priority: 2,
        waitingSince: 1798600000000,
        updatedAt: 1798600000001,
        origin: {
          room: "dm-ai-matrix+usr_test",
          seq: 1645,
          taskKey: "codex:await-task",
        },
      },
      {
        id: "tr_done_1",
        disposition: "auto_cleared",
        title: "已经收掉的事",
        whoUid: "ai-developer",
      },
      {
        id: "tr_named_1",
        disposition: "pending",
        title: "按 namedBy 关联",
        whoUid: "ai-matrix",
        waitState: "done",
        namedBy: { session: "codex:named" },
      },
    ],
  );
  const read = await readAttention(cli, 4970);
  assert.equal(read.total, 3);
  assert.equal(read.items.length, 2);
  assert.deepEqual(read.items[0], {
    id: "tr_wait_1",
    title: "等你确认的发布",
    summary: "确认是否一起发布",
    whoUid: "ai-developer",
    whoName: "Developer",
    sessionKey: "codex:await-task",
    room: "dm-ai-matrix+usr_test",
    seq: 1645,
    bucket: "must_decide",
    waitState: "asking",
    priority: 2,
    waitingSince: 1798600000000,
    updatedAt: 1798600000001,
  });
  assert.equal(read.items[1].sessionKey, "codex:named");
  assert.equal(read.items[1].room, "");
  assert.equal(read.items[1].seq, 0);
  assert.equal(cli.calls.some((args) => args.includes("triageView")), true);
}

function makeFakeWsClass(onFrame, sink) {
  return class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.listeners = {};
      this.closed = false;
      queueMicrotask(() => this.dispatch("open", {}));
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    dispatch(type, data) {
      for (const fn of this.listeners[type] || []) fn(data);
    }
    send(text) {
      const frame = JSON.parse(text);
      sink.push({ url: this.url, frame });
      queueMicrotask(() => {
        const reply = onFrame(frame);
        if (reply) {
          this.dispatch("message", {
            data: JSON.stringify({
              type: "shellOp",
              op: frame.op || "interact",
              ...reply,
            }),
          });
        }
      });
    }
    close() {
      this.closed = true;
    }
  };
}

function makeMobileDomFake(onClickEvent, sink, opts = {}) {
  const state = { topicTabOpen: false, threadOpened: false, roomOpened: false };
  const onFrame = (frame) => {
    if (opts.mobileOffline && frame.shell === "mobile") {
      return { ok: false, shell: "mobile", error: "no 'mobile' shell attached to this server" };
    }
    if (frame.shell === "desktop-client" || frame.shell === "") {
      if (opts.desktopOffline || frame.shell !== "desktop-client") {
        return { ok: false, shell: frame.shell, error: `no '${frame.shell || "desktop"}' shell attached to this server` };
      }
      const v = String(frame.args?.value || "");
      if (opts.refuseThread && frame.args?.command === "chat.open" && v.endsWith("/thread")) {
        return { ok: true, shell: frame.shell, result: { ok: false, error: "no door" } };
      }
      return { ok: true, shell: frame.shell, result: { ok: true, text: v } };
    }
    const a = frame.args || {};
    if (a.action === "ui") {
      // mobile shell must NEVER receive semantic chat.open / place.open from open_chat
      return { ok: true, shell: "mobile", result: { ok: false, error: `unknown ui command '${a.command}'` } };
    }
    if (a.action === "list") {
      const sel = String(a.selector || "");
      if (opts.emptyList) {
        return { ok: true, shell: "mobile", result: { ok: true, matched: 0, elements: [] } };
      }
      if (opts.kindsOnly && sel === "[data-mx-kinds]") {
        return {
          ok: true, shell: "mobile",
          result: {
            ok: true, matched: 2,
            elements: [
              { role: "tab", text: opts.unreadTopicTab ? "话题未读" : "话题", selector: '[data-mx-kind="thread"]' },
              { role: "tab", text: "全部", selector: '[data-mx-kind="all"]' },
            ],
          },
        };
      }
      if (opts.kindsOnly && sel !== "[data-mx-kinds]") {
        return { ok: true, shell: "mobile", result: { ok: true, matched: 0, elements: [] } };
      }
      return {
        ok: true, shell: "mobile",
        result: {
          ok: true, matched: 2,
          elements: [
            { role: "tab", text: "全部", selector: "#filter-all" },
            { role: "tab", text: "话题", selector: "#filter-topics" },
          ],
        },
      };
    }
    if (a.action === "click") {
      const sel = String(a.selector || "");
      onClickEvent?.(sel);
      if (sel === "#filter-topics" || sel === '[data-mx-kind="thread"]') state.topicTabOpen = true;
      if (sel === "#filter-all" || sel === '[data-mx-kind="all"]') state.topicTabOpen = false;
      if (sel.startsWith("[data-chat-thread-item=")) {
        state.threadOpened = true;
      }
      if (sel.startsWith("[data-chat-room-row=")) {
        state.roomOpened = true;
      }
      if (sel.startsWith("[data-chat-thread-summary=")) {
        state.threadOpened = true;
      }
      return { ok: true, shell: "mobile", result: { ok: true, matched: 1, text: "clicked" } };
    }
    // action === "read"
    const sel = String(a.selector || "");
    let matched = 0;
    let text = "";
    if (sel === 'nav button[data-mx-tab="chats"]') { matched = 1; text = "消息"; }
    else if (sel.startsWith("[data-chat-thread-item=")) {
      matched = (!opts.threadItemMissing && state.topicTabOpen) ? 1 : 0;
      text = matched ? "话题行" : "";
    } else if (sel.startsWith("[data-chat-room-row=")) {
      matched = opts.roomMissing ? 0 : 1;
      text = matched ? "房间行" : "";
    } else if (sel.startsWith("[data-chat-thread-summary=")) {
      matched = opts.summaryMissing ? 0 : (state.roomOpened ? 1 : 0);
      text = matched ? "1 条回复" : "";
    } else if (sel === "[data-chat-thread-view], [data-chat-thread-panel]") {
      matched = (!opts.threadViewMissing && state.threadOpened) ? 1 : 0;
    }
    return { ok: true, shell: "mobile", result: { ok: true, matched, text } };
  };
  return { onFrame, state };
}

async function testOpenMobileNativeViaInteractDirect() {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "mira-mobile-native-test-"));
  await fs.mkdir(path.join(tmpHome, "run"), { recursive: true });
  await fs.writeFile(path.join(tmpHome, "run", "local-4970.token"), "tok\n", "utf8");
  const env = { MIRASIM_HOME: tmpHome };
  try {
    const clicked = [];
    const sink = [];
    const fake = makeMobileDomFake((sel) => clicked.push(sel), []);
    const wsImpl = makeFakeWsClass(fake.onFrame, sink);
    const r = await openMobileNativeViaInteract(4970, {
      room: "room+x=1", seq: 778, openThread: true, sleepImpl: async () => {},
    }, { env, wsImpl });
    assert.equal(r.ok, true);
    assert.equal(r.route, "mobile-thread-item");
    assert.equal(r.verified, true);
    assert.ok(clicked.some((s) => s === '[data-chat-thread-item="room+x=1#778"]'), `点击精确话题行选择器: ${JSON.stringify(clicked)}`);
    assert.ok(sink.every((s) => s.frame.args.action !== "ui"), "mobile 原生路径绝不发送语义 ui 命令");

    // Fallback to room + thread summary when thread item missing from list
    const c2 = [];
    const fake2 = makeMobileDomFake((sel) => c2.push(sel), [], { threadItemMissing: true });
    const r2 = await openMobileNativeViaInteract(4970, {
      room: "room-b", seq: 889, openThread: true, sleepImpl: async () => {},
    }, { env, wsImpl: makeFakeWsClass(fake2.onFrame, []) });
    assert.equal(r2.ok, true);
    assert.equal(r2.route, "mobile-room-thread-summary");
    assert.ok(c2.includes('[data-chat-room-row="room-b"]') && c2.includes('[data-chat-thread-summary="889"]'), `回退点击房间行与线程摘要: ${JSON.stringify(c2)}`);

    // Room missing -> actionable Chinese error, never raw ui error
    const fake3 = makeMobileDomFake(() => {}, [], { threadItemMissing: true, roomMissing: true });
    const r3 = await openMobileNativeViaInteract(4970, {
      room: "room-c", seq: 10, openThread: true, sleepImpl: async () => {},
    }, { env, wsImpl: makeFakeWsClass(fake3.onFrame, []) });
    assert.equal(r3.ok, false);
    assert.match(r3.error, /手机端消息列表中未找到/);
    assert.doesNotMatch(r3.error, /unknown ui command/);

    // Topic tab with unread marker inside [data-mx-kinds] and no section container
    const kindsClicked = [];
    const fakeKinds = makeMobileDomFake((sel) => kindsClicked.push(sel), [], {
      kindsOnly: true,
      unreadTopicTab: true,
    });
    const rKinds = await openMobileNativeViaInteract(4970, {
      room: "room-k", seq: 901, openThread: true, sleepImpl: async () => {},
    }, { env, wsImpl: makeFakeWsClass(fakeKinds.onFrame, []) });
    assert.equal(rKinds.ok, true);
    assert.equal(rKinds.route, "mobile-thread-item");
    assert.equal(rKinds.verified, true);
    assert.ok(
      kindsClicked.includes('[data-mx-kind="thread"]'),
      `带未读文本的话题 tab 应点到 data-mx-kind: ${JSON.stringify(kindsClicked)}`,
    );
    assert.ok(kindsClicked.includes('[data-chat-thread-item="room-k#901"]'));

    // List returns nothing -> direct doClick [data-mx-kind="thread"] fallback
    const emptyClicked = [];
    const fakeEmpty = makeMobileDomFake((sel) => emptyClicked.push(sel), [], { emptyList: true });
    const rEmpty = await openMobileNativeViaInteract(4970, {
      room: "room-e", seq: 902, openThread: true, sleepImpl: async () => {},
    }, { env, wsImpl: makeFakeWsClass(fakeEmpty.onFrame, []) });
    assert.equal(rEmpty.ok, true);
    assert.equal(rEmpty.route, "mobile-thread-item");
    assert.ok(emptyClicked.includes('[data-mx-kind="thread"]'));

    // Thread view never appears -> ok:false with mobile_thread_unverified, never ok:true
    const unverifiedClicked = [];
    const fakeUnverified = makeMobileDomFake((sel) => unverifiedClicked.push(sel), [], {
      threadViewMissing: true,
    });
    const rUnverified = await openMobileNativeViaInteract(4970, {
      room: "room-u", seq: 77, openThread: true, sleepImpl: async () => {},
    }, { env, wsImpl: makeFakeWsClass(fakeUnverified.onFrame, []) });
    assert.equal(rUnverified.ok, false);
    assert.equal(rUnverified.code, "mobile_thread_unverified");
    assert.match(rUnverified.error, /未能确认已进入目标话题视图/);
    assert.doesNotMatch(rUnverified.error, /unknown ui command/);
    assert.ok(unverifiedClicked.includes('[data-chat-thread-item="room-u#77"]'));
  } finally {
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
}

async function testOpenChatCard() {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "mira-open-chat-test-"));
  await fs.mkdir(path.join(tmpHome, "run"), { recursive: true });
  await fs.writeFile(path.join(tmpHome, "run", "local-4970.token"), "test-ws-token\n", "utf8");
  const env = { MIRASIM_HOME: tmpHome };
  try {
    const cliCalls = [];
    const cli = {
      env,
      async runJson(args) {
        cliCalls.push(args);
        throw new Error(`Unexpected CLI fallback: ${args.join(" ")}`);
      },
    };

    // 1) Desktop native shell: direct WS shellOp with target main, no shell field
    const deskSent = [];
    const deskWs = makeFakeWsClass(
      (frame) => ({ ok: true, shell: "desktop", result: { ok: true, matched: 1, text: frame.args.value, window: "main" } }),
      deskSent,
    );
    const deskResult = await openChatCard(cli, 4970, {
      room: "dm-ai-matrix+usr_test",
      seq: 663,
      env,
      wsImpl: deskWs,
    });
    assert.equal(deskResult.ok, true);
    assert.equal(deskSent.length, 1);
    assert.equal(deskSent[0].url, `ws://127.0.0.1:4970/ws?token=${encodeURIComponent("test-ws-token")}`);
    assert.deepEqual(deskSent[0].frame, {
      type: "shellOp",
      op: "interact",
      target: "main",
      args: { action: "ui", command: "chat.open", value: "dm-ai-matrix+usr_test#663/thread" },
    });
    assert.equal(cliCalls.length, 0);

    // 2) Desktop /thread place refused -> fallback to room#seq jump place
    const fbSent = [];
    const fbWs = makeFakeWsClass(
      (frame) => frame.args.value.endsWith("/thread")
        ? { ok: true, shell: "desktop", result: { ok: false, error: "this window has no channels" } }
        : { ok: true, shell: "desktop", result: { ok: true, text: frame.args.value, window: "main" } },
      fbSent,
    );
    const fbResult = await openChatCard(cli, 4970, { room: "r1", seq: 77, env, wsImpl: fbWs });
    assert.equal(fbResult.ok, true);
    assert.deepEqual(fbSent.map((s) => s.frame.args.value), ["r1#77/thread", "r1#77"]);
    assert.ok(fbSent.every((s) => s.frame.target === "main" && !("shell" in s.frame)));

    // 3) Phone native mobile shell: uses official interact state machine, never chat.open ui command, never desktop
    const phSent = [];
    const phFake = makeMobileDomFake(() => {}, phSent);
    const phWs = makeFakeWsClass(phFake.onFrame, phSent);
    const phResult = await openChatCard(cli, 4970, {
      room: "dm-a+usr_test",
      seq: 1926,
      display: "phone",
      env,
      wsImpl: phWs,
    });
    assert.equal(phResult.ok, true);
    assert.equal(phResult.route, "mobile-thread-item");
    assert.ok(phSent.length > 1);
    assert.ok(phSent.every((s) => s.frame.shell === "mobile" && !("target" in s.frame)));
    assert.ok(phSent.every((s) => s.frame.args.action !== "ui"), "手机原生话题跳转绝不向 mobile 壳发送 chat.open 等 ui 命令");
    const clicks = phSent.filter((s) => s.frame.args.action === "click").map((s) => s.frame.args.selector);
    assert.ok(clicks.includes('[data-chat-thread-item="dm-a+usr_test#1926"]'), `手机精确点击目标话题行: ${JSON.stringify(clicks)}`);

    // 4) Phone mobile offline -> desktop-client chat.open fallback; /thread refused falls back to room#seq; mobile never chat.open
    const phFbSent = [];
    const phFbFake = makeMobileDomFake(() => {}, phFbSent, { mobileOffline: true, refuseThread: true });
    const phFb = await openChatCard(cli, 4970, { room: "r9", seq: 31, display: "phone", env, wsImpl: makeFakeWsClass(phFbFake.onFrame, phFbSent) });
    assert.equal(phFb.ok, true);
    const deskVals = phFbSent.filter((s) => s.frame.shell === "desktop-client").map((s) => s.frame.args.value);
    assert.deepEqual(deskVals, ["r9#31/thread", "r9#31"]);
    assert.ok(phFbSent.filter((s) => s.frame.shell === "mobile").every((s) => s.frame.args.action !== "ui"));

    // 5) Phone native mobile present and topic row found -> does not touch desktop-client at all
    const mobSent = [];
    const mobFake = makeMobileDomFake(() => {}, mobSent);
    const mobRes = await openChatCard(cli, 4970, { room: "r2", seq: 55, display: "phone", env, wsImpl: makeFakeWsClass(mobFake.onFrame, mobSent) });
    assert.equal(mobRes.ok, true);
    assert.ok(mobSent.every((s) => s.frame.shell === "mobile" && !("target" in s.frame)), "原生手机在线时不应打开桌面或 Web 壳窗口");
    assert.ok(mobSent.every((s) => s.frame.args.action !== "ui"));

    // 6) Phone all shells offline -> clear Chinese error, no native desktop jump, no chat.open on mobile
    const offSent = [];
    const offFake = makeMobileDomFake(() => {}, offSent, { mobileOffline: true, desktopOffline: true });
    const offRes = await openChatCard(cli, 4970, { room: "r3", seq: 12, display: "phone", env, wsImpl: makeFakeWsClass(offFake.onFrame, offSent) });
    assert.equal(offRes.ok, false);
    assert.equal(offRes.code, "open_chat_failed");
    assert.match(offRes.message, /手机端/);
    assert.doesNotMatch(offRes.message, /shell attached|unknown ui command/);
    assert.ok(offSent.every((s) => !s.frame.target), "手机错误路径绝不驱动电脑桌面主窗口");
    assert.ok(offSent.filter((s) => s.frame.shell === "mobile").every((s) => s.frame.args.action !== "ui"));

    const invalid = await openChatCard(cli, 4970, { room: "", seq: 0, env, wsImpl: deskWs });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, "invalid");
  } finally {
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
}

async function testOpenBotChat() {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "mira-open-bot-test-"));
  await fs.mkdir(path.join(tmpHome, "run"), { recursive: true });
  await fs.writeFile(path.join(tmpHome, "run", "local-4970.token"), "bot-token\n", "utf8");
  const env = { MIRASIM_HOME: tmpHome };
  const makeWs = (placesFail = []) => {
    const wsSent = [];
    const wsImpl = makeFakeWsClass(
      (frame) => placesFail.includes(frame.args.value)
        ? { ok: true, result: { ok: false, error: "not found" } }
        : { ok: true, result: { ok: true, text: frame.args.value } },
      wsSent,
    );
    return { wsImpl, wsSent };
  };
  try {
    const calls = [];
    const { wsImpl, wsSent } = makeWs();
    const cli = {
      env,
      async runJson(args) {
        calls.push(args);
        if (args.includes("chatAssistants")) {
          return {
            ok: true,
            frames: [{
              type: "chatAssistantList",
              ok: true,
              assistants: [makeAssistant()],
            }],
          };
        }
        if (args.includes("dm")) {
          return { room: { id: "dm-ai-matrix+usr_test", kind: "dm" } };
        }
        throw new Error(`Unexpected fake CLI call: ${args.join(" ")}`);
      },
    };
    const result = await openBotChat(cli, 4970, { id: "matrix", wsImpl });
    assert.equal(result.ok, true);
    assert.deepEqual(calls[1], [
      "--port",
      "4970",
      "chat",
      "dm",
      "ai-matrix",
    ]);
    assert.equal(wsSent.at(-1).frame.args.value, "dm-ai-matrix+usr_test");
    assert.equal(wsSent.at(-1).frame.args.command, "chat.open");
    assert.equal(wsSent.at(-1).frame.target, "main");

    const stringResultCalls = [];
    const ws2 = makeWs();
    const stringCli = {
      env,
      async runJson(args) {
        stringResultCalls.push(args);
        if (args.includes("chatAssistants")) {
          return {
            ok: true,
            frames: [{
              type: "chatAssistantList",
              ok: true,
              assistants: [makeAssistant()],
            }],
          };
        }
        if (args.includes("dm")) return { room: "dm-ai-matrix+usr_test" };
        throw new Error(`Unexpected fake CLI call: ${args.join(" ")}`);
      },
    };
    const stringResult = await openBotChat(stringCli, 4970, { id: "matrix", wsImpl: ws2.wsImpl });
    assert.equal(stringResult.ok, true);
    assert.equal(ws2.wsSent.at(-1).frame.args.value, "dm-ai-matrix+usr_test");
    const beforeUnknown = calls.length;
    const unknown = await openBotChat(cli, 4970, { id: "missing", wsImpl });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, "not-found");
    assert.equal(calls.length, beforeUnknown + 1);
    const invalid = await openBotChat(cli, 4970, { id: "", wsImpl });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, "invalid");

    const fastCliCalls = [];
    const fastCli = {
      env,
      async runJson(args) {
        fastCliCalls.push(args);
        throw new Error(`Unexpected fast CLI call: ${args.join(" ")}`);
      },
    };
    const fastWs = makeWs();
    const fast = await openBotChat(fastCli, 4970, {
      id: "matrix",
      uid: "ai-matrix",
      userId: "usr_test",
      roomExists: async (room) => room === "dm-ai-matrix+usr_test",
      wsImpl: fastWs.wsImpl,
    });
    assert.equal(fast.ok, true);
    assert.equal(fastCliCalls.length, 0);
    assert.equal(fastWs.wsSent.length, 1);
    assert.equal(fastWs.wsSent[0].frame.args.value, "dm-ai-matrix+usr_test");

    const fastWsCached = makeWs();
    const cachedFast = await openBotChat(fastCli, 4970, {
      id: "matrix",
      uid: "ai-matrix",
      userId: "usr_test",
      roomExists: async () => false,
      wsImpl: fastWsCached.wsImpl,
    });
    assert.equal(cachedFast.ok, true);
    assert.equal(fastWsCached.wsSent.length, 1);
    assert.equal(fastWsCached.wsSent[0].frame.args.value, "dm-ai-matrix+usr_test");

    const fallbackCalls = [];
    const wsFb = makeWs(["dm-ai-other+usr_member"]);
    const fallbackCli = {
      env,
      async runJson(args) {
        fallbackCalls.push(args);
        if (args.includes("dm")) return { room: "dm-ai-other+usr_other" };
        throw new Error(`Unexpected fallback CLI call: ${args.join(" ")}`);
      },
    };
    const fallback = await openBotChat(fallbackCli, 4970, {
      id: "other",
      uid: "ai-other",
      userId: "usr_member",
      roomExists: async () => true,
      wsImpl: wsFb.wsImpl,
    });
    assert.equal(fallback.ok, true);
    assert.equal(fallbackCalls.length, 1);
    assert.ok(fallbackCalls[0].includes("dm"));
    assert.deepEqual(wsFb.wsSent.map((s) => s.frame.args.value), [
      "dm-ai-other+usr_member",
      "dm-ai-other+usr_other",
    ]);
  } finally {
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
}

async function testChatTargetsForRunningSessions() {
  assert.deepEqual(
    chatTargetOfSession(makeSession()),
    { room: "dm-ai-matrix+usr_test", seq: 1 },
  );
  assert.equal(chatTargetOfSession({ sessionKey: "codex:plain-chat" }), null);
  assert.equal(
    chatTargetOfSession({
      sessionKey: "codex:task-without-location",
      task: { dispatcher: "ai-matrix", record: 5 },
    }),
    null,
  );
  assert.deepEqual(
    chatTargetOfSession({
      sessionKey: "codex:task-with-record",
      task: {
        origin: { room: "dm-ai-matrix+usr_test", seq: 4 },
        record: 9,
      },
    }),
    { room: "dm-ai-matrix+usr_test", seq: 9 },
  );
  assert.deepEqual(
    chatTargetOfSession({
      sessionKey: "codex:task-with-doer-dm",
      task: { doerDm: { room: "dm-ai-developer+usr_test", seq: 3 } },
    }),
    { room: "dm-ai-developer+usr_test", seq: 3 },
  );

  const rawSessions = [
    {
      sessionKey: "codex:task",
      task: {
        origin: { room: "dm-ai-matrix+usr_test", seq: 1 },
        record: 7,
      },
    },
    { sessionKey: "codex:plain-chat" },
  ];
  assert.deepEqual(
    chatTargetsForSessionKeys(rawSessions, [
      "codex:task",
      "codex:plain-chat",
      "codex:missing",
      "codex:task",
    ]),
    {
      "codex:task": { room: "dm-ai-matrix+usr_test", seq: 7 },
      "codex:plain-chat": null,
      "codex:missing": null,
    },
  );

  const calls = [];
  const cli = {
    async runJson(args) {
      calls.push(args);
      return rawSessions;
    },
  };
  assert.deepEqual(
    await readChatTargets(cli, 4970, ["codex:task", "codex:plain-chat"]),
    {
      "codex:task": { room: "dm-ai-matrix+usr_test", seq: 7 },
      "codex:plain-chat": null,
    },
  );
  assert.deepEqual(calls[0], [
    "--port",
    "4970",
    "sessions",
    "--limit",
    "300",
    "--full",
  ]);
  assert.deepEqual(await readChatTargets(cli, 4970, []), {});
  assert.equal(calls.length, 1);
}

async function testSessionPreflightPerBotModels() {
  const cli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer" }),
    ],
    [
      makeSession({ sessionKey: "codex:matrix-task" }),
      makeSession({
        sessionKey: "codex:developer-task",
        task: { dispatcher: "ai-matrix", assistant: "ai-developer" },
      }),
      makeSession({
        sessionKey: "codex:already-there",
        model: "shared/model",
        task: { dispatcher: "ai-matrix", assistant: "ai-developer" },
      }),
    ],
  );
  const snapshot = await snapshotFrom(cli);
  const current = await cli.runJson([
    "--port",
    "4970",
    "call",
    "chatAssistants",
    "--args",
    "{}",
  ]);
  const plan = preflightSessionUpdates(
    snapshot,
    current.frames[0].assistants,
    [
      { id: "matrix", model: "gpt-6.2-sol" },
      { id: "developer", model: "shared/model" },
    ],
    [
      { sessionKey: "codex:matrix-task" },
      { sessionKey: "codex:developer-task" },
      { sessionKey: "codex:already-there" },
    ],
    { rangeMs: 60 * 60 * 1000, now: Date.now() },
  );
  assert.equal(plan.problems.length, 0);
  assert.deepEqual(
    plan.plans.map((item) => [item.sessionKey, item.botId, item.model]),
    [
      ["codex:matrix-task", "matrix", "gpt-6.2-sol"],
      ["codex:developer-task", "developer", "shared/model"],
    ],
  );
  assert.deepEqual(plan.unchanged.map((item) => item.sessionKey), [
    "codex:already-there",
  ]);
}

async function testApplySyncsSessionsPerExecutingBot() {
  const cli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer" }),
    ],
    [
      makeSession({ sessionKey: "codex:matrix-task" }),
      makeSession({
        sessionKey: "codex:developer-task",
        task: { dispatcher: "ai-matrix", assistant: "ai-developer" },
      }),
      makeSession({
        sessionKey: "codex:developer-same",
        model: "shared/model",
        task: { dispatcher: "ai-matrix", assistant: "ai-developer" },
      }),
      makeSession({
        sessionKey: "codex:developer-untouched",
        model: "old/model",
        task: { dispatcher: "ai-matrix", assistant: "ai-developer" },
      }),
    ],
  );
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [
      { id: "matrix", model: "gpt-6.2-sol" },
      { id: "developer", model: "shared/model" },
    ],
    sessionUpdates: [
      { sessionKey: "codex:matrix-task" },
      { sessionKey: "codex:developer-task" },
      { sessionKey: "codex:developer-same" },
    ],
    sessionRange: "1h",
  });
  assert.equal(result.ok, true);
  assert.equal(result.applied, 2);
  assert.equal(result.sessionApplied, 2);
  assert.equal(result.sessionSkipped, 1);
  assert.equal(result.sessionResults[0].model, "gpt-6.2-sol");
  assert.equal(result.sessionResults[1].model, "shared/model");
  assert.equal(result.sessionResults[0].effortCleared, true);
  assert.equal(result.notes.length, 1);
  assert.equal(cli.sessions[0].model, "gpt-6.2-sol");
  assert.equal(cli.sessions[1].model, "shared/model");
  assert.equal(cli.sessions[0].effortOverride, null);
  assert.equal(cli.sessions[1].effortOverride, null);
  assert.equal(cli.sessions[3].model, "old/model");
  const writes = cli.calls.filter((args) => args.includes("setSessionModel"));
  assert.equal(writes.length, 2);
}

async function testSessionOnlySyncUsesCurrentBotModel() {
  const cli = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:old-model", model: "old/model" })],
  );
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [],
    sessionUpdates: [{ sessionKey: "codex:old-model" }],
    sessionRange: "1h",
  });
  assert.equal(result.ok, true);
  assert.equal(result.applied, 0);
  assert.equal(result.sessionApplied, 1);
  assert.equal(cli.sessions[0].model, "group/mg-dgz");
  assert.equal(cli.assistants[0].model, "group/mg-dgz");
}

async function testUnknownSessionRejectsBeforeWrites() {
  const cli = makeFakeCli([makeAssistant()]);
  const snapshot = await snapshotFrom(cli);
  const before = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [{ id: "matrix", model: "gpt-6.2-sol" }],
    sessionUpdates: [{ sessionKey: "codex:missing" }],
    sessionRange: "1h",
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "invalid");
  assert.equal(result.problems[0].code, "session-not-found");
  const writes = cli.calls.slice(before).filter(
    (args) => args.includes("chatAssistantsSave") || args.includes("setSessionModel"),
  );
  assert.equal(writes.length, 0);
}

async function testSessionRefusalIsReportedAsPartial() {
  const cli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer" }),
    ],
    [
      makeSession({ sessionKey: "codex:matrix-task" }),
      makeSession({
        sessionKey: "codex:developer-task",
        task: { dispatcher: "ai-matrix", assistant: "ai-developer" },
      }),
    ],
  );
  const originalRun = cli.runJson;
  cli.runJson = async (args) => {
    if (args.includes("setSessionModel")) {
      const parsed = JSON.parse(args[args.indexOf("--args") + 1]);
      if (parsed.sessionKey === "codex:developer-task") {
        cli.calls.push(args);
        return {
          ok: true,
          frames: [{
            type: "sessionModelSet",
            ok: false,
            reason: "unauthorized",
          }],
        };
      }
    }
    return originalRun(args);
  };
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [
      { id: "matrix", model: "gpt-6.2-sol" },
      { id: "developer", model: "shared/model" },
    ],
    sessionUpdates: [
      { sessionKey: "codex:matrix-task" },
      { sessionKey: "codex:developer-task" },
    ],
    sessionRange: "1h",
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "session_apply_failed");
  assert.equal(result.partial, true);
  assert.equal(result.sessionApplied, 1);
  assert.equal(result.sessionFailures.length, 1);
  assert.equal(result.sessionFailures[0].sessionKey, "codex:developer-task");
  assert.equal(result.sessionFailures[0].code, "unauthorized");
  assert.equal(cli.sessions[0].model, "gpt-6.2-sol");
  assert.equal(cli.sessions[1].model, "group/mg-dgz");
}

async function testChangedSessionIsSkippedNotOverwritten() {
  const cli = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:changed", model: "old/model" })],
  );
  const snapshot = await snapshotFrom(cli);
  cli.sessions[0].model = "manual/model";
  const before = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [],
    sessionUpdates: [{ sessionKey: "codex:changed" }],
    sessionRange: "1h",
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "session_apply_failed");
  assert.equal(result.sessionFailures[0].code, "session-changed");
  assert.equal(cli.sessions[0].model, "manual/model");
  const writes = cli.calls.slice(before).filter((args) => args.includes("setSessionModel"));
  assert.equal(writes.length, 0);
}

async function testSessionRangeBoundariesAndUnknownTime() {
  const now = Date.now();
  const cli = makeFakeCli(
    [makeAssistant()],
    [
      makeSession({
        sessionKey: "codex:ten-minutes",
        updatedAt: now - 10 * 60 * 1000,
      }),
      makeSession({
        sessionKey: "codex:ten-minutes-plus-one",
        updatedAt: now - 10 * 60 * 1000 - 1,
      }),
      makeSession({
        sessionKey: "codex:twenty-minutes",
        updatedAt: now - 20 * 60 * 1000,
      }),
      makeSession({
        sessionKey: "codex:one-hour",
        updatedAt: now - 60 * 60 * 1000,
      }),
      makeSession({
        sessionKey: "codex:one-hour-plus-one",
        updatedAt: now - 60 * 60 * 1000 - 1,
      }),
      makeSession({
        sessionKey: "codex:no-time",
        updatedAt: 0,
      }),
      makeSession({
        sessionKey: "codex:future",
        updatedAt: now + 6 * 60 * 1000,
      }),
    ],
  );
  const snapshot = await snapshotFrom(cli);
  assert.equal(snapshot.sessionsWithoutTime, 1);
  assert.equal(
    snapshot.sessions.some((session) => session.sessionKey === "codex:no-time"),
    false,
  );
  const current = await cli.runJson([
    "--port",
    "4970",
    "call",
    "chatAssistants",
    "--args",
    "{}",
  ]);
  const keys = snapshot.sessions.map((session) => ({ sessionKey: session.sessionKey }));
  const tenMinutes = preflightSessionUpdates(
    snapshot,
    current.frames[0].assistants,
    [{ id: "matrix", model: "gpt-6.2-sol" }],
    keys,
    { rangeMs: 10 * 60 * 1000, now },
  );
  assert.deepEqual(
    tenMinutes.plans.map((item) => item.sessionKey),
    ["codex:ten-minutes"],
  );
  assert.ok(
    tenMinutes.skipped.some(
      (item) => item.sessionKey === "codex:ten-minutes-plus-one"
        && item.code === "session-out-of-range",
    ),
  );
  assert.equal(sessionRangeMs("30m"), 30 * 60 * 1000);
  const thirtyMinutes = preflightSessionUpdates(
    snapshot,
    current.frames[0].assistants,
    [{ id: "matrix", model: "gpt-6.2-sol" }],
    keys,
    { rangeMs: sessionRangeMs("30m"), now },
  );
  assert.deepEqual(
    thirtyMinutes.plans.map((item) => item.sessionKey),
    [
      "codex:ten-minutes",
      "codex:ten-minutes-plus-one",
      "codex:twenty-minutes",
    ],
  );
  assert.ok(
    tenMinutes.skipped.some(
      (item) => item.sessionKey === "codex:future"
        && item.code === "session-time-invalid",
    ),
  );

  const oneHour = preflightSessionUpdates(
    snapshot,
    current.frames[0].assistants,
    [{ id: "matrix", model: "gpt-6.2-sol" }],
    keys,
    { rangeMs: 60 * 60 * 1000, now },
  );
  assert.deepEqual(
    oneHour.plans.map((item) => item.sessionKey),
    [
      "codex:ten-minutes",
      "codex:ten-minutes-plus-one",
      "codex:twenty-minutes",
      "codex:one-hour",
    ],
  );
  assert.ok(
    oneHour.skipped.some(
      (item) => item.sessionKey === "codex:one-hour-plus-one"
        && item.code === "session-out-of-range",
    ),
  );
}

async function testApplyRechecksSessionRange() {
  const cli = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:stale-time", model: "old/model" })],
  );
  const snapshot = await snapshotFrom(cli);
  cli.sessions[0].updatedAt = Date.now() - 2 * 60 * 60 * 1000;
  const before = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [],
    sessionUpdates: [{ sessionKey: "codex:stale-time" }],
    sessionRange: "10m",
  });
  assert.equal(result.ok, true);
  assert.equal(result.sessionApplied, 0);
  assert.equal(result.sessionSkipped, 1);
  assert.equal(result.sessionSkips[0].code, "session-out-of-range");
  assert.equal(cli.sessions[0].model, "old/model");
  const writes = cli.calls.slice(before).filter((args) => args.includes("setSessionModel"));
  assert.equal(writes.length, 0);
}

async function testSessionRangeIsRequired() {
  const cli = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:range-required" })],
  );
  const snapshot = await snapshotFrom(cli);
  const before = cli.calls.length;
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [],
    sessionUpdates: [{ sessionKey: "codex:range-required" }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "invalid");
  assert.equal(result.problems[0].code, "session-range-required");
  const writes = cli.calls.slice(before).filter((args) => args.includes("setSessionModel"));
  assert.equal(writes.length, 0);
}

async function testSessionRangeHoursSlider() {
  assert.equal(sessionRangeHoursMs(0.1), 6 * 60 * 1000);
  assert.equal(sessionRangeHoursMs(0.3), 18 * 60 * 1000);
  assert.equal(sessionRangeHoursMs(0.5), 30 * 60 * 1000);
  assert.equal(sessionRangeHoursMs(1), 60 * 60 * 1000);
  assert.equal(sessionRangeHoursMs(24), 24 * 60 * 60 * 1000);
  for (const bad of [0, -1, 0.09, 24.01, 25, NaN, Infinity, "abc", "", null, undefined, false]) {
    assert.equal(sessionRangeHoursMs(bad), 0, `invalid hours ${String(bad)} must be rejected`);
  }
  assert.equal(sessionRangeMs(0.5), 30 * 60 * 1000);
  assert.equal(sessionRangeMs("30m"), 30 * 60 * 1000);
  assert.equal(sessionRangeMs("10m"), 10 * 60 * 1000);

  const now = Date.now();
  const edgeCli = makeFakeCli(
    [makeAssistant()],
    [
      makeSession({ sessionKey: "s-min-exact", model: "old/model", updatedAt: now - 6 * 60 * 1000 }),
      makeSession({ sessionKey: "s-min-out", model: "old/model", updatedAt: now - 6 * 60 * 1000 - 10000 }),
      makeSession({ sessionKey: "s-max-exact", model: "old/model", updatedAt: now - 24 * 60 * 60 * 1000 }),
      makeSession({ sessionKey: "s-max-out", model: "old/model", updatedAt: now - 24 * 60 * 60 * 1000 - 10000 }),
    ],
  );
  const edgeSnapshot = await snapshotFrom(edgeCli);
  const edgeCurrent = await edgeCli.runJson(["--port", "4970", "call", "chatAssistants", "--args", "{}"]);
  const edgeAssistants = edgeCurrent.frames[0].assistants;
  const exact = preflightSessionUpdates(
    edgeSnapshot,
    edgeAssistants,
    [{ id: "matrix", model: "gpt-6.2-sol" }],
    [
      { sessionKey: "s-min-exact" },
      { sessionKey: "s-min-out" },
      { sessionKey: "s-max-exact" },
      { sessionKey: "s-max-out" },
    ],
    { rangeMs: sessionRangeHoursMs(0.1), now },
  );
  assert.deepEqual(exact.plans.map((p) => p.sessionKey), ["s-min-exact"]);
  assert.deepEqual(
    exact.skipped.filter((s) => s.code === "session-out-of-range").map((s) => s.sessionKey),
    ["s-min-out", "s-max-exact", "s-max-out"],
  );
  const exact24 = preflightSessionUpdates(
    edgeSnapshot,
    edgeAssistants,
    [{ id: "matrix", model: "gpt-6.2-sol" }],
    [{ sessionKey: "s-max-exact" }, { sessionKey: "s-max-out" }],
    { rangeMs: sessionRangeHoursMs(24), now },
  );
  assert.deepEqual(exact24.plans.map((p) => p.sessionKey), ["s-max-exact"]);
  assert.deepEqual(exact24.skipped.map((s) => s.sessionKey), ["s-max-out"]);

  for (const [hours, withinMin, outsideMin] of [
    [0.1, 5, 8],
    [0.5, 25, 35],
    [2, 110, 130],
    [24, 23.5 * 60, 24.5 * 60],
  ]) {
    const cli = makeFakeCli(
      [makeAssistant()],
      [
        makeSession({ sessionKey: `codex:in-${hours}`, model: "old/model", updatedAt: Date.now() - withinMin * 60 * 1000 }),
        makeSession({ sessionKey: `codex:out-${hours}`, model: "old/model", updatedAt: Date.now() - outsideMin * 60 * 1000 }),
      ],
    );
    const snapshot = await snapshotFrom(cli);
    const result = await applyUpdates(cli, {
      port: 4970,
      snapshot,
      updates: [],
      sessionUpdates: [{ sessionKey: `codex:in-${hours}` }, { sessionKey: `codex:out-${hours}` }],
      sessionRangeHours: hours,
    });
    assert.equal(result.ok, true, `apply with hours=${hours} ok`);
    assert.equal(result.sessionApplied, 1, `hours=${hours} applies within-window session`);
    assert.equal(result.sessionSkipped, 1, `hours=${hours} skips outside-window session`);
    assert.equal(cli.sessions.find((s) => s.sessionKey === `codex:in-${hours}`).model, "group/mg-dgz");
    assert.equal(cli.sessions.find((s) => s.sessionKey === `codex:out-${hours}`).model, "old/model");
  }

  for (const badHours of [0, -0.5, 0.05, 24.5, 30, NaN, Infinity]) {
    const cli = makeFakeCli(
      [makeAssistant()],
      [makeSession({ sessionKey: "codex:guard", model: "old/model" })],
    );
    const snapshot = await snapshotFrom(cli);
    const result = await applyUpdates(cli, {
      port: 4970,
      snapshot,
      updates: [],
      sessionUpdates: [{ sessionKey: "codex:guard" }],
      sessionRangeHours: badHours,
      sessionRange: "1h",
    });
    assert.equal(result.ok, false, `out-of-range hours ${String(badHours)} must fail`);
    assert.equal(result.problems[0].code, "session-range-required");
    assert.equal(cli.sessions[0].model, "old/model");
    assert.equal(cli.calls.some((args) => args.includes("setSessionModel")), false);
  }
}

async function testSetAssistantEnabled() {
  const cli = makeFakeCli([
    makeAssistant(),
    makeAssistant({
      id: "reviewer",
      name: "Reviewer",
      agent: "claude",
      model: "claude-a",
      effort: "medium",
      uid: "ai-reviewer",
      agentLabel: "Claude",
    }),
  ]);

  const disabled = await setAssistantEnabled(cli, 4970, {
    id: "reviewer",
    enabled: false,
  });
  assert.equal(disabled.ok, true);
  assert.equal(disabled.assistant.disabled, true);
  assert.equal(cli.assistants[1].disabled, true);
  assert.equal(cli.assistants[1].model, "claude-a");
  assert.equal(cli.assistants[1].effort, "medium");
  assert.equal(cli.assistants[1].job, "Keep the job");

  const disableCall = cli.calls
    .filter((args) => args.includes("chatAssistantsSave"))
    .at(-1);
  const disableArgs = JSON.parse(disableCall[disableCall.indexOf("--args") + 1]);
  assert.equal(disableArgs.upsert.disabled, true);
  assert.ok(disableArgs.ifMatch);

  const enabled = await setAssistantEnabled(cli, 4970, {
    id: "reviewer",
    enabled: true,
  });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.assistant.disabled, false);
  assert.equal(Object.prototype.hasOwnProperty.call(cli.assistants[1], "disabled"), false);
  assert.equal(cli.assistants[1].skills[0], "one");

  const beforePreset = cli.calls.length;
  const preset = await setAssistantEnabled(cli, 4970, {
    id: "matrix",
    enabled: false,
  });
  assert.equal(preset.ok, false);
  assert.equal(preset.code, "preset");
  assert.equal(cli.calls.length, beforePreset);
}

await testSnapshotAndSanitize();
await testPreflightRejectsIncompatibleAndUnchanged();
await testSnapshotIncludesAvailableAgents();
await testCreditSourceIsRespected();
await testApplyPreservesConfigAndUsesIfMatch();
await testRejectsStaleSnapshotWithoutWrites();
await testHostRefusalIsReported();
await testLargeObjectOmitsIfMatchButKeepsUpsert();
await testLargeAgentSwitchFallbackUsesTargetAgent();
await testSaveResultIsVerified();
await testModelSwitchRejectsKeptEffortNotOnMenu();
await testKeptEffortAllowedOnNewModelWrites();
await testAgentSwitchKeepsConfig();
await testAgentSwitchToSigmaAgentsDropsStaleFallback();
await testSessionMappingUsesExecutorOrDispatcher();

async function testPruneSnapshotMapCapAndTtl() {
  const now = 1_000_000;
  const map = new Map();
  // 12 entries: entry 0/1 expired (>10min), remaining 10 within TTL; cap 8 keeps newest 8
  for (let i = 0; i < 12; i += 1) {
    map.set(`s${i}`, { createdAt: i < 2 ? now - 11 * 60 * 1000 : now - (12 - i) * 1000 });
  }
  const size = pruneSnapshotMap(map, { now, ttlMs: 10 * 60 * 1000, maxEntries: 8 });
  assert.equal(size, 8);
  assert.deepEqual([...map.keys()], ["s4", "s5", "s6", "s7", "s8", "s9", "s10", "s11"]);
  assert.equal(map.has("s0") || map.has("s2"), false);
}

await testPruneSnapshotMapCapAndTtl();
function makeWsFrameDecoder(onText, socket) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const finOpcode = buf[0];
      const opcode = finOpcode & 0x0f;
      let len = buf[1] & 0x7f;
      let offset = 2;
      const masked = (buf[1] & 0x80) !== 0;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;
      let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buf = buf.subarray(offset + maskLen + len);
      if (opcode === 8) { socket.write(Buffer.from([0x88, 0x00])); socket.end(); return; }
      if (opcode === 9) {
        // ping -> pong
        const pong = Buffer.from([0x8a, 0x00]);
        socket?.write?.(pong);
      }
      if (opcode === 1) onText(payload.toString("utf8"));
    }
  };
}

function encodeServerTextFrame(text) {
  const payload = Buffer.from(text, "utf8");
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, payload]);
}

async function startLocalWsServer(onRequest) {
  const http = await import("node:http");
  const cryptoMod = await import("node:crypto");
  const requests = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => { res.statusCode = 404; res.end(); });
  server.on("upgrade", (req, socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    const key = String(req.headers["sec-websocket-key"] || "");
    const accept = cryptoMod.createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const decoder = makeWsFrameDecoder((text) => {
      const frame = JSON.parse(text);
      requests.push({ url: req.url, frame });
      const reply = onRequest(frame, req.url);
      if (reply) socket.write(encodeServerTextFrame(JSON.stringify(reply)));
    }, socket);
    socket.on("data", (chunk) => decoder(chunk));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    port,
    requests,
    close: () => { for (const so of sockets) so.destroy(); sockets.clear(); return new Promise((resolve) => server.close(resolve)); },
  };
}

async function testOpenItemPage() {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "mira-open-item-test-"));
  await fs.mkdir(path.join(tmpHome, "run"), { recursive: true });
  await fs.writeFile(path.join(tmpHome, "run", "local-4970.token"), "item-ws-token\n", "utf8");
  const env = { MIRASIM_HOME: tmpHome };

  const makeCliForLookup = (refsOrThrow, calls) => ({
    env,
    async runJson(args) {
      calls.push(args);
      if (refsOrThrow instanceof Error) throw refsOrThrow;
      return {
        ok: true,
        atom: "chatItems",
        frames: [{ type: "chatItemList", ok: true, refs: refsOrThrow }],
      };
    },
  });

  const okResponder = (frame, expectedSeq, expectedRoom) => {
    const cmd = frame.args.command;
    if (cmd === "place.open") return { ok: true, result: { ok: true, text: "items" } };
    if (cmd === "chat.open") return { ok: true, result: { ok: true, text: frame.args.value } };
    if (cmd === "chat.state") return { ok: true, result: { ok: true, data: { thread: expectedSeq, room: expectedRoom, threadRoom: null } } };
    if (cmd === "place.state") return { ok: true, result: { ok: true, data: { place: "items" } } };
    return { ok: true, result: { ok: true } };
  };

  try {
    // 1) Desktop item page: authoritative lookup overrides stale room/seq hints, routes via items place + item root
    const cliCalls = [];
    const cli = makeCliForLookup(
      [{ no: 61, room: "room-real-item-61", seq: 2349 }],
      cliCalls,
    );
    const sent = [];
    const deskWs = makeFakeWsClass((frame) => okResponder(frame, 2349, "room-real-item-61"), sent);
    const desk = await openItemPage(cli, 4970, {
      itemId: "T-61",
      room: "stale-room",
      seq: 999,
      display: "panel",
      env,
      wsImpl: deskWs,
    });
    assert.equal(desk.ok, true);
    assert.equal(desk.itemNo, 61);
    assert.equal(desk.room, "room-real-item-61");
    assert.equal(desk.seq, 2349);
    assert.equal(desk.route, "item-page");
    assert.ok(cliCalls[0].some((x) => String(x).includes("chatItems")));
    assert.deepEqual(JSON.parse(cliCalls[0][cliCalls[0].indexOf("--args") + 1]).lookupNos, [61]);
    const cmds = sent.map((s) => [s.frame.args.command, s.frame.args.value]);
    assert.deepEqual(cmds.slice(0, 2), [
      ["place.open", "items"],
      ["chat.open", "room-real-item-61#2349/beside"],
    ]);
    assert.deepEqual(cmds.slice(2, 4).map(([c]) => c).sort(), ["chat.state", "place.state"]);
    assert.ok(sent.every((s) => s.frame.target === "main" && !("shell" in s.frame)));
    assert.ok(!cmds.some(([, v]) => String(v).startsWith("stale-room")));

    // 2) /beside fails -> fallback /thread on same item root, never a plain topic message seq
    const fbSent = [];
    const fbWs = makeFakeWsClass((frame) => {
      if (frame.args.command === "chat.open" && frame.args.value.endsWith("/beside")) {
        return { ok: true, result: { ok: false, error: "beside unsupported" } };
      }
      return okResponder(frame, 2349, "room-real-item-61");
    }, fbSent);
    const fb = await openItemPage(cli, 4970, { itemNo: 61, env, wsImpl: fbWs });
    assert.equal(fb.ok, true);
    assert.deepEqual(fbSent.filter((s) => s.frame.args.command === "chat.open").map((s) => s.frame.args.value), [
      "room-real-item-61#2349/beside",
      "room-real-item-61#2349/thread",
    ]);

    // 3) Read-back mismatch retries once and recovers to items item page
    let chatStateReads = 0;
    const retrySent = [];
    const retryWs = makeFakeWsClass((frame) => {
      if (frame.args.command === "chat.state") {
        chatStateReads += 1;
        const thread = chatStateReads === 1 ? 777 : 2349;
        return { ok: true, result: { ok: true, data: { thread, room: "room-real-item-61", threadRoom: null } } };
      }
      return okResponder(frame, 2349, "room-real-item-61");
    }, retrySent);
    const retry = await openItemPage(cli, 4970, { itemNo: 61, env, wsImpl: retryWs });
    assert.equal(retry.ok, true);
    assert.equal(retrySent.filter((s) => s.frame.args.value === "room-real-item-61#2349/beside").length, 2);

    // 4) Item number not found: refuses and never falls back to session or topic
    const missSent = [];
    const missCli = makeCliForLookup([], cliCalls);
    const miss = await openItemPage(missCli, 4970, {
      itemNo: 404,
      room: "room-real-item-61",
      seq: 2349,
      env,
      wsImpl: makeFakeWsClass(okResponder, missSent),
    });
    assert.equal(miss.ok, false);
    assert.equal(miss.code, "item_not_found");
    assert.equal(missSent.length, 0);

    // 5) Phone display: native mobile interact route used, never chat.open on mobile, no native main target
    const phSent = [];
    const phFake = makeMobileDomFake(() => {}, phSent);
    const ph = await openItemPage(cli, 4970, {
      itemNo: 61, display: "phone", env,
      wsImpl: makeFakeWsClass(phFake.onFrame, phSent),
    });
    assert.equal(ph.ok, true);
    assert.equal(ph.route, "item-page-mobile");
    assert.ok(phSent.every((s) => s.frame.shell === "mobile" && !("target" in s.frame)));
    assert.ok(phSent.every((s) => s.frame.args.action !== "ui"));
    const mobileClicked = phSent.filter((s) => s.frame.args.action === "click").map((s) => s.frame.args.selector);
    assert.ok(mobileClicked.includes('[data-chat-thread-item="room-real-item-61#2349"]'));

    const invalid = await openItemPage(cli, 4970, { itemNo: 0, itemId: "", env, wsImpl: deskWs });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, "invalid");

    // 6) REAL WebSocket transport: default global WebSocket against real local RFC6455 server (no wsImpl stub)
    const realHome = await fs.mkdtemp(path.join(os.tmpdir(), "mira-open-item-real-ws-"));
    await fs.mkdir(path.join(realHome, "run"), { recursive: true });
    const srv = await startLocalWsServer((frame) => {
      assert.equal(frame.type, "shellOp");
      assert.equal(frame.op, "interact");
      const cmd = frame.args.command;
      if (cmd === "place.open") return { type: "shellOp", op: "interact", ok: true, result: { ok: true, text: "items" } };
      if (cmd === "chat.open") return { type: "shellOp", op: "interact", ok: true, result: { ok: true, text: frame.args.value } };
      if (cmd === "chat.state") return { type: "shellOp", op: "interact", ok: true, result: { ok: true, data: { thread: 61, room: "room-live-ws", threadRoom: null } } };
      if (cmd === "place.state") return { type: "shellOp", op: "interact", ok: true, result: { ok: true, data: { place: "items" } } };
      return { type: "shellOp", op: "interact", ok: false, error: "unexpected command" };
    });
    try {
      await fs.writeFile(path.join(realHome, "run", `local-${srv.port}.token`), "real-socket-token\n", "utf8");
      const realCli = makeCliForLookup([{ no: 61, room: "room-live-ws", seq: 61 }], []);
      const realRes = await openItemPage(realCli, srv.port, {
        itemId: "T-61",
        env: { MIRASIM_HOME: realHome },
      });
      assert.equal(realRes.ok, true);
      assert.equal(realRes.room, "room-live-ws");
      assert.ok(srv.requests.length >= 4, `real WS server received ${srv.requests.length} frames`);
      assert.ok(srv.requests.every((r) => r.url === "/ws?token=real-socket-token"));
      assert.equal(srv.requests[0].frame.args.command, "place.open");
      assert.equal(srv.requests[1].frame.args.value, "room-live-ws#61/beside");
    } finally {
      await srv.close();
      await fs.rm(realHome, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
}


await testOpenMobileNativeViaInteractDirect();
await testOpenChatCard();
await testOpenItemPage();
await testOpenBotChat();
await testChatTargetsForRunningSessions();
await testFlowMappingForSessions();
await testSyncSessionModel();
await testAttentionItems();
{
  const item = itemFromChatEvents([
    { seq: 1346, card: { type: "dispatch", session: "codex:abc" }, cid: "dispatch:codex:abc" },
    {
      seq: 1347,
      text: "将任务流转动画接入插件真实数据\n\n详细说明",
      cid: "task-item:codex:abc",
      card: { type: "item", no: 46 },
    },
  ], "codex:abc", "dm-ai-matrix+usr_test");
  assert.deepEqual(item, {
    no: 46,
    key: "T-46",
    title: "将任务流转动画接入插件真实数据",
    room: "dm-ai-matrix+usr_test",
    seq: 1347,
  });
  assert.equal(itemFromChatEvents([
    { seq: 1348, text: "别的任务", cid: "task-item:codex:other", card: { type: "item", no: 47 } },
  ], "codex:abc", "dm-ai-matrix+usr_test"), null);
}
await testSessionPreflightPerBotModels();
await testApplySyncsSessionsPerExecutingBot();
await testSessionOnlySyncUsesCurrentBotModel();
await testUnknownSessionRejectsBeforeWrites();
await testSessionRefusalIsReportedAsPartial();
await testChangedSessionIsSkippedNotOverwritten();
await testSessionRangeBoundariesAndUnknownTime();
await testApplyRechecksSessionRange();
await testSessionRangeIsRequired();
await testSessionRangeHoursSlider();
await testSetAssistantEnabled();

function makeTriageCli({ pending = [], onAct } = {}) {
  const calls = [];
  return {
    calls,
    async runJson(args) {
      calls.push(args);
      const atomIndex = args.indexOf("call");
      const atom = args[atomIndex + 1];
      const parsed = JSON.parse(args[args.indexOf("--args") + 1] || "{}");
      if (atom === "triageView") {
        return {
          ok: true,
          frames: [{ type: "triageView", reqId: parsed.reqId, view: { pending } }],
        };
      }
      if (atom === "triageAct") {
        if (onAct) return onAct(parsed, calls);
        return {
          ok: true,
          frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已处理" }],
        };
      }
      if (args[2] === "sessions") return [];
      throw new Error(`unexpected call: ${args.join(" ")}`);
    },
  };
}

async function testReplyAttentionItem() {
  const cli = makeTriageCli({
    onAct: (parsed) => ({
      ok: true,
      frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已送达原话题" }],
    }),
  });
  const ok = await replyAttentionItem(cli, 4970, { id: "tr_1", text: "  先保持现状，不要发布  " });
  assert.equal(ok.ok, true);
  assert.equal(ok.message, "已送达原话题");
  const actCalls = cli.calls.filter((args) => args.includes("triageAct"));
  assert.equal(actCalls.length, 1);
  const actPayload = JSON.parse(actCalls[0][actCalls[0].indexOf("--args") + 1]);
  assert.deepEqual(actPayload.act, { kind: "reply", id: "tr_1", text: "先保持现状，不要发布" });
  assert.equal("author" in actPayload, false);
  assert.equal("userToken" in actPayload, false);

  const empty = await replyAttentionItem(cli, 4970, { id: "tr_1", text: "   " });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, "invalid");
  assert.equal(cli.calls.filter((args) => args.includes("triageAct")).length, 1);

  const refusedCli = makeTriageCli({
    onAct: (parsed) => ({
      ok: true,
      frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "forbidden" }],
    }),
  });
  const refused = await replyAttentionItem(refusedCli, 4970, { id: "tr_1", text: "确认" });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, "forbidden");
  assert.ok(refused.message.includes("无权"));

  const brokenCli = {
    async runJson() { throw new Error("network down"); },
  };
  const failed = await replyAttentionItem(brokenCli, 4970, { id: "tr_1", text: "确认" });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, "reply-failed");
  assert.ok(failed.message.includes("network down"));
}

async function testActAttentionItemIsolationAndErrors() {
  const pending = [
    {
      id: "tr_a",
      disposition: "pending",
      title: "事项 A",
      actions: [
        { id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" },
        { id: "act_a", label: "A 专属确认", kind: "choose", risk: "light" },
      ],
    },
    {
      id: "tr_b",
      disposition: "pending",
      title: "事项 B",
      actions: [
        { id: "act_b", label: "B 专属确认", kind: "choose", risk: "light" },
        { id: "danger", label: "高危动作", kind: "choose", risk: "high" },
      ],
    },
    {
      id: "tr_gone",
      disposition: "auto_cleared",
      title: "已处理",
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }],
    },
  ];
  const cli = makeTriageCli({ pending });
  const dismissed = await actAttentionItem(cli, 4970, { id: "tr_a", action: "dismiss" });
  assert.equal(dismissed.ok, true);
  let acts = cli.calls.filter((args) => args.includes("triageAct"));
  assert.equal(acts.length, 1);
  assert.deepEqual(
    JSON.parse(acts[0][acts[0].indexOf("--args") + 1]).act,
    { kind: "dismiss", id: "tr_a" },
  );

  const cross = await actAttentionItem(cli, 4970, { id: "tr_b", action: "choose", actionId: "act_a" });
  assert.equal(cross.ok, false);
  assert.equal(cross.code, "action-not-allowed");
  assert.equal(cli.calls.filter((args) => args.includes("triageAct")).length, 1);

  const highRisk = await actAttentionItem(cli, 4970, { id: "tr_b", action: "choose", actionId: "danger" });
  assert.equal(highRisk.ok, false);
  assert.equal(highRisk.code, "high-risk");
  assert.equal(cli.calls.filter((args) => args.includes("triageAct")).length, 1);

  const ownChoose = await actAttentionItem(cli, 4970, { id: "tr_b", action: "choose", actionId: "act_b" });
  assert.equal(ownChoose.ok, true);
  acts = cli.calls.filter((args) => args.includes("triageAct"));
  assert.deepEqual(
    JSON.parse(acts[1][acts[1].indexOf("--args") + 1]).act,
    { kind: "choose", id: "tr_b", actionId: "act_b" },
  );

  const gone = await actAttentionItem(cli, 4970, { id: "tr_gone", action: "dismiss" });
  assert.equal(gone.ok, false);
  assert.equal(gone.code, "not-found");
  const missing = await actAttentionItem(cli, 4970, { id: "tr_missing", action: "dismiss" });
  assert.equal(missing.code, "not-found");
  const badKind = await actAttentionItem(cli, 4970, { id: "tr_a", action: "purge" });
  assert.equal(badKind.code, "action-not-allowed");
  assert.equal(cli.calls.filter((args) => args.includes("triageAct")).length, 2);

  const refusedCli = makeTriageCli({
    pending: [{ id: "tr_x", disposition: "pending", actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }] }],
    onAct: (parsed) => ({
      ok: true,
      frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "io" }],
    }),
  });
  const ioFail = await actAttentionItem(refusedCli, 4970, { id: "tr_x", action: "dismiss" });
  assert.equal(ioFail.ok, false);
  assert.equal(ioFail.code, "io");
  assert.ok(ioFail.message.length > 0);

  // Pinned item pre-known (pinned: true): bridge unpins first then dismisses once
  const pinnedRow1 = {
    id: "tr_pin1", disposition: "pending", pinned: true,
    actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }],
  };
  const actsPin1 = [];
  const pinCli1 = makeTriageCli({
    pending: [pinnedRow1],
    onAct: (parsed) => {
      actsPin1.push(parsed.act);
      if (parsed.act.kind === "pin") {
        pinnedRow1.pinned = false;
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已取消置顶" }] };
      }
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已知道了" }] };
    },
  });
  const resPin1 = await actAttentionItem(pinCli1, 4970, { id: "tr_pin1", action: "dismiss" });
  assert.equal(resPin1.ok, true);
  assert.equal(resPin1.unpinned, true);
  assert.deepEqual(actsPin1, [
    { kind: "pin", id: "tr_pin1", pinned: false },
    { kind: "dismiss", id: "tr_pin1" },
  ]);

  // pinnedAt-based row pre-known
  const pinnedRow2 = {
    id: "tr_pin2", disposition: "pending", pinnedAt: Date.now(),
    actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }],
  };
  const actsPin2 = [];
  const pinCli2 = makeTriageCli({
    pending: [pinnedRow2],
    onAct: (parsed) => {
      actsPin2.push(parsed.act);
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "ok" }] };
    },
  });
  const resPin2 = await actAttentionItem(pinCli2, 4970, { id: "tr_pin2", action: "dismiss" });
  assert.equal(resPin2.ok, true);
  assert.equal(actsPin2.length, 2);
  assert.equal(actsPin2[0].kind, "pin");
  assert.equal(actsPin2[1].kind, "dismiss");

  // Stale flag (row says unpinned) but host rejects dismiss with pinned -> unpin once and retry dismiss once
  const actsPin3 = [];
  let hostPinned = true;
  const pinCli3 = makeTriageCli({
    pending: [{ id: "tr_pin3", disposition: "pending", actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }] }],
    onAct: (parsed) => {
      actsPin3.push(parsed.act);
      if (parsed.act.kind === "pin") {
        hostPinned = false;
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已取消置顶" }] };
      }
      if (parsed.act.kind === "dismiss" && hostPinned) {
        return {
          ok: true,
          frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "pinned", summary: "请先取消置顶后再归档" }],
        };
      }
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已知道了" }] };
    },
  });
  const resPin3 = await actAttentionItem(pinCli3, 4970, { id: "tr_pin3", action: "dismiss" });
  assert.equal(resPin3.ok, true);
  assert.equal(resPin3.unpinned, true);
  assert.deepEqual(actsPin3.map((a) => a.kind), ["dismiss", "pin", "dismiss"]);

  // Unpin auto-dismisses special pinnedFromActive row -> following dismiss not-found treated as done
  const nfCli = makeTriageCli({
    pending: [{ id: "tr_nf", disposition: "pending", pinned: true, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }] }],
    onAct: (parsed) => {
      if (parsed.act.kind === "pin") {
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "已取消置顶" }] };
      }
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "not-found" }] };
    },
  });
  const nfRes = await actAttentionItem(nfCli, 4970, { id: "tr_nf", action: "dismiss" });
  assert.equal(nfRes.ok, true);

  // Unpin itself fails -> clear Chinese error, no dismiss retry, no raw (pinned) suffix
  const actsPinFail = [];
  const failUnpinCli = makeTriageCli({
    pending: [{ id: "tr_pf", disposition: "pending", pinned: true, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }] }],
    onAct: (parsed) => {
      actsPinFail.push(parsed.act);
      if (parsed.act.kind === "pin") {
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "pinned" }] };
      }
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true }] };
    },
  });
  const resFailUnpin = await actAttentionItem(failUnpinCli, 4970, { id: "tr_pf", action: "dismiss" });
  assert.equal(resFailUnpin.ok, false);
  assert.doesNotMatch(resFailUnpin.message, /（[a-z]/i);
  assert.deepEqual(actsPinFail, [{ kind: "pin", id: "tr_pf", pinned: false }]);

  // Unknown host error code uses host Chinese summary, never appends raw English code
  const unknownCli = makeTriageCli({
    pending: [{ id: "tr_unk", disposition: "pending", actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }] }],
    onAct: (parsed) => ({
      ok: true,
      frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "brand_new_code", summary: "宿主提示：请稍后再试" }],
    }),
  });
  const unkRes = await actAttentionItem(unknownCli, 4970, { id: "tr_unk", action: "dismiss" });
  assert.equal(unkRes.ok, false);
  assert.equal(unkRes.message, "宿主提示：请稍后再试");
  const unknownNoSumCli = makeTriageCli({
    pending: [{ id: "tr_unk2", disposition: "pending", actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }] }],
    onAct: (parsed) => ({
      ok: true,
      frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "brand_new_code" }],
    }),
  });
  const unkRes2 = await actAttentionItem(unknownNoSumCli, 4970, { id: "tr_unk2", action: "dismiss" });
  assert.equal(unkRes2.ok, false);
  assert.doesNotMatch(unkRes2.message, /brand_new_code/);
}

async function testReadAttentionInlineFields() {
  const cli = makeTriageCli({
    pending: [{
      id: "tr_full",
      disposition: "pending",
      title: "完整字段",
      whoUid: "ai-dev",
      bucket: "must_decide",
      waitState: "asking",
      canReplyInline: true,
      origin: { room: "dm-a+b", seq: 12, thread: 9, taskKey: "codex:s1" },
      actions: [{ id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light" }],
      suggestedReplies: [
        { id: "s1", label: "继续", text: "请继续推进" },
        { id: "bad", label: "", text: "缺 label 丢弃" },
      ],
    }],
  });
  const read = await readAttention(cli, 4970);
  assert.equal(read.items.length, 1);
  const item = read.items[0];
  assert.equal(item.thread, 9);
  assert.equal(item.canReplyInline, true);
  assert.deepEqual(item.actions[0], {
    id: "dismiss", label: "知道了", value: "dismiss", kind: "dismiss", risk: "light",
  });
  assert.deepEqual(item.suggestedReplies, [{ id: "s1", label: "继续", text: "请继续推进" }]);
}

async function testSupersededSessionsAndAvatar() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mira-succ-test-"));
  try {
    const home = path.join(tmp, ".mirasim");
    await fs.mkdir(path.join(home, "chat", "assistants"), { recursive: true });
    await fs.writeFile(
      path.join(home, "session-succession.json"),
      JSON.stringify({ switchedTo: { "codex:old1": "acp:mid", "acp:mid": "kimi:current" } }),
    );
    await fs.writeFile(
      path.join(home, "chat", "assistants", "sessions.json"),
      JSON.stringify({
        sessions: {
          "codex:old1": { room: "dm-a+b", thread: 1766, request: 1767, mode: "task", at: "2026-12-30T14:00:00Z" },
          "acp:stuck": { room: "dm-a+b", thread: 1766, request: 1767, mode: "task", at: "2026-12-30T15:42:00Z" },
          "acp:mid": { room: "dm-a+b", thread: 1766, request: 1855, mode: "task", at: "2026-12-30T16:20:00Z" },
          "kimi:current": { room: "dm-a+b", thread: 1766, request: 1855, mode: "task", at: "2026-12-30T16:22:00Z" },
          "codex:other-thread": { room: "dm-a+b", thread: 2000, request: 10, mode: "task", at: "2026-12-30T10:00:00Z" },
        },
      }),
    );
    const files = await readSessionSuccessionFiles({ MIRASIM_HOME: home });
    assert.equal(files.switchedTo["codex:old1"], "acp:mid");
    const raw = [
      { sessionKey: "codex:old1", runState: "incomplete", updatedAt: 100 },
      { sessionKey: "acp:stuck", runState: "running", updatedAt: 200 },
      { sessionKey: "acp:mid", runState: "incomplete", updatedAt: 300 },
      { sessionKey: "kimi:current", runState: "running", updatedAt: 400 },
      { sessionKey: "codex:other-thread", runState: "running", updatedAt: 50, task: { record: 2000, origin: { room: "dm-a+b", seq: 10 } } },
    ];
    const superseded = computeSupersededSessionKeys(raw, files);
    assert.deepEqual([...superseded].sort(), ["acp:mid", "acp:stuck", "codex:old1"]);
    assert.equal(superseded.includes("kimi:current"), false);
    assert.equal(superseded.includes("codex:other-thread"), false);

    const fakeCli = { async runJson() { return raw; } };
    const viaBridge = await readSupersededSessionKeys(fakeCli, 4970, { MIRASIM_HOME: home });
    assert.deepEqual([...viaBridge].sort(), ["acp:mid", "acp:stuck", "codex:old1"]);

    assert.equal(avatarBlobRelativePath("AAE9"), "");
    const sha = "a".repeat(64);
    assert.equal(avatarBlobRelativePath(sha), `blobs/sha256/aa/${"a".repeat(62)}`);
    const pngBytes = Buffer.alloc(24);
    pngBytes.writeUInt32BE(0x89504e47, 0);
    assert.equal(imageMimeFromBytes(pngBytes), "image/png");
    const blobDir = path.join(home, "chat", "blobs", "sha256", "aa");
    await fs.mkdir(blobDir, { recursive: true });
    await fs.writeFile(path.join(blobDir, "a".repeat(62)), pngBytes);
    const dataUrl = await readAvatarDataUrl(sha, { MIRASIM_HOME: home });
    assert.ok(dataUrl.startsWith("data:image/png;base64,"));
    const sa = sanitizeAssistant(makeAssistant({ avatar: sha, avatarUrl: dataUrl }));
    assert.equal(sa.avatar, sha);
    assert.equal(sa.avatarUrl, dataUrl);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

function extractInlineFunctions(names) {
  const html = readFileSync(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const chunks = [];
  for (const name of names) {
    const marker = `function ${name}(`;
    const start = html.indexOf(marker);
    assert.ok(start >= 0, `missing inline function ${name}`);
    const open = html.indexOf("{", start);
    let depth = 0;
    let end = -1;
    let quote = "";
    for (let i = open; i < html.length; i += 1) {
      const ch = html[i];
      if (quote) {
        if (ch === "\\") { i += 1; continue; }
        if (ch === quote) quote = "";
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    assert.ok(end > open, `unclosed function ${name}`);
    chunks.push(html.slice(start, end));
  }
  return new Function(`${chunks.join("\n")}\nreturn { ${names.join(", ")} };`)();
}

function testInlineWorkbenchRules() {
  const rules = extractInlineFunctions([
    "resolveAttentionAutoExpand",
    "resolveReplyCardsDefaultOpen",
    "sessionIsActiveForDisplay",
    "sortActiveSessionsForDisplay",
    "botHasRelevantActivity",
    "attentionNeedsReply",
    "attentionDoingText",
    "resolveAssistantIconSpec",
    "workbenchVisibility",
  ]);
  assert.equal(rules.resolveAttentionAutoExpand(null), true);
  assert.equal(rules.resolveAttentionAutoExpand(undefined), true);
  assert.equal(rules.resolveAttentionAutoExpand({ version: 1 }), true);
  assert.equal(rules.resolveAttentionAutoExpand(false), false);
  assert.equal(rules.resolveAttentionAutoExpand({ enabled: false }), false);
  assert.equal(rules.resolveAttentionAutoExpand({ enabled: true }), true);
  assert.equal(rules.resolveReplyCardsDefaultOpen(null), true);
  assert.equal(rules.resolveReplyCardsDefaultOpen(undefined), true);
  assert.equal(rules.resolveReplyCardsDefaultOpen({ version: 1 }), true);
  assert.equal(rules.resolveReplyCardsDefaultOpen(false), false);
  assert.equal(rules.resolveReplyCardsDefaultOpen(true), true);
  assert.equal(rules.resolveReplyCardsDefaultOpen({ enabled: false }), false);
  assert.equal(rules.resolveReplyCardsDefaultOpen({ enabled: true }), true);

  const now = 1_800_000_000_000;
  const hidden = new Set(["codex:replaced"]);
  assert.equal(rules.sessionIsActiveForDisplay({ sessionKey: "codex:replaced", status: "running" }, hidden, now, 900000), false);
  assert.equal(rules.sessionIsActiveForDisplay({ sessionKey: "codex:run", status: "running" }, hidden, now, 900000), true);
  assert.equal(rules.sessionIsActiveForDisplay({ sessionKey: "codex:wait", status: "waiting" }, hidden, now, 900000), true);
  assert.equal(rules.sessionIsActiveForDisplay({ sessionKey: "codex:e1", status: "error", updatedAt: now - 5 * 60000 }, hidden, now, 900000), true);
  assert.equal(rules.sessionIsActiveForDisplay({ sessionKey: "codex:e2", status: "error", updatedAt: now - 20 * 60000 }, hidden, now, 900000), false);
  assert.equal(rules.sessionIsActiveForDisplay({ sessionKey: "codex:e0", status: "error", updatedAt: 0 }, hidden, now, 900000), false);

  const sorted = rules.sortActiveSessionsForDisplay([
    { sessionKey: "waiting-1", status: "waiting", updatedAt: 500 },
    { sessionKey: "running-old", status: "running", updatedAt: 100 },
    { sessionKey: "error-1", status: "error", updatedAt: 900 },
    { sessionKey: "running-new", status: "running", updatedAt: 800 },
  ]);
  assert.deepEqual(sorted.map((s) => s.sessionKey), ["running-new", "running-old", "waiting-1", "error-1"]);

  assert.equal(rules.botHasRelevantActivity([{ botId: "developer-uvjoiv", sessionKey: "s1", status: "running", updatedAt: now }], 0), true);
  assert.equal(rules.botHasRelevantActivity([], 2), true);
  assert.equal(rules.botHasRelevantActivity([], 0), false);
  assert.equal(rules.botHasRelevantActivity([{ botId: "developer-uvjoiv", sessionKey: "s2", status: "completed" }], 0), false);
  assert.equal(rules.botHasRelevantActivity([], 0, true), true, "主 Bot 始终显示");

  const iconMira = rules.resolveAssistantIconSpec({ id: "matrix", uid: "ai-matrix" });
  assert.equal(iconMira.type, "mira");
  assert.equal(rules.resolveAssistantIconSpec({ id: "ai-other", uid: "ai-matrix" }).type, "mira");
  assert.equal(rules.resolveAssistantIconSpec({ id: "design-sr8rur", face: "" }).faceId, "bunny");
  assert.equal(rules.resolveAssistantIconSpec({ id: "content-78v6q6" }).faceId, "heart");
  assert.equal(rules.resolveAssistantIconSpec({ id: "developer-uvjoiv" }).faceId, "star");
  assert.equal(rules.resolveAssistantIconSpec({ id: "ppt-b4fe5z" }).faceId, "tv");
  const explicitIcon = rules.resolveAssistantIconSpec({ id: "design-sr8rur", face: "house", avatarUrl: "data:image/png;base64,x" });
  assert.deepEqual(explicitIcon, { type: "face", faceId: "house", fallbackFaceId: "house" });
  const imageIcon = rules.resolveAssistantIconSpec({ id: "design-sr8rur", avatarUrl: "data:image/png;base64,x" });
  assert.equal(imageIcon.type, "image");
  assert.equal(imageIcon.url, "data:image/png;base64,x");
  assert.equal(imageIcon.fallbackFaceId, "bunny");
  const hashIcon1 = rules.resolveAssistantIconSpec({ id: "archi-ud4rk0" });
  const hashIcon2 = rules.resolveAssistantIconSpec({ id: "archi-ud4rk0" });
  assert.equal(hashIcon1.faceId, hashIcon2.faceId);
  assert.ok(rules.resolveAssistantIconSpec({ id: "matrix", face: "house", avatarUrl: "data:image/png;base64,x" }).faceId === "house");

  assert.equal(
    rules.attentionDoingText({ title: "事项标题", oneLineSummary: "正在按方案 B 改造布局", summary: "旧摘要" }),
    "正在按方案 B 改造布局",
  );
  assert.equal(
    rules.attentionDoingText({ title: "事项标题", waitState: "asking", bucket: "must_decide", sideQuestion: "需要你确认是否发布" }),
    "需要你确认是否发布",
  );
  assert.equal(
    rules.attentionDoingText({ title: "事项标题", summary: "**已生成** `3` 个文件" }),
    "已生成 3 个文件",
  );


  const readonlyVis = rules.workbenchVisibility(false);
  assert.deepEqual(readonlyVis, {
    modelControls: false,
    botSwitch: false,
    modelSync: false,
    modelInfo: false,
    checkboxes: false,
    dragReorder: false,
    applyBar: false,
    presets: false,
    attentionActions: true,
    statusJump: true,
  });
  assert.equal(rules.workbenchVisibility(true).modelControls, true);
  assert.equal(rules.workbenchVisibility(true).botSwitch, true);

  const html = readFileSync(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  for (const selector of [".attention-panel", ".run-sessions"]) {
    const cssStart = html.indexOf(`${selector} {`);
    const cssEnd = html.indexOf("}", cssStart);
    const block = html.slice(cssStart, cssEnd);
    assert.ok(block.includes("max-height: none"), `${selector} max-height`);
    assert.ok(block.includes("overflow: visible"), `${selector} overflow`);
  }
  assert.ok(html.indexOf('id="view-mode-toggle"') < html.indexOf('id="edit-mode-toggle"'));
  assert.ok(!html.includes('id="bot-scope-row"') && !html.includes('id="bot-scope-all"') && !html.includes('id="bot-scope-related"'), "bot scope segmented control removed");
  assert.ok(html.indexOf('id="edit-mode-toggle"') < html.indexOf('id="inbox-view-bar"'), "view bar merged into list toolbar beside mode switch");
  assert.ok(html.indexOf('id="refresh"') < html.indexOf('id="sync-settings-toggle"'));
  assert.ok(html.indexOf('id="inbox-view-bar"') < html.indexOf('class="scroll-area"'));
  const modePos = html.indexOf('id="mode-switch"');
  const headerActionsPos = html.indexOf('class="pane-actions"');
  assert.ok(modePos > headerActionsPos, "查看/编辑标签组在标题栏下方的工具行内");
  assert.ok(html.includes('id="attention-auto-expand-toggle"'));
  assert.ok(/editMode:\s*false/.test(html));
}

async function testWebSocketDirectTransportAndLanes() {
  assert.equal(toolConcurrencyLane("apply_batch"), "model");
  assert.equal(toolConcurrencyLane("sync_session_model"), "model");
  assert.equal(toolConcurrencyLane("set_bot_enabled"), "model");
  assert.equal(toolConcurrencyLane("reply_attention"), "triage");
  assert.equal(toolConcurrencyLane("act_attention"), "triage");
  for (const name of ["get_snapshot", "get_attention", "get_session_targets", "get_session_items", "open_chat", "open_item"]) {
    assert.equal(toolConcurrencyLane(name), "parallel", name);
  }

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mira-ws-test-"));
  const origWs = globalThis.WebSocket;
  try {
    const home = path.join(tmp, ".mirasim");
    await fs.mkdir(path.join(home, "run"), { recursive: true });
    await fs.writeFile(path.join(home, "run", "local-4970.token"), "test-token\n");
    const sentFrames = [];
    let execCount = 0;
    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        this.handlers = {};
        queueMicrotask(() => this.emit("open", {}));
      }
      addEventListener(type, cb) {
        (this.handlers[type] ||= []).push(cb);
      }
      emit(type, payload) {
        for (const cb of this.handlers[type] || []) cb(payload);
      }
      send(raw) {
        const frame = JSON.parse(raw);
        sentFrames.push(frame);
        queueMicrotask(() => {
          if (frame.type === "triageView") {
            this.emit("message", { data: JSON.stringify({ type: "triageView", reqId: frame.reqId, view: { pending: [] } }) });
          } else if (frame.type === "triageAct") {
            this.emit("message", { data: JSON.stringify({ type: "triageActed", reqId: frame.reqId, ok: true, summary: "ok" }) });
          } else if (frame.type === "chatHistory") {
            this.emit("message", { data: JSON.stringify({ type: "chatPage", reqId: frame.reqId, events: [] }) });
          } else if (frame.type === "listSessions") {
            this.emit("message", { data: JSON.stringify({ type: "sessions", sessions: [{ sessionKey: "codex:ws-1" }] }) });
          }
        });
      }
      close() {}
    }
    globalThis.WebSocket = FakeWebSocket;
    const cli = createCli({
      env: { MIRASIM_HOME: home, MIRASIM_BRIDGE_TRANSPORT: "ws" },
      exec: async () => { execCount += 1; return { stdout: "[]" }; },
    });
    const tv = await cli.runJson(["--port", "4970", "call", "triageView", "--args", JSON.stringify({ reqId: "tv-fixed-1" })]);
    assert.equal(tv.frames[0].type, "triageView");
    const ta = await cli.runJson(["--port", "4970", "call", "triageAct", "--args", JSON.stringify({ reqId: "ta-fixed-1", act: { kind: "reply", id: "tr1", text: "好" } })]);
    assert.equal(ta.frames[0].type, "triageActed");
    const ch = await cli.runJson(["--port", "4970", "call", "chatHistory", "--args", JSON.stringify({ reqId: "ch-fixed-1", room: "r", limit: 5 })]);
    assert.equal(ch.frames[0].type, "chatPage");
    const sessions = await cli.runJson(["--port", "4970", "sessions", "--limit", "300", "--full"]);
    assert.deepEqual(sessions, [{ sessionKey: "codex:ws-1" }]);
    assert.equal(execCount, 0, "WebSocket-capable calls must not spawn CLI processes");
    assert.deepEqual(sentFrames.map((f) => f.type), ["triageView", "triageAct", "chatHistory", "listSessions"]);
    assert.equal(sentFrames[3].scope, "global");
    assert.equal(sentFrames[3].limit, 300);
  } finally {
    globalThis.WebSocket = origWs;
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

await testReplyAttentionItem();
await testActAttentionItemIsolationAndErrors();
await testReadAttentionInlineFields();
await testSupersededSessionsAndAvatar();
testInlineWorkbenchRules();
await testWebSocketDirectTransportAndLanes();

function testQueuePromptPreviews() {
  const wrapped = "ll905518294's own words (room#1, verbatim — what they ask is what to do):\n把相关bot放到右边，全部bot放到左边\n\n——\nFrom DM · Mira Bot";
  assert.equal(queuePromptPreview(wrapped), "把相关bot放到右边，全部bot放到左边");
  assert.equal(queuePromptPreview("  普通任务提示词  \n第二行 "), "普通任务提示词 第二行");
  assert.equal(queuePromptPreview("x".repeat(100), 10), `${"x".repeat(10)}…`);
  assert.deepEqual(summarizeQueueItems([{ prompt: wrapped }, { prompt: "" }], 5), ["把相关bot放到右边，全部bot放到左边"]);
}

async function testSessionQueueMonitorPushAndDedupe() {
  const itemsBySession = {
    s1: [{ prompt: "第一条排队消息" }],
    s2: [],
  };
  const instances = [];
  const subscribeCounts = {};
  class FakeQueueSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.handlers = {};
      instances.push(this);
      queueMicrotask(() => { this.readyState = 1; this.emit("open", {}); });
    }
    addEventListener(type, cb) { (this.handlers[type] ||= []).push(cb); }
    emit(type, payload) { for (const cb of this.handlers[type] || []) cb(payload); }
    send(raw) {
      const f = JSON.parse(raw);
      if (f.type === "subscribe") {
        subscribeCounts[f.sessionKey] = (subscribeCounts[f.sessionKey] || 0) + 1;
        queueMicrotask(() => {
          this.emit("message", {
            data: JSON.stringify({ type: "outbox", sessionKey: f.sessionKey, items: itemsBySession[f.sessionKey] || [] }),
          });
        });
      }
    }
    close() { this.readyState = 3; this.emit("close", {}); }
  }
  const monitor = createSessionQueueMonitor({
    WebSocketImpl: FakeQueueSocket,
    readToken: async () => "tok",
    subscribeTimeoutMs: 500,
  });
  try {
    const first = await monitor.readQueues(4970, ["s1", "s2"]);
    assert.equal(first.s1.count, 1);
    assert.deepEqual(first.s1.previews, ["第一条排队消息"]);
    assert.equal(first.s2.count, 0);
    assert.equal(instances.length, 1);
    assert.deepEqual(subscribeCounts, { s1: 1, s2: 1 });

    // 增量 outbox 推送立即更新缓存，再次读取不重新 subscribe 且秒回
    itemsBySession.s1.push({ prompt: "第二条排队消息" });
    instances[0].emit("message", {
      data: JSON.stringify({ type: "outbox", sessionKey: "s1", items: itemsBySession.s1 }),
    });
    const t0 = Date.now();
    const second = await monitor.readQueues(4970, ["s1", "s2"]);
    assert.ok(Date.now() - t0 < 50);
    assert.equal(second.s1.count, 2);
    assert.deepEqual(subscribeCounts, { s1: 1, s2: 1 });

    // 混入新会话 key 只为新 key 发 subscribe
    itemsBySession.s3 = [{ prompt: "s3 排队" }];
    const third = await monitor.readQueues(4970, ["s1", "s3"]);
    assert.equal(third.s3.count, 1);
    assert.deepEqual(subscribeCounts, { s1: 1, s2: 1, s3: 1 });
    assert.deepEqual(await monitor.readQueues(0, ["s1"]), {});
  } finally {
    monitor.close();
  }
}

testQueuePromptPreviews();
await testSessionQueueMonitorPushAndDedupe();

async function testAvatarUrlDoesNotPollutePreflightOrSave() {
  const cli = makeFakeCli([makeAssistant()]);
  const snapshot = await snapshotFrom(cli);
  const withAvatar = {
    ...snapshot,
    assistants: snapshot.assistants.map((item) => ({
      ...item,
      avatarUrl: "data:image/png;base64,AAAA",
    })),
  };
  const current = await cli.runJson(["--port", "4970", "call", "chatAssistants", "--args", "{}"]);
  const pre = preflightUpdates(withAvatar, current.frames[0].assistants, [
    { id: "matrix", model: "shared/model", effort: "high" },
  ]);
  assert.equal(pre.problems.length, 0, JSON.stringify(pre.problems));
  assert.equal(pre.plans.length, 1);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot: withAvatar,
    updates: [{ id: "matrix", model: "shared/model", effort: "high" }],
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  const saveCall = cli.calls.filter((args) => args.includes("chatAssistantsSave")).at(-1);
  const parsed = JSON.parse(saveCall[saveCall.indexOf("--args") + 1]);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.upsert, "avatarUrl"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.ifMatch, "avatarUrl"), false);
}

async function testAttentionDismissPinCompensation() {
  const makePinnedRow = (id) => ({
    id,
    disposition: "pending",
    pinned: true,
    actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }],
  });

  const acts1 = [];
  const pinnedState1 = { value: true };
  const cli1 = makeTriageCli({
    pending: [makePinnedRow("tr_comp1")],
    onAct: (parsed) => {
      acts1.push(parsed.act);
      if (parsed.act.kind === "pin") {
        pinnedState1.value = parsed.act.pinned === true;
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "pin" }] };
      }
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "io" }] };
    },
  });
  const res1 = await actAttentionItem(cli1, 4970, { id: "tr_comp1", action: "dismiss" });
  assert.equal(res1.ok, false);
  assert.equal(res1.code, "io");
  assert.equal(res1.pinRestored, true);
  assert.match(res1.message, /已恢复原来的置顶状态/);
  assert.equal(pinnedState1.value, true);
  assert.deepEqual(acts1.map((a) => `${a.kind}:${a.pinned ?? ""}`), ["pin:false", "dismiss:", "pin:true"]);

  const acts2 = [];
  const cli2 = makeTriageCli({
    pending: [makePinnedRow("tr_comp2")],
    onAct: (parsed) => {
      acts2.push(parsed.act);
      if (parsed.act.kind === "pin" && parsed.act.pinned === true) {
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "io" }] };
      }
      if (parsed.act.kind === "pin") {
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "unpinned" }] };
      }
      return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: false, error: "io" }] };
    },
  });
  const res2 = await actAttentionItem(cli2, 4970, { id: "tr_comp2", action: "dismiss" });
  assert.equal(res2.ok, false);
  assert.equal(res2.code, "io");
  assert.equal(res2.unpinned, true);
  assert.equal(res2.pinRestored, false);
  assert.match(res2.message, /原置顶已取消且未能自动恢复/);
  assert.deepEqual(acts2.map((a) => `${a.kind}:${a.pinned ?? ""}`), ["pin:false", "dismiss:", "pin:true"]);

  const cli3 = makeTriageCli({ pending: [makePinnedRow("tr_comp3")] });
  const res3 = await actAttentionItem(cli3, 4970, { id: "tr_comp3", action: "dismiss" });
  assert.equal(res3.ok, true);
  assert.equal(res3.unpinned, true);
  assert.equal(res3.wasPinned, true);

  const acts4 = [];
  const cli4 = makeTriageCli({
    pending: [makePinnedRow("tr_comp4")],
    onAct: (parsed) => {
      acts4.push(parsed.act);
      if (parsed.act.kind === "pin") {
        return { ok: true, frames: [{ type: "triageActed", reqId: parsed.reqId, ok: true, summary: "pin" }] };
      }
      throw new Error("socket dropped");
    },
  });
  const res4 = await actAttentionItem(cli4, 4970, { id: "tr_comp4", action: "dismiss" });
  assert.equal(res4.ok, false);
  assert.equal(res4.code, "act-failed");
  assert.equal(res4.pinRestored, true);
  assert.match(res4.message, /socket dropped/);
  assert.match(res4.message, /已恢复原来的置顶状态/);
  assert.deepEqual(acts4.map((a) => a.kind), ["pin", "dismiss", "pin"]);
}

async function testWsErrorFrameAndCliFallback() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mira-cli-fallback-"));
  const origWs = globalThis.WebSocket;
  try {
    const home = path.join(tmp, ".mirasim");
    await fs.mkdir(path.join(home, "run"), { recursive: true });
    await fs.writeFile(path.join(home, "run", "local-4970.token"), "tok\n", "utf8");

    class ErrorFrameWs {
      constructor() { this.handlers = {}; queueMicrotask(() => this.emit("open", {})); }
      addEventListener(type, cb) { (this.handlers[type] ||= []).push(cb); }
      emit(type, payload) { for (const cb of this.handlers[type] || []) cb(payload); }
      send(raw) {
        const frame = JSON.parse(raw);
        queueMicrotask(() => this.emit("message", {
          data: JSON.stringify({ type: "error", reqId: frame.reqId, message: "host rejected: bad args" }),
        }));
      }
      close() {}
    }
    globalThis.WebSocket = ErrorFrameWs;
    const cliErr = createCli({
      env: { MIRASIM_HOME: home, MIRASIM_BRIDGE_TRANSPORT: "ws" },
      exec: async () => { throw new Error("exec should not run"); },
    });
    const started = Date.now();
    await assert.rejects(
      cliErr.runJson([
        "--port", "4970", "call", "triageAct", "--args",
        JSON.stringify({ reqId: "fixed-err-1", act: { kind: "pin", id: "tr_1", pinned: true } }),
      ], 4000),
      /host rejected: bad args/,
    );
    assert.ok(Date.now() - started < 1000, "匹配 reqId 的 error 帧应迅速 reject 而非等满 timeout");

    class MismatchWs extends ErrorFrameWs {
      send(raw) {
        const frame = JSON.parse(raw);
        queueMicrotask(() => {
          this.emit("message", { data: JSON.stringify({ type: "error", reqId: "other-request", message: "stale" }) });
          this.emit("message", { data: JSON.stringify({ type: "triageView", reqId: frame.reqId, view: { pending: [] } }) });
        });
      }
    }
    globalThis.WebSocket = MismatchWs;
    const cliMismatch = createCli({
      env: { MIRASIM_HOME: home, MIRASIM_BRIDGE_TRANSPORT: "ws" },
      exec: async () => { throw new Error("exec should not run"); },
    });
    const view = await cliMismatch.runJson([
      "--port", "4970", "call", "triageView", "--args", JSON.stringify({ reqId: "fixed-view-1" }),
    ], 4000);
    assert.equal(view.frames[0].type, "triageView");

    let socketFails = true;
    const connections = { count: 0 };
    class FlakyWs {
      constructor() {
        this.handlers = {};
        connections.count += 1;
        queueMicrotask(() => this.emit(socketFails ? "error" : "open", {}));
      }
      addEventListener(type, cb) { (this.handlers[type] ||= []).push(cb); }
      emit(type, payload) { for (const cb of this.handlers[type] || []) cb(payload); }
      send(raw) {
        if (socketFails) return;
        const frame = JSON.parse(raw);
        queueMicrotask(() => {
          if (frame.type === "chatAssistants") {
            this.emit("message", { data: JSON.stringify({ type: "chatAssistantList", ok: true, reqId: frame.reqId, assistants: [] }) });
          } else if (frame.type === "listSessions") {
            this.emit("message", { data: JSON.stringify({ type: "sessions", sessions: [{ sessionKey: "codex:ws-1" }] }) });
          }
        });
      }
      close() {}
    }
    globalThis.WebSocket = FlakyWs;
    const execCalls = [];
    const cli = createCli({
      env: { MIRASIM_HOME: home, MIRASIM_BRIDGE_TRANSPORT: "ws" },
      exec: async (command, args) => {
        execCalls.push(args);
        if (args.includes("chatAssistants")) {
          return { stdout: JSON.stringify({ ok: true, frames: [{ type: "chatAssistantList", ok: true, assistants: [] }] }) };
        }
        if (args.includes("sessions")) {
          return { stdout: JSON.stringify([{ sessionKey: "codex:cli-1" }]) };
        }
        throw new Error(`unexpected exec: ${args.join(" ")}`);
      },
    });
    const cached = await cli.resolvePort();
    assert.equal(cached, 4970);
    assert.equal(execCalls.length, 1);
    const sessions = await cli.runJson(["--port", "4970", "sessions", "--limit", "300", "--full"], 2000);
    assert.deepEqual(sessions, [{ sessionKey: "codex:cli-1" }]);
    assert.ok(execCalls.some((args) => args.includes("sessions")));

    execCalls.length = 0;
    await assert.rejects(
      cli.runJson([
        "--port", "4970", "call", "setSessionModel", "--args",
        JSON.stringify({ reqId: "w-1", sessionKey: "s", model: "m" }),
      ], 2000),
      /连接中断，未自动重试写操作/,
    );
    assert.equal(execCalls.length, 0, "写 atom 连接失败时绝不通过 CLI 重放");
    const again = await cli.resolvePort();
    assert.equal(again, 4970);
    assert.equal(execCalls.length, 1, "写失败后 cachedPort 已清空，需要重新探测");
  } finally {
    globalThis.WebSocket = origWs;
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

async function testSyncSessionModelFreshRead() {
  assert.equal(modelsSame("account:acctA~m", "account:acctB~m"), false);
  assert.equal(modelsSame("account:acctA~m", " ACCOUNT:acctA~M "), true);
  assert.equal(normalizeModelId("account:acctA~m"), "account:accta~m");

  const cli = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:fresh-unchanged", model: "group/mg-dgz" })],
  );
  const snapshot = await snapshotFrom(cli);
  cli.sessions[0].model = "shared/model";
  const unchanged = await syncSessionModel(cli, {
    port: 4970,
    snapshot,
    sessionKey: "codex:fresh-unchanged",
    model: "shared/model",
    agent: "codex",
  });
  assert.equal(unchanged.ok, true, JSON.stringify(unchanged));
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchanged.effortCleared, false);
  assert.match(unchanged.message, /会话当前已是目标模型，未做修改/);
  assert.equal(cli.calls.filter((args) => args.includes("setSessionModel")).length, 0);

  const cli2 = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:fresh-write", model: "group/mg-dgz" })],
  );
  const snapshot2 = await snapshotFrom(cli2);
  cli2.sessions[0].model = "gpt-6.2-sol";
  const written = await syncSessionModel(cli2, {
    port: 4970,
    snapshot: snapshot2,
    sessionKey: "codex:fresh-write",
    model: "shared/model",
    agent: "codex",
  });
  assert.equal(written.ok, true, JSON.stringify(written));
  assert.equal(written.model, "shared/model");
  assert.equal(cli2.sessions[0].model, "shared/model");
  assert.equal(cli2.calls.filter((args) => args.includes("setSessionModel")).length, 1);

  const cli3 = makeFakeCli(
    [makeAssistant()],
    [makeSession({ sessionKey: "codex:fresh-throw", model: "group/mg-dgz" })],
  );
  const snapshot3 = await snapshotFrom(cli3);
  const originalRun3 = cli3.runJson;
  cli3.runJson = async (args) => {
    if (args.includes("sessions")) throw new Error("sessions down");
    return originalRun3(args);
  };
  const before3 = cli3.calls.length;
  const unavailable = await syncSessionModel(cli3, {
    port: 4970,
    snapshot: snapshot3,
    sessionKey: "codex:fresh-throw",
    model: "shared/model",
    agent: "codex",
  });
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, "session-list-unavailable");
  assert.equal(unavailable.message, "暂时无法读取最新会话状态，请稍后重试");
  assert.equal(
    cli3.calls.slice(before3).filter((args) => args.includes("setSessionModel")).length,
    0,
  );
}

async function testApplyPartialOnSaveThrowAndTimeBudget() {
  const cli = makeFakeCli([
    makeAssistant(),
    makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer" }),
  ]);
  const originalRun = cli.runJson;
  cli.runJson = async (args) => {
    if (args.includes("chatAssistantsSave")) {
      const parsed = JSON.parse(args[args.indexOf("--args") + 1]);
      if (parsed.upsert?.id === "developer") {
        cli.calls.push(args);
        throw new Error("host dropped connection");
      }
    }
    return originalRun(args);
  };
  const snapshot = await snapshotFrom(cli);
  const result = await applyUpdates(cli, {
    port: 4970,
    snapshot,
    updates: [
      { id: "matrix", model: "shared/model", effort: "high" },
      { id: "developer", model: "shared/model", effort: "high" },
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "apply_failed");
  assert.equal(result.partial, true);
  assert.equal(result.applied, 1);
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].ok, true);
  assert.equal(result.results[1].ok, false);
  assert.equal(result.results[1].code, "save-failed");
  assert.equal(cli.assistants[0].model, "shared/model");
  assert.equal(cli.assistants[1].model, "group/mg-dgz");

  const budgetCli = makeFakeCli(
    [
      makeAssistant(),
      makeAssistant({ id: "developer", name: "Developer", uid: "ai-developer" }),
    ],
    [makeSession({ sessionKey: "codex:budget-session", model: "old/model" })],
  );
  const budgetSnapshot = await snapshotFrom(budgetCli);
  const times = [0, 0, 1000];
  const nowFn = () => (times.length ? times.shift() : 1000);
  const before = budgetCli.calls.length;
  const budgetResult = await applyUpdates(budgetCli, {
    port: 4970,
    snapshot: budgetSnapshot,
    updates: [
      { id: "matrix", model: "gpt-6.2-sol" },
      { id: "developer", model: "shared/model" },
    ],
    sessionUpdates: [{ sessionKey: "codex:budget-session" }],
    sessionRange: "1h",
    maxDurationMs: 100,
    nowFn,
  });
  assert.equal(budgetResult.ok, false);
  assert.equal(budgetResult.code, "apply_failed");
  assert.equal(budgetResult.partial, true);
  assert.equal(budgetResult.stoppedEarly, true);
  assert.equal(budgetResult.timeBudgetExceeded, true);
  assert.match(budgetResult.message, /时间预算上限/);
  assert.equal(budgetResult.results[0].ok, true);
  assert.equal(budgetResult.results[1].ok, false);
  assert.equal(budgetResult.results[1].code, "batch-time-budget");
  assert.match(budgetResult.results[1].reason, /时间预算上限/);
  assert.ok(
    budgetResult.sessionSkips.some(
      (skip) => skip.sessionKey === "codex:budget-session" && skip.code === "batch-time-budget",
    ),
  );
  const after = budgetCli.calls.slice(before);
  assert.equal(after.filter((args) => args.includes("chatAssistantsSave")).length, 1);
  assert.equal(after.filter((args) => args.includes("setSessionModel")).length, 0);

  // strict write-after verification uses normalized model comparison
  const normCli = makeFakeCli([makeAssistant()], [
    makeSession({ sessionKey: "codex:norm-session", model: "group/mg-dgz" }),
  ]);
  const normOriginal = normCli.runJson;
  normCli.runJson = async (args) => {
    const out = await normOriginal(args);
    if (args.includes("chatAssistantsSave")) {
      normCli.assistants[0].model = " SHARED/Model ";
    }
    return out;
  };
  const normSnapshot = await snapshotFrom(normCli);
  normCli.sessions[0].model = " Group/MG-DGZ ";
  const normResult = await applyUpdates(normCli, {
    port: 4970,
    snapshot: normSnapshot,
    updates: [{ id: "matrix", model: "shared/model" }],
    sessionUpdates: [{ sessionKey: "codex:norm-session" }],
    sessionRange: "1h",
  });
  assert.equal(normResult.ok, true, JSON.stringify(normResult));
  assert.equal(normResult.sessionApplied, 1);
  assert.equal(normCli.sessions[0].model, "shared/model");
}

async function testOpenChatDesktopClientAndCliFallback() {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "mira-open-chat-extra-"));
  await fs.mkdir(path.join(tmpHome, "run"), { recursive: true });
  await fs.writeFile(path.join(tmpHome, "run", "local-4970.token"), "tok\n", "utf8");
  const env = { MIRASIM_HOME: tmpHome };
  try {
    const noCli = {
      env,
      async runJson(args) { throw new Error(`Unexpected CLI: ${args.join(" ")}`); },
    };
    const wsNoDesktopClient = makeFakeWsClass(
      () => ({ ok: false, shell: "desktop-client", error: "no 'desktop-client' shell attached to this server" }),
      [],
    );
    const res = await openChatCard(noCli, 4970, {
      room: "r", seq: 1, shell: "desktop-client", env, wsImpl: wsNoDesktopClient,
    });
    assert.equal(res.ok, false);
    assert.match(res.message, /未注册可跳转的桌面壳/);
    assert.doesNotMatch(res.message, /shell attached/);

    const cliCalls = [];
    const okCli = {
      env,
      async runJson(args) {
        cliCalls.push(args);
        return { ok: true, frames: [{ type: "shellOp", ok: true, result: { ok: true, text: "opened" } }] };
      },
    };
    const wsConnectFail = makeFakeWsClass(
      () => ({ ok: false, error: "无法连接 Mira 本机宿主" }),
      [],
    );
    const viaCli = await openChatCard(okCli, 4970, { room: "r2", seq: 2, env, wsImpl: wsConnectFail });
    assert.equal(viaCli.ok, true);
    assert.equal(cliCalls.length, 1);
    assert.ok(cliCalls[0].includes("shellOp"));

    const dcCalls = [];
    const dcCli = {
      env,
      async runJson(args) { dcCalls.push(args); throw new Error("should not call CLI"); },
    };
    const dcRes = await openChatCard(dcCli, 4970, {
      room: "r3", seq: 3, shell: "desktop-client", env, wsImpl: wsConnectFail,
    });
    assert.equal(dcRes.ok, false);
    assert.equal(dcCalls.length, 0);

    const timeoutCalls = [];
    const timeoutCli = {
      env,
      async runJson(args) {
        timeoutCalls.push(args);
        return { ok: true, frames: [{ type: "shellOp", ok: true, result: { ok: true } }] };
      },
    };
    const wsTimeout = makeFakeWsClass(
      () => ({ ok: false, error: "打开话题响应超时" }),
      [],
    );
    const timeoutRes = await openChatCard(timeoutCli, 4970, { room: "r4", seq: 4, env, wsImpl: wsTimeout });
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutCalls.length, 0);
    assert.match(timeoutRes.message, /超时/);
  } finally {
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
}

await testAvatarUrlDoesNotPollutePreflightOrSave();
await testAttentionDismissPinCompensation();
await testWsErrorFrameAndCliFallback();
await testSyncSessionModelFreshRead();
await testApplyPartialOnSaveThrowAndTimeBudget();
await testOpenChatDesktopClientAndCliFallback();

console.log("bridge-core tests passed");
