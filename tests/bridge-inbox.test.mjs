import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  actInboxItem,
  callAtomsBatch,
  cleanInlineText,
  createCli,
  formatPlanPosition,
  formatToolDoing,
  readInboxBoard,
  summarizeTurnFacts,
  toolConcurrencyLane,
} from "../pro.mira/bridge/bridge-core.mjs";

function testPureHelpers() {
  assert.equal(cleanInlineText("**已修复** `app.html`\n\n- 通过 [测试](https://example.com) 了"), "已修复 app.html - 通过 测试 了");
  assert.equal(cleanInlineText("一二三四五六", 3), "一二三…");
  assert.deepEqual(formatPlanPosition(null), { short: "", full: "" });
  assert.deepEqual(formatPlanPosition({ done: 0, total: 1, now: "x" }), { short: "", full: "" });
  assert.deepEqual(formatPlanPosition({ done: 1, total: 5, now: "改布局" }), {
    short: "2/5 步",
    full: "第 2/5 步：改布局",
  });
  assert.deepEqual(formatPlanPosition({ done: 5, total: 5 }), {
    short: "5/5 步",
    full: "5 步都做完了，在收尾",
  });

  assert.equal(formatToolDoing({ name: "Bash", summary: "Running: npm test" }), "执行命令 · npm test");
  assert.equal(
    formatToolDoing({ name: "Read", summary: "Reading X:\\Obsidian\\repos\\mira\\pro.mira\\ui\\app.html" }),
    "读取文件 · ui/app.html",
  );
  assert.equal(formatToolDoing({ name: "Agent", summary: "Launching explore agent: 调研收件箱" }), "派发子任务 · 调研收件箱");
  assert.equal(formatToolDoing({ name: "Bash", summary: "Bash" }), "正在执行命令");
  assert.equal(formatToolDoing({ name: "Edit", summary: "Editing app.html" }), "Editing app.html");

  const running = summarizeTurnFacts({
    state: "running",
    startedAt: 123,
    plan: { done: 1, total: 4, now: "写代码" },
    trace: [
      { kind: "say", text: "准备开始写代码" },
      { kind: "tool", name: "Read", summary: "Reading /a/b/c.mjs", running: false },
      { kind: "tool", name: "Edit", summary: "Editing /a/b/app.html", running: true },
    ],
  });
  assert.equal(running.stage, "running");
  assert.equal(running.doing, "Editing /a/b/app.html");
  assert.equal(running.planShort, "2/4 步");

  const sayFallback = summarizeTurnFacts({
    state: "running",
    trace: [{ kind: "say", text: "已定位到安装目录，接着查配置" }, { kind: "tool", name: "Bash", summary: "Running: ls", running: false }],
  });
  assert.equal(sayFallback.doing, "已定位到安装目录，接着查配置");

  const retry = summarizeTurnFacts({ state: "running", trace: [{ kind: "say", text: "Model request failed; retrying in 1s" }] });
  assert.equal(retry.doing, "模型请求重试中…");

  const waiting = summarizeTurnFacts({ state: "waiting", trace: [{ kind: "say", text: "要选 A 还是 B？" }] });
  assert.equal(waiting.stage, "waiting");
  assert.equal(waiting.doing, "要选 A 还是 B？");

  assert.equal(summarizeTurnFacts(null), null);
  assert.equal(toolConcurrencyLane("act_inbox"), "triage");
  assert.equal(formatToolDoing({ name: "mcp__mirasim__chat_reply", summary: "mcp__mirasim__chat_reply" }), "chat_reply");
  assert.ok(cleanInlineText("修改 foo_bar.test.mjs").includes("foo_bar"));
  assert.equal(toolConcurrencyLane("get_inbox_board"), "parallel");
}

function makeFakeCli(routes, overrides = {}) {
  const calls = [];
  const cli = {
    env: { MIRASIM_BRIDGE_TRANSPORT: "cli" },
    runJson: async (args) => {
      calls.push(args);
      if (args.includes("sessions")) return routes.sessions || [];
      const idx = args.indexOf("call");
      const atom = idx >= 0 ? args[idx + 1] : "";
      const frame = routes[atom] ? await routes[atom](JSON.parse(args[args.indexOf("--args") + 1])) : null;
      return { ok: true, frames: frame ? [frame] : [] };
    },
    ...overrides,
  };
  return { cli, calls };
}

async function testReadInboxBoard() {
  const now = Date.now();
  const routes = {
    sessions: [
      {
        sessionKey: "sess-t57",
        title: "整合收件箱",
        runState: "running",
        updatedAt: now,
        task: { assistant: "ai-dev", dispatcher: "ai-matrix", record: 1926, origin: { room: "r1", seq: 1923 } },
      },
      {
        sessionKey: "sess-lookup",
        title: "查询密钥",
        runState: "running",
        updatedAt: now,
        task: { assistant: "ai-dev", record: 1930, origin: { room: "r1", seq: 1929 } },
      },
    ],
    triageView: () => ({
      type: "triageView",
      view: {
        pending: [
          {
            id: "tr_fyi",
            disposition: "pending",
            title: "知会一条",
            summary: "一些摘要",
            oneLineSummary: "**知会摘要**：一切正常",
            bucket: "fyi",
            priority: 3,
            whoUid: "ai-dev",
            origin: { room: "r1", thread: 1930, taskRecord: 1930 },
            updatedAt: now - 1000,
          },
          {
            id: "tr_pinned",
            disposition: "pending",
            title: "置顶的事",
            summary: "原始摘要",
            bucket: "recommended",
            pinnedAt: now - 5000,
            priority: 2,
            whoUid: "ai-dev",
            origin: { room: "r1", itemNo: 60, itemRef: "r1#1700", seq: 1702 },
            updatedAt: now - 2000,
          },
          {
            id: "tr_ask",
            disposition: "pending",
            title: "等你拍板",
            summary: "拍板详情",
            bucket: "must_decide",
            priority: 0,
            whoUid: "ai-dev",
            origin: { room: "r1", taskKey: "sess-t57", thread: 1926, taskRecord: 1926 },
            updatedAt: now - 3000,
          },
        ],
        keptTasks: [
          { id: "tr_kept", summary: "延后事项摘要", room: "r1", thread: 1800, snoozeUntil: now + 60000, keptAt: now - 5000 },
        ],
        recentActed: [
          { id: "tr_done_today", title: "今天做完", actedLabel: "知道了", actedAt: now - 60000, summary: "完成摘要", origin: { room: "r1", thread: 1766 } },
          { id: "tr_done_old", title: "昨天做完", actedLabel: "已归档", actedAt: now - 3 * 86400000, origin: { room: "r1", thread: 1700 } },
        ],
        board: { lead: "有 1 件等你拍板", autoClearedCount: 13 },
      },
    }),
    chatDelegations: () => ({
      type: "chatDelegationList",
      items: [
        { room: "r1", thread: 1926, seq: 1927, session: "sess-t57", assistant: "ai-dev", state: "working", title: "整合收件箱", under: { room: "r1", seq: 1925, no: 57 }, sessions: [{ key: "sess-t57", assistant: "ai-dev" }] },
        { room: "r1", thread: 1930, seq: 1931, session: "sess-lookup", assistant: "ai-dev", state: "queued", note: "等待空闲槽位", title: "查询密钥", sessions: [{ key: "sess-lookup", assistant: "ai-dev" }] },
      ],
    }),
    getTurnFacts: (args) => ({
      type: "turnFacts",
      turn: args.sessionKey === "sess-t57"
        ? { state: "running", plan: { done: 2, total: 6, now: "写前端" }, trace: [{ kind: "say", text: "开始写前端" }] }
        : { state: "running", trace: [] },
    }),
  };
  const { cli } = makeFakeCli(routes);
  const board = await readInboxBoard(cli, 4970, { sessionKeys: ["sess-t57", "sess-lookup"], now });
  assert.equal(board.ok, true);
  assert.equal(board.boardLead, "有 1 件等你拍板");
  assert.equal(board.autoClearedCount, 13);
  assert.deepEqual(board.items.map((i) => i.id), ["tr_pinned", "tr_ask", "tr_fyi"]);
  const ask = board.items[1];
  assert.equal(ask.isAction, true);
  assert.equal(ask.priority, 0);
  assert.equal(ask.badge.text, "T-57");
  assert.equal(ask.badge.kind, "item");
  assert.equal(ask.badge.seq, 1925, "item badge opens item card root seq");
  const fyi = board.items[2];
  assert.equal(fyi.badge.text, "#1930");
  assert.equal(fyi.badge.kind, "task");
  assert.equal(fyi.lineSummary, "知会摘要：一切正常");
  assert.equal(fyi.isAction, false);
  assert.equal(board.counts.action, 1);
  assert.equal(board.counts.fyi, 1);
  assert.equal(board.kept.length, 1);
  assert.equal(board.kept[0].lineSummary, "延后事项摘要");
  assert.deepEqual(board.recent.map((r) => r.id), ["tr_done_today"]);

  assert.equal(board.badgesBySession["sess-lookup"].text, "#1930");
  assert.equal(board.badgesBySession["sess-t57"].text, "T-57");
  assert.equal(board.progressBySession["sess-t57"].planShort, "3/6 步");
  assert.equal(board.progressBySession["sess-lookup"].stage, "queued", "delegation queued overrides generic turn");

  const noTurn = await readInboxBoard(
    makeFakeCli({
      sessions: routes.sessions,
      triageView: () => ({ type: "triageView", view: { pending: [] } }),
      chatDelegations: () => ({ type: "chatDelegationList", items: [] }),
      getTurnFacts: () => null,
    }).cli,
    4970,
    { now },
  );
  assert.deepEqual(noTurn.items, []);
  assert.equal(noTurn.p0, null);
}

async function testActInboxItem() {
  const acts = [];
  let pendingRows = [
    { id: "tr_f1", bucket: "fyi", disposition: "pending" },
    { id: "tr_ask", bucket: "must_decide", disposition: "pending" },
  ];
  const routes = {
    triageView: () => ({ type: "triageView", view: { pending: pendingRows } }),
    triageAct: (body) => {
      acts.push(body.act);
      if (body.act.kind === "snooze" && body.act.id === "tr_pinned") {
        return { type: "triageActed", ok: false, error: "pinned" };
      }
      return { type: "triageActed", ok: true, summary: `ok-${body.act.kind}` };
    },
  };
  const { cli } = makeFakeCli(routes);

  const pin = await actInboxItem(cli, 4970, { action: "pin", id: "tr_a", pinned: true });
  assert.equal(pin.ok, true);
  assert.deepEqual(acts.at(-1), { kind: "pin", id: "tr_a", pinned: true });

  const snooze = await actInboxItem(cli, 4970, { action: "snooze", id: "tr_a", preset: "tomorrow" });
  assert.equal(snooze.ok, true);
  assert.equal(acts.at(-1).kind, "snooze");
  assert.ok(acts.at(-1).until > Date.now() + 3600_000);
  assert.equal(acts.at(-1).preset, undefined);

  const before = acts.length;
  const badSnooze = await actInboxItem(cli, 4970, { action: "snooze", id: "tr_a", until: 100 });
  assert.equal(badSnooze.ok, false);
  assert.equal(acts.length, before, "past until rejected before host call");

  const pinnedErr = await actInboxItem(cli, 4970, { action: "snooze", id: "tr_pinned", preset: "1h" });
  assert.equal(pinnedErr.ok, false);
  assert.equal(pinnedErr.message, "置顶事项请先取消置顶，再延后处理");

  await actInboxItem(cli, 4970, { action: "reopen", id: "tr_done" });
  assert.deepEqual(acts.at(-1), { kind: "reopen", id: "tr_done" });
  await actInboxItem(cli, 4970, { action: "reopen_many", ids: ["tr_done", "tr_done", " tr_2 "] });
  assert.deepEqual(acts.at(-1), { kind: "reopenMany", ids: ["tr_done", "tr_2"] });

  const ack = await actInboxItem(cli, 4970, { action: "ack_many", ids: ["tr_f1", "tr_ask", "tr_missing"] });
  assert.equal(ack.ok, true);
  assert.deepEqual(ack.ids, ["tr_f1"]);
  assert.deepEqual(acts.at(-1), { kind: "ackMany", ids: ["tr_f1"], archive: false });

  const ackCount = acts.length;
  const noFyi = await actInboxItem(cli, 4970, { action: "ack_many", ids: ["tr_ask"] });
  assert.equal(noFyi.ok, false);
  assert.equal(noFyi.code, "not-fyi");
  assert.equal(acts.length, ackCount);

  const badAction = await actInboxItem(cli, 4970, { action: "purge", id: "tr_f1" });
  assert.equal(badAction.ok, false);
  assert.equal(badAction.code, "action-not-allowed");
}

async function testCallAtomsBatchSingleSocket() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mira-batch-test-"));
  const origWs = globalThis.WebSocket;
  let socketCount = 0;
  try {
    const home = path.join(tmp, ".mirasim");
    await fs.mkdir(path.join(home, "run"), { recursive: true });
    await fs.writeFile(path.join(home, "run", "local-4970.token"), "tok\n");
    class FakeWebSocket {
      constructor() {
        socketCount += 1;
        this.handlers = {};
        queueMicrotask(() => this.emit("open", {}));
      }
      addEventListener(type, cb) { (this.handlers[type] ||= []).push(cb); }
      emit(type, payload) { for (const cb of this.handlers[type] || []) cb(payload); }
      send(raw) {
        const frame = JSON.parse(raw);
        if (frame.sessionKey === "slow") return;
        queueMicrotask(() => {
          this.emit("message", { data: JSON.stringify({ type: "turnFacts", reqId: frame.reqId, turn: { state: "running", taskId: frame.sessionKey } }) });
        });
      }
      close() {}
    }
    globalThis.WebSocket = FakeWebSocket;
    const cli = { env: { MIRASIM_HOME: home, MIRASIM_BRIDGE_TRANSPORT: "ws" } };
    const out = await callAtomsBatch(cli, 4970, [
      { atom: "getTurnFacts", args: { sessionKey: "s1" } },
      { atom: "getTurnFacts", args: { sessionKey: "slow" } },
      { atom: "getTurnFacts", args: { sessionKey: "s3" } },
    ], { timeoutMs: 40 });
    assert.equal(socketCount, 1, "all batch requests share one WebSocket");
    assert.equal(out.length, 3);
    assert.equal(out[0].turn.taskId, "s1");
    assert.equal(out[1], null, "unanswered frame resolves null on timeout");
    assert.equal(out[2].turn.taskId, "s3");
  } finally {
    globalThis.WebSocket = origWs;
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

testPureHelpers();
await testReadInboxBoard();
await testActInboxItem();
await testCallAtomsBatchSingleSocket();
console.log("bridge-inbox tests passed");
