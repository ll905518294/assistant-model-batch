import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ELECTRON_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Electron/34.0.0";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

export async function runDefectRegressionsBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const baseBots = [
    { id: "matrix", uid: "ai-matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, face: "mira" },
    { id: "dev", uid: "ai-dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, face: "star" },
    { id: "offbot", uid: "ai-offbot", name: "停用Bot", agent: "codex", model: "m1", effort: "high", disabled: true, runnable: true, face: "cat" },
  ];

  function fyiItem(id, whoUid, extra = {}) {
    return {
      id,
      whoUid,
      title: extra.title || `知会 ${id}`,
      oneLineSummary: extra.summary || "进展概要",
      sessionKey: extra.sessionKey || `s-${id}`,
      room: extra.room || "room-regress",
      seq: extra.seq || 500,
      bucket: "fyi",
      waitState: "done",
      priority: 2,
      isAction: false,
      pinned: extra.pinned === true,
      actions: [{ id: "dismiss", label: "知道了", kind: "dismiss", risk: "light" }],
      updatedAt: Date.now() - 2000,
    };
  }

  async function mount(opts = {}) {
    const snapshot = {
      ok: true,
      canEdit: true,
      snapshotId: `snap-${Math.random().toString(36).slice(2)}`,
      pluginVersion,
      pluginMode: "local",
      supersededSessionKeys: [],
      assistants: structuredClone(opts.bots || baseBots),
      agents: [{ id: "codex", label: "Codex" }],
      optionsByAgent: {
        codex: {
          models: [{ id: "m1" }, { id: "m2" }],
          effortByModel: { m1: [{ id: "high" }], m2: [{ id: "high" }] },
        },
      },
      sessions: opts.snapshotSessions || [],
    };
    const items = structuredClone(opts.items || []);
    const live = structuredClone(opts.live || []);
    const board = {
      ok: true,
      items: [],
      kept: [],
      recent: [],
      p0: null,
      counts: { action: 0, fyi: items.length },
      sessionMeta: opts.sessionMeta || {},
      tasksBySession: opts.tasksBySession || {},
      progressBySession: {},
      sessionQueues: {},
      badgesBySession: opts.badgesBySession || {},
      costsBySession: {},
      unreadKeys: [],
      todaySessions: [],
    };
    const mock = `
      ${opts.ua ? `Object.defineProperty(navigator, "userAgent", { value: ${JSON.stringify(opts.ua)}, configurable: true });` : ""}
      window.testState = {
        storage: {},
        storageSetCalls: [],
        items: ${JSON.stringify(items)},
        live: ${JSON.stringify(live)},
        display: ${JSON.stringify(opts.display ?? "panel")},
        failPinRemaining: ${Number(opts.failPinTimes || 0)},
        failSnoozeRemaining: ${Number(opts.failSnoozeTimes || 0)},
        dismissWasPinned: ${opts.dismissWasPinned ? "true" : "false"},
        failOpenChatMsg: ${JSON.stringify(opts.failOpenChatMsg || "")},
        actCalls: [],
        openChatCalls: [],
        openBotChatCalls: [],
        applyCalls: [],
        openSessionCalls: [],
        sessionsListCalls: 0,
        watchCb: null,
      };
      const clone = (v) => JSON.parse(JSON.stringify(v));
      const wrap = (obj) => ({ isError: false, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
      const errWrap = (obj) => ({ isError: true, structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: {
          get: async (k) => window.testState.storage[k] ?? null,
          set: async (k, v) => { window.testState.storage[k] = v; window.testState.storageSetCalls.push(k); return true; },
          watch: () => {},
        },
        ui: {
          title: () => {},
          toast: () => {},
          display: () => window.testState.display,
          openSession: async (key) => { window.testState.openSessionCalls.push(key); },
        },
        sessions: {
          watch: (cb) => { window.testState.watchCb = cb; },
          avatar: async () => null,
          list: async () => {
            window.testState.sessionsListCalls += 1;
            return { ok: true, data: { sessions: clone(window.testState.live) } };
          },
        },
        service: {
          call: async (svc, tool, args) => {
            const a = clone(args || {});
            if (tool === "get_snapshot") return wrap(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") {
              const b = ${JSON.stringify(board)};
              b.items = clone(window.testState.items);
              return wrap(b);
            }
            if (tool === "get_attention") return wrap({ ok: true, items: clone(window.testState.items) });
            if (tool === "get_session_targets") {
              const targets = {};
              for (const s of window.testState.live) {
                if (s.chatRoom && s.chatSeq) targets[s.sessionKey || s.key] = { room: s.chatRoom, seq: s.chatSeq };
              }
              return wrap({ ok: true, targets, flows: {}, models: {} });
            }
            if (tool === "get_session_items") return wrap({ ok: true, items: {} });
            if (tool === "apply_batch") {
              window.testState.applyCalls.push(a);
              return wrap(${JSON.stringify(opts.applyResult || { ok: true, applied: 0, sessionApplied: 0, sessionSkipped: 0 })});
            }
            if (tool === "open_chat") {
              window.testState.openChatCalls.push(a);
              if (window.testState.failOpenChatMsg) {
                return errWrap({ ok: false, code: "open_chat_failed", message: window.testState.failOpenChatMsg });
              }
              return wrap({ ok: true });
            }
            if (tool === "open_bot_chat") {
              window.testState.openBotChatCalls.push(a);
              return wrap({ ok: true });
            }
            if (tool === "act_inbox") {
              window.testState.actCalls.push({ tool, args: a });
              if (a.action === "pin" && window.testState.failPinRemaining > 0) {
                window.testState.failPinRemaining -= 1;
                return errWrap({ ok: false, code: "io", message: "模拟置顶写入失败" });
              }
              if (a.action === "snooze" && window.testState.failSnoozeRemaining > 0) {
                window.testState.failSnoozeRemaining -= 1;
                return errWrap({ ok: false, code: "io", message: "模拟延后写入失败" });
              }
              if (a.action === "pin") {
                const t = window.testState.items.find((x) => x.id === a.id);
                if (t) t.pinned = a.pinned !== false;
              } else if (a.action === "snooze") {
                window.testState.items = window.testState.items.filter((x) => x.id !== a.id);
              } else if (a.action === "ack_many") {
                const set = new Set(a.ids || []);
                window.testState.items = window.testState.items.filter((x) => !set.has(x.id));
                return wrap({ ok: true, ids: a.ids, message: "已收起知会" });
              }
              return wrap({ ok: true, message: "收件箱操作成功" });
            }
            if (tool === "act_attention" || tool === "reply_attention") {
              window.testState.actCalls.push({ tool, args: a });
              window.testState.items = window.testState.items.filter((x) => x.id !== a.id);
              return wrap({
                ok: true,
                message: tool === "reply_attention" ? "已回复" : "已知道了",
                ...(tool === "act_attention" && window.testState.dismissWasPinned ? { wasPinned: true, unpinned: true } : {}),
              });
            }
            return wrap({ ok: true });
          },
        },
      };
    `;
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: Boolean(opts.coarse) });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: opts.coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", {
      width: opts.width || 420,
      height: opts.height || 800,
      deviceScaleFactor: 1,
      mobile: Boolean(opts.mobile),
    });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: html.replace("<script>", `<script>${mock}</script><script>`),
    });
    await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length >= 2, undefined, { timeout: 15000 });
    await sleep(350);
  }

  // 1) P0-2: pin / snooze 失败后的「重试」重放原动作而不是 dismiss；成功后清掉错误行
  await mount({
    failPinTimes: 1,
    failSnoozeTimes: 1,
    items: [
      fyiItem("it-pin", "ai-dev", { seq: 501 }),
      fyiItem("it-sn", "ai-dev", { seq: 502 }),
    ],
  });
  await page.click('.attention-row[data-attention-id="it-pin"] [data-inbox-icon-act="pin"]');
  await page.waitForFunction(
    () => Boolean(document.querySelector('.attention-row[data-attention-id="it-pin"] .attention-retry-inline')),
    undefined,
    { timeout: 5000 },
  );
  await page.click('.attention-row[data-attention-id="it-pin"] .attention-retry-inline');
  await page.waitForFunction(() => {
    const btn = document.querySelector('.attention-row[data-attention-id="it-pin"] [data-inbox-icon-act="pin"]');
    return Boolean(btn && btn.classList.contains("active") && !document.querySelector('.attention-row[data-attention-id="it-pin"] .attention-error-text'));
  }, undefined, { timeout: 5000 });
  let calls = await page.evaluate(() => window.testState.actCalls);
  assert.equal(calls.filter((c) => c.tool === "act_attention").length, 0, "pin 失败后重试绝不能调 act_attention dismiss");
  assert.equal(calls.filter((c) => c.tool === "act_inbox" && c.args.action === "pin").length, 2, "重试重放了第二次 pin");

  await page.click('.attention-row[data-attention-id="it-sn"] [data-inbox-icon-act="snooze"]');
  await page.waitForFunction(() => Boolean(document.querySelector('.inbox-snooze-menu [data-snooze-preset="1h"]')), undefined, { timeout: 5000 });
  await page.click('.inbox-snooze-menu [data-snooze-preset="1h"]');
  await page.waitForFunction(
    () => Boolean(document.querySelector('.attention-row[data-attention-id="it-sn"] .attention-retry-inline')),
    undefined,
    { timeout: 5000 },
  );
  await page.click('.attention-row[data-attention-id="it-sn"] .attention-retry-inline');
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-attention-id="it-sn"]'), undefined, { timeout: 5000 });
  calls = await page.evaluate(() => window.testState.actCalls);
  const snoozeCalls = calls.filter((c) => c.tool === "act_inbox" && c.args.action === "snooze");
  assert.equal(snoozeCalls.length, 2, "延后失败后重试重放了第二次 snooze");
  assert.equal(snoozeCalls[1].args.preset, "1h", "重试保留原 snooze 参数");
  assert.equal(calls.filter((c) => c.tool === "act_attention").length, 0, "snooze 全流程没有误触发 dismiss");

  // 2) 原置顶事项 dismiss 成功后，8 秒撤销携带 restorePinnedIds
  await mount({ dismissWasPinned: true, items: [fyiItem("it-p", "ai-dev", { pinned: true })] });
  await page.click('.attention-row[data-attention-id="it-p"] .attention-inline-ack');
  await page.waitForFunction(() => Boolean(document.querySelector("#inbox-undo-bar .inbox-undo-btn")), undefined, { timeout: 5000 });
  await page.click("#inbox-undo-bar .inbox-undo-btn");
  await page.waitForFunction(
    () => window.testState.actCalls.some((c) => c.tool === "act_inbox" && c.args.action === "reopen"),
    undefined,
    { timeout: 5000 },
  );
  const reopenCall = await page.evaluate(() =>
    window.testState.actCalls.find((c) => c.tool === "act_inbox" && c.args.action === "reopen").args);
  assert.deepEqual(reopenCall.restorePinnedIds, ["it-p"], "撤销 dismiss 时通知桥接恢复置顶");

  // 3) P1-4: 纯净模式下「全部知道」只收可见 Bot 的知会，数量和实际发送一致
  await mount({
    items: [
      fyiItem("att-vis", "ai-dev", { sessionKey: "s-vis" }),
      fyiItem("att-hidden", "ai-offbot", { sessionKey: "s-hidden-off" }),
    ],
  });
  const ackBefore = await page.evaluate(() => ({
    aria: document.querySelector("#inbox-ack-all-btn").getAttribute("aria-label"),
    hiddenRow: Boolean(document.querySelector('.attention-row[data-attention-id="att-hidden"]')),
    visibleRow: Boolean(document.querySelector('.attention-row[data-attention-id="att-vis"]')),
  }));
  assert.equal(ackBefore.hiddenRow, false, "停用 Bot 的知会行不在纯净模式渲染");
  assert.equal(ackBefore.visibleRow, true);
  assert.ok(ackBefore.aria.includes("（1 条待你看）"), `按钮计数只算可见 Bot: ${ackBefore.aria}`);
  await page.click("#inbox-ack-all-btn");
  await page.waitForFunction(
    () => window.testState.actCalls.some((c) => c.tool === "act_inbox" && c.args.action === "ack_many"),
    undefined,
    { timeout: 5000 },
  );
  const ackArgs = await page.evaluate(() =>
    window.testState.actCalls.find((c) => c.tool === "act_inbox" && c.args.action === "ack_many").args);
  assert.deepEqual(ackArgs.ids, ["att-vis"], "ack_many 不夹带隐藏 Bot 的知会");

  // 4) P1-3: 底部提示条在编辑模式不遮挡「应用」按钮，不拦截热区；切回纯净模式恢复原底部位置
  await mount({ failPinTimes: 1, items: [fyiItem("it-toast", "ai-dev")] });
  await page.click("#edit-mode-toggle");
  await sleep(150);
  await page.click('.attention-row[data-attention-id="it-toast"] [data-inbox-icon-act="pin"]');
  await page.waitForFunction(() => Boolean(document.querySelector("#bottom-toast-stack .op-toast-item")), undefined, { timeout: 5000 });
  await sleep(200);
  const overlapEdit = await page.evaluate(() => {
    const apply = document.querySelector("#apply");
    const stack = document.querySelector("#bottom-toast-stack");
    const ar = apply.getBoundingClientRect();
    const sr = stack.getBoundingClientRect();
    const samples = [0.2, 0.5, 0.8].map((ratio) => {
      const hit = document.elementFromPoint(ar.left + ar.width * ratio, ar.top + ar.height / 2);
      return Boolean(hit && apply.contains(hit));
    });
    return {
      applyTop: ar.top,
      stackBottom: sr.bottom,
      overlapY: Math.max(0, Math.min(ar.bottom, sr.bottom) - Math.max(ar.top, sr.top)),
      samples,
      lift: document.documentElement.style.getPropertyValue("--bottom-toast-lift"),
    };
  });
  assert.equal(overlapEdit.overlapY, 0, `提示栈与「应用」纵向重叠应为 0: ${JSON.stringify(overlapEdit)}`);
  assert.ok(overlapEdit.stackBottom <= overlapEdit.applyTop - 2, "提示栈底边位于「应用」顶边之上");
  assert.ok(overlapEdit.samples.every(Boolean), `「应用」按钮多个横向采样点均命中按钮本身: ${JSON.stringify(overlapEdit)}`);
  assert.notEqual(overlapEdit.lift, "0px", "编辑模式计算了非 0 抬升变量");
  await page.click("#view-mode-toggle");
  await sleep(150);
  assert.equal(
    await page.evaluate(() => document.documentElement.style.getPropertyValue("--bottom-toast-lift")),
    "0px",
    "纯净模式恢复 0 抬升",
  );

  // 5) IME 守卫：回复 Enter（isComposing 与 229）、预设名 Enter、全局 Escape
  const askItem = {
    ...fyiItem("it-ask", "ai-dev", { seq: 603 }),
    bucket: "must_decide",
    waitState: "asking",
    isAction: true,
    priority: 1,
  };
  await mount({ items: [askItem] });
  await page.waitForFunction(
    () => Boolean(document.querySelector('.attention-row[data-attention-id="it-ask"] .attention-reply-input')),
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(() => {
    const input = document.querySelector('.attention-row[data-attention-id="it-ask"] .attention-reply-input');
    input.value = "先别发布";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true }));
    const ev229 = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(ev229, "keyCode", { value: 229 });
    input.dispatchEvent(ev229);
  });
  await sleep(150);
  assert.equal(
    await page.evaluate(() => window.testState.actCalls.filter((c) => c.tool === "reply_attention").length),
    0,
    "组词态与 keyCode 229 的 Enter 都不发送回复",
  );

  const presetSignal = () => page.evaluate(() => {
    const input = document.querySelector("#preset-name");
    return {
      cleared: input.value === "",
      cfgError: !document.querySelector("#error-box").hidden && document.querySelector("#error-body").textContent.includes("当前没有可保存的 Bot 模型配置"),
      presetWrites: window.testState.storageSetCalls.filter((k) => k.includes("preset")).length,
    };
  });
  await page.evaluate(() => { document.querySelector("#preset-name").value = "拼音中途"; });
  const pBefore = await presetSignal();
  await page.evaluate(() => {
    const nameInput = document.querySelector("#preset-name");
    nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true }));
    const ev229 = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(ev229, "keyCode", { value: 229 });
    nameInput.dispatchEvent(ev229);
  });
  await sleep(200);
  assert.deepEqual(await presetSignal(), pBefore, "预设名 IME Enter 不触发 savePreset（输入框未清空、无报错、无预设写入）");
  await page.evaluate(() => {
    const nameInput = document.querySelector("#preset-name");
    nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: false }));
  });
  await page.waitForFunction((before) => {
    const input = document.querySelector("#preset-name");
    const cleared = input.value === "";
    const cfgError = !document.querySelector("#error-box").hidden && document.querySelector("#error-body").textContent.includes("当前没有可保存的 Bot 模型配置");
    return cleared !== before.cleared || cfgError !== before.cfgError || window.testState.storageSetCalls.filter((k) => k.includes("preset")).length !== before.presetWrites;
  }, pBefore, { timeout: 3000 });

  await page.click("#sync-settings-toggle");
  await sleep(80);
  assert.equal(await page.evaluate(() => document.querySelector("#sync-settings-overlay").hidden), false);
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, isComposing: true }));
  });
  await sleep(80);
  assert.equal(
    await page.evaluate(() => document.querySelector("#sync-settings-overlay").hidden),
    false,
    "IME 组词 Escape 不关闭设置浮层",
  );
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  await sleep(80);
  assert.equal(await page.evaluate(() => document.querySelector("#sync-settings-overlay").hidden), true, "普通 Escape 正常关闭浮层");

  await page.evaluate(() => {
    const input = document.querySelector('.attention-row[data-attention-id="it-ask"] .attention-reply-input');
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: false }));
  });
  await page.waitForFunction(
    () => window.testState.actCalls.some((c) => c.tool === "reply_attention"),
    undefined,
    { timeout: 5000 },
  );

  // 6) Pass 2 配对：不回退裸 taskRecord，且房间不全时不合并
  const pairSessionItem = fyiItem("it-pass2", "ai-dev", { seq: 701, room: "room-a" });
  pairSessionItem.thread = 777;
  pairSessionItem.itemNo = 999;
  await mount({
    items: [pairSessionItem],
    live: [{ key: "s-rec", sessionKey: "s-rec", title: "同裸任务记录号会话", status: "running", updatedAt: Date.now(), botId: "dev", assistant: { id: "ai-dev", name: "产品研发" } }],
    sessionMeta: { "s-rec": { taskRecord: 777, room: "room-a", model: "m1" } },
    tasksBySession: { "s-rec": { room: "room-a" } },
  });
  assert.equal(
    await page.evaluate(() => document.querySelectorAll('.merged-state-row[data-merged-attention-id="it-pass2"]').length),
    0,
    "只有 taskRecord 撞号而没有 thread 时不得走 Pass2 合并",
  );
  // 有 thread 但缺少会话房间号也不合并
  await mount({
    items: [pairSessionItem],
    live: [{ key: "s-nr", sessionKey: "s-nr", title: "缺房间会话", status: "running", updatedAt: Date.now(), botId: "dev", assistant: { id: "ai-dev", name: "产品研发" } }],
    sessionMeta: { "s-nr": { model: "m1" } },
    tasksBySession: { "s-nr": { thread: 777 } },
  });
  assert.equal(
    await page.evaluate(() => document.querySelectorAll('.merged-state-row[data-merged-attention-id="it-pass2"]').length),
    0,
    "任一方缺少房间号时不做 Pass2 合并",
  );

  // 7) 路由提示：非 Electron 浏览器页传 desktop-client，Electron 桌面不传，Android UA 兜底 display=phone
  const runLive = [{ key: "s1", sessionKey: "s1", title: "任务话题", status: "running", updatedAt: Date.now(), botId: "dev", model: "m1", assistant: { id: "ai-dev", name: "产品研发" }, chatRoom: "room-nav", chatSeq: 321 }];
  const sessionMeta = { s1: { room: "room-nav", model: "m1" } };
  await mount({ ua: CHROME_UA, display: "tab", live: runLive, sessionMeta });
  await page.click('.run-sessions-row[data-session-key="s1"] .chat-action');
  await page.click('.bot-card[data-bot-id="dev"] .bot-title');
  await page.waitForFunction(
    () => window.testState.openChatCalls.length >= 1 && window.testState.openBotChatCalls.length >= 1,
    undefined,
    { timeout: 5000 },
  );
  let routes = await page.evaluate(() => ({ chat: window.testState.openChatCalls, bot: window.testState.openBotChatCalls }));
  assert.equal(routes.chat[0].shell, "desktop-client", "非 Electron 浏览器话题跳转带 desktop-client 壳");
  assert.equal(routes.bot[0].shell, "desktop-client", "非 Electron 浏览器打开 Bot 聊天也带 desktop-client 壳");

  await mount({
    ua: CHROME_UA,
    display: "panel",
    live: runLive,
    sessionMeta,
    failOpenChatMsg: "当前网页客户端未注册可跳转的桌面壳，已避免在电脑桌面弹窗。",
  });
  await page.click('.run-sessions-row[data-session-key="s1"] .chat-action');
  await page.waitForFunction(
    () => [...document.querySelectorAll(".op-toast-text")].some((el) => el.textContent.includes("已避免在电脑桌面弹窗")),
    undefined,
    { timeout: 5000 },
  );

  await mount({ ua: ELECTRON_UA, display: "panel", live: runLive, sessionMeta });
  await page.click('.run-sessions-row[data-session-key="s1"] .chat-action');
  await page.click('.bot-card[data-bot-id="dev"] .bot-title');
  await page.waitForFunction(
    () => window.testState.openChatCalls.length >= 1 && window.testState.openBotChatCalls.length >= 1,
    undefined,
    { timeout: 5000 },
  );
  routes = await page.evaluate(() => ({ chat: window.testState.openChatCalls, bot: window.testState.openBotChatCalls }));
  assert.equal("shell" in routes.chat[0], false, "Electron 桌面话题跳转不指定 shell（走原生桌面主窗口）");
  assert.equal("shell" in routes.bot[0], false, "Electron 桌面打开 Bot 聊天不指定 shell");

  await mount({ ua: ANDROID_UA, display: "panel", live: runLive, sessionMeta });
  await page.click('.run-sessions-row[data-session-key="s1"] .chat-action');
  await page.waitForFunction(() => window.testState.openChatCalls.length >= 1, undefined, { timeout: 5000 });
  const androidChat = await page.evaluate(() => window.testState.openChatCalls[0]);
  assert.equal(androidChat.display, "phone", "手机 UA 即使宿主 display 返回 panel 也按 phone 传参");
  assert.equal("shell" in androidChat && androidChat.shell === "desktop-client", false, "手机路径不强制 desktop-client 壳");

  // 8) sessions.watch 不绕过 2.5s 节流造成请求风暴
  await mount({ live: runLive });
  const watchDelta = await page.evaluate(async () => {
    const before = window.testState.sessionsListCalls;
    for (let i = 0; i < 15; i++) {
      window.testState.watchCb?.();
      await new Promise((r) => setTimeout(r, 15));
    }
    return window.testState.sessionsListCalls - before;
  });
  assert.equal(watchDelta, 0, "2.5 秒节流窗口内密集 watch 推送不再绕过限频重复拉取 sessions.list");

  // 9) 指针悬停在列表上时，运行提升只暂缓重排，指针离开后应用新顺序
  const boostBots = [
    { id: "b1", uid: "ai-b1", name: "甲Bot", agent: "codex", model: "m1", effort: "high", runnable: true },
    { id: "b2", uid: "ai-b2", name: "乙Bot", agent: "codex", model: "m1", effort: "high", runnable: true },
  ];
  await mount({
    width: 420,
    bots: boostBots,
    items: [],
    live: [],
  });
  const firstCardPoint = await page.evaluate(() => {
    const r = document.querySelector('.bot-card[data-bot-id="b1"]').getBoundingClientRect();
    return { x: Math.round(r.left + 60), y: Math.round(r.top + 12) };
  });
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: firstCardPoint.x, y: firstCardPoint.y });
  await sleep(50);
  assert.equal(await page.evaluate(() => Boolean(document.querySelector("#bot-list")?.matches(":hover"))), true);
  await page.evaluate(() => {
    window.testState.live = [{ key: "s-b2-run", sessionKey: "s-b2-run", title: "乙开始运行", status: "running", updatedAt: Date.now(), assistant: { id: "ai-b2", name: "乙Bot" } }];
    window.dispatchEvent(new Event("focus"));
  });
  await sleep(500);
  const orderWhileHover = await page.evaluate(() =>
    [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId));
  assert.deepEqual(orderWhileHover, ["b1", "b2"], "鼠标悬停列表期间卡片不重排瞬移（内容仍原位刷新）");

  const headerPoint = await page.evaluate(() => {
    const r = document.querySelector(".pane-head").getBoundingClientRect();
    return { x: Math.round(r.left + 10), y: Math.round(r.top + 5) };
  });
  await page.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: headerPoint.x, y: headerPoint.y });
  await page.waitForFunction(() => {
    const ids = [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId);
    return ids[0] === "b2" && ids[1] === "b1";
  }, undefined, { timeout: 5000 });

  // 10) P1-6 UI 结果展示：部分成功 + 异常失败 + 时间预算未写入，不夸大已保存数量，失败原因可读
  await mount({
    applyResult: {
      ok: false,
      code: "apply_failed",
      partial: true,
      applied: 1,
      results: [
        { id: "matrix", ok: true, model: "m2" },
        { id: "dev", ok: false, model: "m2", code: "save-failed", reason: "模拟第二次保存 WS 超时" },
        { id: "offbot", ok: false, model: "m2", code: "batch-time-budget", reason: "批量保存已达到时间预算上限，已停止剩余写入，请刷新后重试剩余项" },
      ],
      failure: { id: "dev", reason: "save-failed", problems: [{ field: "save", code: "cli", value: "模拟第二次保存 WS 超时" }] },
      message: "批量保存已达到时间预算上限，已停止剩余写入，请刷新后重试剩余项",
      stoppedEarly: true,
      timeBudgetExceeded: true,
      sessionsSkipped: 2,
    },
  });
  await page.click("#edit-mode-toggle");
  await sleep(120);
  await page.click("#select-all");
  await page.click("#model-trigger");
  await page.evaluate(() => {
    [...document.querySelectorAll("#model-menu .model-option")]
      .find((item) => item.textContent.includes("m2") && !item.textContent.includes("m20"))?.click();
  });
  await page.waitForFunction(() => !document.querySelector("#apply").disabled, undefined, { timeout: 5000 });
  await page.click("#apply");
  await page.waitForFunction(
    () => !document.querySelector("#result-box")?.hidden && window.testState.applyCalls.length >= 1,
    undefined,
    { timeout: 8000 },
  );
  const partialUi = await page.evaluate(() => ({
    title: document.querySelector("#result-title")?.textContent || "",
    body: document.querySelector("#result-body")?.textContent || "",
    listHidden: document.querySelector("#result-list")?.hidden,
    listText: document.querySelector("#result-list")?.textContent || "",
  }));
  assert.equal(partialUi.title, "部分保存后未全部完成");
  assert.ok(partialUi.body.includes("已成功保存 1 个 Bot"), `结果按真实成功数报告: ${partialUi.body}`);
  assert.ok(!partialUi.body.includes("已成功保存 2 个 Bot"), "未写入的 Bot 不计入已保存数");
  assert.ok(partialUi.body.includes("1 个 Bot 因时间预算未写入") && partialUi.body.includes("2 个会话未同步"), partialUi.body);
  assert.equal(partialUi.listHidden, false, "失败项列表展开");
  assert.ok(partialUi.listText.includes("模拟第二次保存 WS 超时"), `失败原因显示具体中文说明而非英文 code: ${partialUi.listText}`);

  if (screenshotDir) {
    const dir = screenshotDir;
    const { mkdir } = await import("node:fs/promises");
    const path = await import("node:path");
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, "defect-regressions.png") });
  }
}
