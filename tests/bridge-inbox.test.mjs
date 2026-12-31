import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  actInboxItem,
  archiveSession,
  buildSessionOverviewData,
  callAtomsBatch,
  cleanInlineText,
  createCli,
  createSessionLiveMonitor,
  hbSummary,
  formatLiveDoing,
  formatPlanPosition,
  formatToolDoing,
  markSessionUnread,
  readInboxBoard,
  resetSessionCostCacheForTests,
  sessionKindLabel,
  summarizeSessionCost,
  summarizeTurnFacts,
  toolConcurrencyLane,
  workdirShortName,
} from "../pro.mira/bridge/bridge-core.mjs";

async function testLiveProgressSync() {
  // 1) hbSummary / formatLiveDoing match host inbox wording
  assert.equal(
    hbSummary("同样是测试 mock 提前把 drifted 置 false 了，正在核对真正的失败原因"),
    "同样是测试 mock 提前把 drifted 置 false 了…",
  );
  assert.equal(hbSummary("plain english step without han"), "");
  assert.equal(
    formatLiveDoing({
      note: "",
      said: "同样是测试 mock 提前把 drifted 置 false 了，正在核对真正的失败原因",
      step: { k: "shell", detail: "python - <<'EOF' p = r'X:\\Obsidian\\repos'", command: true },
    }),
    "同样是测试 mock 提前把 drifted 置 false 了…",
  );
  assert.equal(formatLiveDoing({ said: "", step: { k: "shell", detail: "Bash", command: true } }), "在执行命令 Bash");
  assert.equal(
    formatLiveDoing({ step: { k: "shell", detail: "python - <<'EOF' long script body", command: true } }),
    "在执行命令",
    "复杂脚本无 said 摘要时只给干净动作，不裸奔脚本",
  );
  assert.equal(formatLiveDoing({ said: "纯英文 note only", step: { k: "shell", detail: "python - <<'EOF'", command: true } }) && formatLiveDoing({ note: "宿主直给摘要", step: {} }), "宿主直给摘要");

  // 2) summarizeTurnFacts prefers Chinese said over Bash raw command, and never leaks heredoc
  const turnWithBash = summarizeTurnFacts({
    state: "running",
    trace: [
      { kind: "say", text: "同样是测试 mock 提前把 drifted 置 false 了，再跑一次看结果" },
      { kind: "tool", name: "Bash", summary: "Running: python - <<'EOF' p = r'X:\\Obsidian\\repos\\mira'", running: true },
    ],
  });
  assert.equal(turnWithBash.doing, "同样是测试 mock 提前把 drifted 置 false 了…");
  const messyTool = formatToolDoing({ name: "Bash", summary: "Running: python - <<'EOF'\nprint(1)\nEOF" });
  assert.equal(messyTool, "正在执行命令");

  // 3) createSessionLiveMonitor over fake WS: chatOpen, live push store, TTL expiry, clear & close
  const instances = [];
  class FakeLiveWs {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.handlers = {};
      this.sent = [];
      this.closedByClient = false;
      instances.push(this);
      queueMicrotask(() => { this.readyState = 1; this.emit("open", {}); });
    }
    addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
    emit(type, data) { for (const fn of this.handlers[type] || []) fn(data); }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.closedByClient = true; this.readyState = 3; this.emit("close", {}); }
  }
  const monitor = createSessionLiveMonitor({
    WebSocketImpl: FakeLiveWs,
    readToken: async () => "tok",
    staleMs: 120,
    retryMs: 50,
  });
  try {
    monitor.ensureStarted(4970);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(instances.length, 1);
    assert.equal(instances[0].sent[0]?.type, "chatOpen");
    assert.ok(instances[0].sent[0].liveAgainMs > 0);

    instances[0].emit("message", {
      data: JSON.stringify({
        type: "chatTyping", room: "room-a", uid: "ai-dev", thread: 100,
        live: { session: "sess-a", step: { k: "shell", detail: "Bash", command: true }, said: "正在核对 A 任务的 mock 数据与断言", since: 111 },
      }),
    });
    assert.ok(monitor.getLiveFor("sess-a"));
    assert.equal(formatLiveDoing(monitor.getLiveFor("sess-a").live), "正在核对 A 任务的 mock 数据与断言");
    assert.equal(monitor.getLiveFor("sess-b"), null, "不同会话绝不串数据");

    // another session live -> both exist
    instances[0].emit("message", {
      data: JSON.stringify({
        type: "chatTyping", room: "room-a", uid: "ai-dev", thread: 200,
        live: { session: "sess-b", step: { k: "shell", detail: "npm test", command: true }, said: "B 任务在跑回归测试", since: 222 },
      }),
    });
    // non-live typing end for uid ai-dev in thread 100 clears only sess-a
    instances[0].emit("message", {
      data: JSON.stringify({ type: "chatTyping", room: "room-a", uid: "ai-dev", thread: 100 }),
    });
    assert.equal(monitor.getLiveFor("sess-a"), null, "收到同 assistant 非 live typing 后清除对应旧 live");
    assert.ok(monitor.getLiveFor("sess-b"), "其他线程 live 不被误清");

    await new Promise((r) => setTimeout(r, 140));
    assert.equal(monitor.getLiveFor("sess-b"), null, "超过 TTL 未续推的 live 自动过期不残留");
  } finally {
    monitor.close();
  }
  assert.equal(instances[0].closedByClient, true, "close 主动断开 WS 连接");

  // 4) readInboxBoard merges liveMonitor summaries with priority & fills sessions beyond getTurnFacts
  const now = Date.now();
  const routes = {
    sessions: [],
    triageView: () => ({ type: "triageView", view: { pending: [], counts: {} } }),
    chatDelegations: () => ({ type: "chatDelegationList", items: [] }),
    getTurnFacts: (args) => ({
      type: "turnFacts",
      turn: args.sessionKey === "sess-a"
        ? { state: "running", trace: [{ kind: "tool", name: "Bash", summary: "Running: ls", running: true }] }
        : null,
    }),
  };
  const { cli } = makeFakeCli(routes);
  let startedPort = 0;
  const stubMonitor = {
    ensureStarted(p) { startedPort = p; },
    getLiveFor(key) {
      if (key === "sess-a") return { receivedAt: now - 50, live: { session: key, step: { k: "shell", detail: "Bash", command: true }, said: "在执行 Rune 模型参数核对与验证" } };
      if (key === "sess-live-only") return { receivedAt: now - 30, live: { session: key, step: { k: "shell", detail: "npm test", command: true }, said: "正在跑关键链路回归测试并核对结果" } };
      return null;
    },
  };
  const board = await readInboxBoard(cli, 4970, { sessionKeys: ["sess-a", "sess-live-only"], now, liveMonitor: stubMonitor });
  assert.equal(startedPort, 4970);
  assert.equal(board.progressBySession["sess-a"].doing, "在执行 Rune 模型参数核对与验证");
  assert.equal(board.progressBySession["sess-a"].source, "chat-live");
  assert.equal(board.progressBySession["sess-live-only"].doing, "正在跑关键链路回归测试并核对结果", "没有 turn 摘要的会话也从 live 直接补齐");
}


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

  // ack_many preserves pinned fyi items and reports skipped count clearly
  const prevRows = pendingRows;
  pendingRows = [
    { id: "tr_f1", bucket: "fyi", disposition: "pending" },
    { id: "tr_fp", bucket: "fyi", disposition: "pending", pinned: true, pinnedAt: Date.now() },
    { id: "tr_fp2", bucket: "fyi", disposition: "pending", pinnedAt: Date.now() },
  ];
  try {
    const mixAck = await actInboxItem(cli, 4970, { action: "ack_many", ids: ["tr_f1", "tr_fp", "tr_fp2"] });
    assert.equal(mixAck.ok, true);
    assert.deepEqual(mixAck.ids, ["tr_f1"]);
    assert.equal(mixAck.skippedPinned, 2);
    assert.match(mixAck.message, /2 项已置顶保留/);
    assert.deepEqual(acts.at(-1), { kind: "ackMany", ids: ["tr_f1"], archive: false });

    const onlyPinned = await actInboxItem(cli, 4970, { action: "ack_many", ids: ["tr_fp", "tr_fp2"] });
    assert.equal(onlyPinned.ok, false);
    assert.equal(onlyPinned.code, "pinned-only");
    assert.match(onlyPinned.message, /置顶/);
    assert.doesNotMatch(onlyPinned.message, /pinned/);
  } finally {
    pendingRows = prevRows;
  }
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

async function testCostAndOverviewHelpers() {
  assert.equal(summarizeSessionCost({ calls: 0 }), null);
  assert.equal(summarizeSessionCost({ calls: 0 }), null); const unm = summarizeSessionCost({ calls: 3, meteredCalls: 0, costUsd: 0, unpricedCalls: 3, input: 100, output: 50 }); assert.equal(unm.usd, null); assert.equal(unm.tokens, null);
  // 全景 rMe 规则：meteredCalls===0 时 usd=null、tokens=null -> usdText "—"
  assert.equal(summarizeSessionCost({ calls: 3, meteredCalls: 0, unpricedCalls: 3 }).usdText, "—");
  const priced = summarizeSessionCost({
    calls: 20, meteredCalls: 10, unpricedCalls: 0, unmeteredCalls: 0, pendingCalls: 0, noRecordCalls: 0,
    costUsd: 1.25, input: 10000, output: 5000, cacheRead: 50000, cacheWrite: 0,
    routes: { own: { calls: 4 }, platform: { calls: 6 } },
  });
  assert.equal(priced.usdText, "1.25 额度");
  assert.equal(priced.tokensText, "65K");
  assert.equal(priced.sourceText, "自有账号 4 次 · 额度 6 次");
  assert.equal(priced.hasOwnRoute, true);

  const partial = summarizeSessionCost({ calls: 6, meteredCalls: 5, unpricedCalls: 1, unmeteredCalls: 0, costUsd: 2.5 });
  assert.equal(partial.usdText, "≥ 2.50 额度");

  assert.equal(sessionKindLabel({ task: { record: 1 } }), "助手事项");
  assert.equal(sessionKindLabel({ chat: { assistant: "matrix" } }), "助手对话");
  assert.equal(sessionKindLabel({ scheduled: { id: 1 } }), "定时");
  assert.equal(sessionKindLabel({ spawned: true }), "子会话");
  assert.equal(sessionKindLabel({ forkedFrom: "x" }), "分支");
  assert.equal(workdirShortName("X:\\Obsidian\\repos\\Archi_Assistant\\"), "Archi_Assistant");

  const now = new Date("2026-12-31T15:00:00+08:00").getTime();
  const yesterday = now - 30 * 3600 * 1000;
  const data = buildSessionOverviewData([
    {
      sessionKey: "s-run", title: "任务一", runState: "running", updatedAt: now - 1000, createdAt: now - 60000, sentAt: now - 30000,
      task: { assistant: "ai-dev", dispatcher: "ai-matrix", record: 1926, origin: { room: "r1", seq: 1900 } },
      workdir: "X:\\Obsidian\\repos\\mira", branch: "main", numTurns: 4, model: "kimi/k3", preview: "最近回复内容",
      failed: { at: now - 900, error: "404 Not Found: 模型不可用" }, people: { creator: { userId: "u1", label: "张三" } },
    },
    {
      sessionKey: "s-old", title: "昨天任务", runState: "completed", updatedAt: yesterday, createdAt: yesterday, numTurns: 2, archived: true,
    },
  ], { unreadKeys: ["s-run"], costMap: { "s-run": priced }, now });
  assert.equal(data.sessionMeta["s-run"].unread, true);
  assert.equal(data.sessionMeta["s-run"].kindLabel, "助手事项");
  assert.equal(data.sessionMeta["s-run"].workdirShort, "mira");
  assert.equal(data.sessionMeta["s-run"].failureText, "404 Not Found: 模型不可用");
  assert.equal(data.sessionMeta["s-run"].failedAt, now - 900);
  assert.equal(data.sessionMeta["s-run"].hasFailure, true);
  assert.equal(data.sessionMeta["s-old"].archived, true);
  const intData = buildSessionOverviewData([
    { sessionKey: "s-int", title: "用户中断", runState: "incomplete", updatedAt: now - 500, createdAt: now - 10000 },
    { sessionKey: "s-fail", title: "真实失败", runState: "incomplete", updatedAt: now - 400, createdAt: now - 10000, failed: { at: now - 400, error: "boom" } },
  ], { now });
  assert.equal(intData.sessionMeta["s-int"].hasFailure, false, "incomplete without failed object has hasFailure=false");
  assert.equal(intData.sessionMeta["s-fail"].hasFailure, true, "failed object present has hasFailure=true");
  assert.deepEqual(data.todaySessions.map((r) => r.sessionKey), ["s-run"]);
  assert.equal(data.todaySessions[0].botKey, "dev");
  assert.equal(data.costsBySession["s-run"].usdText, "1.25 额度");
}

async function testWriteSessionActionsOverSocket() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mira-ws-actions-"));
  const origWs = globalThis.WebSocket;
  try {
    const home = path.join(tmp, ".mirasim");
    await fs.mkdir(path.join(home, "run"), { recursive: true });
    await fs.writeFile(path.join(home, "run", "local-4970.token"), "tok\n");
    let failMarkVerify = false;
    let failArchiveVerify = false;
    class FakeWS {
      constructor() { this.handlers = {}; this._marked = false; this._archived = false; queueMicrotask(() => this.emit("open", {})); }
      addEventListener(type, cb) { (this.handlers[type] ||= []).push(cb); }
      emit(type, payload) { for (const cb of this.handlers[type] || []) cb(payload); }
      send(raw) {
        const f = JSON.parse(raw);
        if (f.type === "setSessionMark") this._marked = f.unread;
        if (f.type === "setSessionArchived") this._archived = f.archived;
        if (f.type === "watchSessionMarks" && f.on === true) {
          const marks = (!failMarkVerify && this._marked) ? { "sess-1": { at: 123 } } : {};
          queueMicrotask(() => this.emit("message", { data: JSON.stringify({ type: "sessionMarks", marks }) }));
        }
        if (f.type === "getSessionRow") {
          const archived = failArchiveVerify ? !this._archived : this._archived;
          queueMicrotask(() => this.emit("message", { data: JSON.stringify({ type: "sessionRow", reqId: f.reqId, row: { sessionKey: f.sessionKey, archived } }) }));
        }
      }
      close() {}
    }
    globalThis.WebSocket = FakeWS;
    const cli = { env: { MIRASIM_HOME: home } };
    const marked = await markSessionUnread(cli, 4970, { sessionKey: "sess-1", unread: true });
    assert.equal(marked.ok, true);
    assert.equal(marked.unread, true);

    const cleared = await markSessionUnread(cli, 4970, { sessionKey: "sess-1", unread: false });
    assert.equal(cleared.ok, true);
    assert.equal(cleared.unread, false);

    failMarkVerify = true;
    const badMark = await markSessionUnread(cli, 4970, { sessionKey: "sess-1", unread: true });
    assert.equal(badMark.ok, false);
    assert.equal(badMark.code, "not-verified");

    const archived = await archiveSession(cli, 4970, { sessionKey: "sess-1", archived: true });
    assert.equal(archived.ok, true);

    failArchiveVerify = true;
    const badArchive = await archiveSession(cli, 4970, { sessionKey: "sess-1", archived: true });
    assert.equal(badArchive.ok, false);
    assert.equal(badArchive.code, "not-verified");

    assert.equal(toolConcurrencyLane("mark_session"), "triage");
    assert.equal(toolConcurrencyLane("archive_session"), "triage");
  } finally {
    globalThis.WebSocket = origWs;
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

// integrate into readInboxBoard fake routes with traffic stats & unread file
await testCostAndOverviewHelpers();
await testWriteSessionActionsOverSocket();
await testLiveProgressSync();

async function testReopenRestorePinnedIds() {
  const acts = [];
  let failPinId = "";
  const { cli } = makeFakeCli({
    triageView: () => ({ type: "triageView", view: { pending: [] } }),
    triageAct: (body) => {
      acts.push(body.act);
      if (body.act.kind === "reopenMany") {
        return { type: "triageActed", ok: true, summary: "已恢复待处理", ids: ["tr_a", "tr_b"] };
      }
      if (body.act.kind === "pin" && body.act.id === failPinId) {
        return { type: "triageActed", ok: false, error: "io" };
      }
      return { type: "triageActed", ok: true, summary: "ok" };
    },
  });
  const reopened = await actInboxItem(cli, 4970, {
    action: "reopen_many",
    ids: ["tr_a", "tr_b", "tr_c"],
    restorePinnedIds: ["tr_b", "tr_c", "tr_other"],
  });
  assert.equal(reopened.ok, true);
  assert.equal(reopened.pinsRestored, 1);
  assert.equal(reopened.pinRestoreFailed, 0);
  const pinActs = acts.filter((a) => a.kind === "pin");
  assert.deepEqual(pinActs, [{ kind: "pin", id: "tr_b", pinned: true }], "只恢复重新打开成功 id 与 restorePinnedIds 的交集");

  failPinId = "tr_b";
  const partial = await actInboxItem(cli, 4970, {
    action: "reopen_many",
    ids: ["tr_a", "tr_b"],
    restorePinnedIds: ["tr_a", "tr_b"],
  });
  assert.equal(partial.ok, true);
  assert.equal(partial.pinsRestored, 1);
  assert.equal(partial.pinRestoreFailed, 1);
  assert.match(partial.message, /其中 1 条置顶未能恢复/);

  failPinId = "";
  const single = await actInboxItem(cli, 4970, {
    action: "reopen",
    id: "tr_a",
    restorePinnedIds: ["tr_a", "tr_zzz"],
  });
  assert.equal(single.ok, true);
  assert.equal(single.pinsRestored, 1);
  assert.equal(single.pinRestoreFailed, 0);
}

async function testSessionCostFailureBackoff() {
  resetSessionCostCacheForTests();
  const now = 1_800_000_000_000;
  let trafficCalls = 0;
  const routes = {
    sessions: [],
    triageView: () => ({ type: "triageView", view: { pending: [], counts: {} } }),
    chatDelegations: () => ({ type: "chatDelegationList", items: [] }),
    getTurnFacts: () => null,
    getTrafficStats: () => {
      trafficCalls += 1;
      throw new Error("traffic unavailable");
    },
  };
  try {
    const { cli } = makeFakeCli(routes);
    const first = await readInboxBoard(cli, 4970, { now });
    assert.equal(first.ok, true);
    assert.equal(trafficCalls, 1);
    await readInboxBoard(cli, 4970, { now: now + 10_000 });
    assert.equal(trafficCalls, 1, "失败后 30 秒退避期内不再调用 getTrafficStats");
    await readInboxBoard(cli, 4970, { now: now + 31_000 });
    assert.equal(trafficCalls, 2, "超过 30 秒退避后才重试");

    resetSessionCostCacheForTests();
    let successCalls = 0;
    const successCli = makeFakeCli({
      ...routes,
      getTrafficStats: () => {
        successCalls += 1;
        return {
          type: "trafficStats",
          stats: { breakdowns: { sessions: [{ key: "s-run", calls: 1, meteredCalls: 1, costUsd: 1, input: 10, output: 5 }] } },
        };
      },
    }).cli;
    await readInboxBoard(successCli, 4970, { now });
    assert.equal(successCalls, 1);
    await readInboxBoard(successCli, 4970, { now: now + 60_000 });
    assert.equal(successCalls, 1, "成功缓存 120 秒");
    await readInboxBoard(successCli, 4970, { now: now + 121_000 });
    assert.equal(successCalls, 2);
  } finally {
    resetSessionCostCacheForTests();
  }
}

await testReopenRestorePinnedIds();
await testSessionCostFailureBackoff();

console.log("bridge-inbox tests passed");
