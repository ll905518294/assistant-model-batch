import assert from "node:assert/strict";
import {
  applyUpdates,
  preflightUpdates,
  readSnapshot,
  sanitizeAssistant,
} from "../pro.mira/bridge/bridge-core.mjs";

function makeAssistant(overrides = {}) {
  return {
    id: "matrix",
    name: "Mira Bot",
    agent: "codex",
    model: "group/mg-dgz",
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

function makeFakeCli(initialAssistants) {
  let assistants = initialAssistants.map((item) => ({ ...item }));
  const calls = [];
  const catalogs = {
    codex: {
      models: [
        { id: "group/mg-dgz" },
        { id: "shared/model" },
        { id: "gpt-6.2-sol" },
      ],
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
    }

    const optionsIndex = args.indexOf("options");
    if (optionsIndex >= 0) {
      const agent = args[args.indexOf("--agent") + 1];
      return { agents: [], agent, catalog: catalogs[agent] };
    }

    if (args.includes("save")) {
      const id = args[args.indexOf("save") + 1];
      const model = args[args.indexOf("--model") + 1];
      const effortIndex = args.indexOf("--effort");
      const target = assistants.find((item) => item.id === id);
      if (!target) return { ok: false, reason: "not-found" };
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
}

await testSnapshotAndSanitize();
await testPreflightRejectsIncompatibleAndUnchanged();
await testApplyPreservesConfigAndUsesIfMatch();
await testRejectsStaleSnapshotWithoutWrites();
await testHostRefusalIsReported();
await testLargeObjectOmitsIfMatchButKeepsUpsert();
await testAgentSwitchKeepsConfig();
console.log("bridge-core tests passed");
