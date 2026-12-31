import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runReplyAndExpandBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const pluginVersion = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8")).version;
  const now = Date.now();
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "re-snap", pluginVersion, pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "dev", uid: "ai-dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "star" },
      { id: "other", uid: "ai-other", name: "内容运营", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", face: "heart" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }] } },
    sessions: [],
  };
  const live = [
    { key: "s-mfyi", sessionKey: "s-mfyi", botId: "dev", title: "合并知会任务：待你看但需就地回复", status: "running", activity: "thinking", updatedAt: now - 1000, model: "m1", taskRecord: 2001, chatRoom: "room-m", chatSeq: 51, assistant: { id: "ai-dev", name: "产品研发" } },
    { key: "s-oth", sessionKey: "s-oth", botId: "other", title: "内容运营运行任务", status: "running", activity: "thinking", updatedAt: now - 1500, model: "m1", taskRecord: 2002, chatRoom: "room-o", chatSeq: 61, assistant: { id: "ai-other", name: "内容运营" } },
  ];
  const board = {
    ok: true,
    items: [
      { id: "m-fyi", whoUid: "ai-dev", title: "合并知会事项（非等你回复）", oneLineSummary: "进展摘要", sessionKey: "s-mfyi", room: "room-m", seq: 51, itemNo: 71, thread: 71, badge: { kind: "item", text: "T-71", no: 71 }, bucket: "fyi", waitState: "done", isAction: false, priority: 2, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: now - 500 },
    ],
    kept: [], recent: [], p0: null, counts: { action: 0, fyi: 1 },
    sessionMeta: { "s-mfyi": { model: "m1", room: "room-m", turns: 37, preview: "最近回复摘要" }, "s-oth": { model: "m1", room: "room-o", turns: 5 } },
    badgesBySession: {
      "s-mfyi": { kind: "item", text: "T-71", no: 71, room: "room-m", seq: 9101 },
      "s-oth": { kind: "item", text: "T-72", no: 72, room: "room-o", seq: 9202 },
    },
    progressBySession: { "s-mfyi": { doing: "正在检查高度跳动", state: "running" }, "s-oth": { doing: "正在写文案", state: "running" } },
    sessionQueues: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = (display) => `
    <script>
      document.documentElement.dataset.display = ${JSON.stringify(display)};
      window.testState = {
        storage: { "assistant-model-batch.run-auto-expand.v1": { enabled: false, version: 1 }, "assistant-model-batch.attention-auto-expand.v1": { enabled: false, version: 1 } },
        display: ${JSON.stringify(display)}, live: ${JSON.stringify(live)}, board: ${JSON.stringify(board)},
        replyCalls: [], chatCalls: [], watchCb: null,
      };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, display: () => window.testState.display, openSession: async () => {} },
        sessions: { watch: (cb) => { window.testState.watchCb = cb; }, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: structuredClone(window.testState.live) } }) },
        service: {
          call: async (svc, tool, args) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(window.testState.board);
            if (tool === "get_attention") return { ok: true, items: structuredClone(window.testState.board.items) };
            if (tool === "get_session_targets") return { ok: true, targets: { "s-mfyi": { room: "room-m", seq: 51 }, "s-oth": { room: "room-o", seq: 61 } }, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            if (tool === "reply_attention") {
              window.testState.replyCalls.push(structuredClone(args));
              window.testState.board.items = window.testState.board.items.filter((it) => it.id !== args.id);
              window.testState.board.counts.fyi = 0;
              return { ok: true, structuredContent: { ok: true, summary: "已回复" }, content: [{ type: "text", text: '{"ok":true}' }] };
            }
            if (tool === "open_bot_chat") {
              window.testState.chatCalls.push(structuredClone(args));
              return { ok: true };
            }
            return { ok: true };
          },
        },
      };
    </script>`;

  const setViewport = async (width, coarse) => {
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 950, deviceScaleFactor: 1, mobile: width < 600 });
    await new Promise((r) => setTimeout(r, 100));
  };

  const mount = async (display) => {
    await page.goto("about:blank");
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: html.replace("<script>", `${buildHtml(display)}<script>`),
    });
    await page.waitForFunction(() => document.querySelectorAll(".bot-card").length >= 2 && !!document.querySelector('.bot-card[data-bot-id="dev"] .run-pill'), undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 200));
  };

  const rawClick = async (x, y, clickCount = 1) => {
    await page.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount });
    await page.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount });
  };
  const doubleClickAt = async (x, y) => {
    await rawClick(x, y, 1);
    await new Promise((r) => setTimeout(r, 40));
    await rawClick(x, y, 2);
  };

  // ═══ Part A：#2282 就地回复框完整链路（桌面 + 手机 360 触屏/细指针 + 精简模式 + 发送） ═══
  for (const [width, coarse] of [[1280, false], [360, true], [360, false]]) {
    await setViewport(width, coarse);
    await mount(width < 600 ? "phone" : "panel");

    // 确认 dev 运行面板展开（run pill 切换）
    const devRunOpen = await page.evaluate(() => !!document.querySelector('.bot-card[data-bot-id="dev"] .run-sessions'));
    if (!devRunOpen) await page.click('.bot-card[data-bot-id="dev"] .run-pill');
    await page.waitForFunction(() => !!document.querySelector('.run-sessions-row[data-session-key="s-mfyi"].merged-state-row'), undefined, { timeout: 5000 });

    // 初始为「待你看」合并行：默认回复框关闭
    assert.equal(await page.evaluate(() => document.querySelectorAll('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input').length), 0);

    // 展开详情卡 → 点「就地回复这条事项」
    await page.click('.run-sessions-row[data-session-key="s-mfyi"] .detail-toggle');
    await page.waitForSelector('.run-sessions-row[data-session-key="s-mfyi"] .detail-inline-reply-btn', { timeout: 5000 });
    assert.equal(await page.evaluate(() => document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .detail-inline-reply-btn')?.textContent), "就地回复这条事项");

    await page.click('.run-sessions-row[data-session-key="s-mfyi"] .detail-inline-reply-btn');
    await page.waitForFunction(() => {
      const inp = document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input');
      return Boolean(inp && inp.getBoundingClientRect().height > 0);
    }, undefined, { timeout: 5000 });

    const openState = await page.evaluate(() => {
      const row = document.querySelector('.run-sessions-row[data-session-key="s-mfyi"]');
      const inp = row.querySelector('.attention-reply-input');
      const btn = row.querySelector('.detail-inline-reply-btn');
      return {
        btnText: btn.textContent,
        identityHint: row.querySelector(".reply-identity-hint")?.textContent || "",
        hintBeforeLine: Boolean(row.querySelector(".reply-identity-hint") && row.querySelector(".reply-identity-hint").nextElementSibling?.classList.contains("attention-reply-line")),
        sendTitle: row.querySelector(".attention-reply-line .attention-btn.primary")?.title || "",
        inputH: inp.getBoundingClientRect().height,
        inputDisplay: getComputedStyle(inp).display,
        handleDisplay: getComputedStyle(row.querySelector('.merged-reply-handle')).display,
        focused: document.activeElement === inp,
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
      };
    });
    assert.equal(openState.btnText, "收起回复框", `${width}px 打开后按钮文案应为收起回复框`);
    assert.ok(openState.identityHint.includes("以你的身份回复到") && openState.identityHint.includes("room-m"), `回复框上方身份与目标提示: ${openState.identityHint}`);
    assert.equal(openState.hintBeforeLine, true, "身份与目标提示位于输入框与发送按钮之前");
    assert.ok(openState.sendTitle.includes("以你的身份") && openState.sendTitle.includes("room-m"));
    assert.ok(openState.inputH > 15 && openState.inputDisplay !== "none" && openState.handleDisplay !== "none", `输入框真实可见: ${JSON.stringify(openState)}`);
    assert.equal(openState.focused, true, "点开就地回复后输入框自动获得焦点");
    assert.ok(openState.sw <= openState.iw + 1, `${width}px 展开回复框无横向溢出`);

    // 输入草稿后轮询原位更新不丢草稿、不销毁节点
    await page.evaluate(() => {
      const row = document.querySelector('.run-sessions-row[data-session-key="s-mfyi"]');
      const inp = row.querySelector('.attention-reply-input');
      window.__replyInputNode = inp;
      inp.value = "已经实测，按新方案继续推进";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      window.testState.watchCb?.(structuredClone(window.testState.live));
    });
    await new Promise((r) => setTimeout(r, 250));
    const afterPoll = await page.evaluate(() => ({
      sameNode: document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input') === window.__replyInputNode,
      val: document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input')?.value,
      focused: document.activeElement === document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input'),
    }));
    assert.equal(afterPoll.sameNode, true, "轮询刷新不得销毁合并回复输入框节点");
    assert.equal(afterPoll.val, "已经实测，按新方案继续推进");
    assert.equal(afterPoll.focused, true, "轮询刷新后焦点保持在回复输入框");

    if (screenshotDir) {
      await mkdir(screenshotDir, { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, `inline-reply-open-${width}-${coarse ? "coarse" : "fine"}.png`) });
    }

    // 收起 → 再次展开：草稿保留，可见性跟随按钮同步
    await page.click('.run-sessions-row[data-session-key="s-mfyi"] .detail-inline-reply-btn');
    await page.waitForFunction(() => document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .detail-inline-reply-btn')?.textContent === "就地回复这条事项");
    assert.equal(await page.evaluate(() => document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input')?.getBoundingClientRect().height || 0), 0);

    await page.click('.run-sessions-row[data-session-key="s-mfyi"] .detail-inline-reply-btn');
    await page.waitForFunction(() => (document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input')?.getBoundingClientRect().height || 0) > 15);
    assert.equal(await page.evaluate(() => document.querySelector('.run-sessions-row[data-session-key="s-mfyi"] .attention-reply-input').value), "已经实测，按新方案继续推进", "收起再展开草稿不丢");

    if (width === 360 && coarse) {
      // 精简模式：详情展开时回复框同样可见可输入
      await page.click("#sync-settings-toggle");
      await page.click("#density-compact-btn");
      await page.click("#sync-settings-close");
      await page.waitForFunction(() => document.body.classList.contains("density-compact"));
      await new Promise((r) => setTimeout(r, 150));
      const compactInfo = await page.evaluate(() => {
        const row = document.querySelector('.run-sessions-row[data-session-key="s-mfyi"]');
        const inp = row.querySelector('.attention-reply-input');
        return {
          detailOpen: row.classList.contains("detail-open"),
          handleDisplay: getComputedStyle(row.querySelector('.merged-reply-handle')).display,
          h: inp.getBoundingClientRect().height,
          sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        };
      });
      assert.equal(compactInfo.detailOpen, true);
      assert.notEqual(compactInfo.handleDisplay, "none", `精简模式展开详情时回复框不得被 display:none 隐藏: ${JSON.stringify(compactInfo)}`);
      assert.ok(compactInfo.h > 15, `精简模式输入框有实际高度: ${JSON.stringify(compactInfo)}`);
      assert.ok(compactInfo.sw <= compactInfo.iw + 1, "精简模式回复框展开无横向溢出");
      if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "inline-reply-compact-360.png") });
      await page.click("#sync-settings-toggle");
      await page.click("#density-detail-btn");
      await page.click("#sync-settings-close");
      await page.waitForFunction(() => !document.body.classList.contains("density-compact"));
    }

    // 点击发送 → 调 reply_attention 携带正确事项 ID 与文本
    await page.click('.run-sessions-row[data-session-key="s-mfyi"] .merged-reply-handle .attention-reply-line .attention-btn.primary');
    await page.waitForFunction(() => window.testState.replyCalls.length === 1, undefined, { timeout: 5000 });
    const rc = await page.evaluate(() => window.testState.replyCalls[0]);
    assert.equal(rc.id, "m-fyi");
    assert.equal(rc.text, "已经实测，按新方案继续推进");
  }

  // ═══ Part B：#2286 右侧展开零延时、扩大热区、双击不误切、快速连点/触屏 ═══
  for (const [width, coarse, label] of [[1280, false, "desktop"], [360, true, "mobile-360-coarse"], [360, false, "mobile-360-fine"]]) {
    await setViewport(width, coarse);
    await mount(width < 600 ? "phone" : "panel");
    // 收起 other 卡片运行面板作为初始状态
    const othOpen = () => page.evaluate(() => {
      const c = document.querySelector('.bot-card[data-bot-id="other"]');
      return c.classList.contains("expanded") && !!c.querySelector(".run-sessions");
    });
    if (await othOpen()) await page.click('.bot-card[data-bot-id="other"] .run-pill');
    await page.waitForFunction(() => !document.querySelector('.bot-card[data-bot-id="other"] .run-sessions'));

    const geo = await page.evaluate(() => {
      const head = document.querySelector('.bot-card[data-bot-id="other"] .bot-head');
      const t = head.querySelector(".bot-title").getBoundingClientRect();
      const n = head.querySelector(".bot-name").getBoundingClientRect();
      const r = head.querySelector(".bot-head-right").getBoundingClientRect();
      const mx = Math.round((t.right + r.left) / 2);
      const my = Math.round(t.top + t.height / 2);
      return {
        titleW: t.width, nameW: n.width, titleRightMinusName: t.right - n.right,
        gap: r.left - t.right, isHeadAtMid: document.elementFromPoint(mx, my) === head,
        mx, my,
      };
    });
    assert.ok(geo.titleRightMinusName <= 3, `${label} 左侧标题容器必须紧贴文字宽度，不吃右侧空白: ${JSON.stringify(geo)}`);
    assert.ok(geo.gap >= (width > 600 ? 150 : 40), `${label} 右侧展开空白热区显著加宽: ${JSON.stringify(geo)}`);
    assert.equal(geo.isHeadAtMid, true, `${label} 标题与右侧按钮间中点命中 .bot-head 展开热区`);

    const chatCount = () => page.evaluate(() => window.testState.chatCalls.length);

    // 同步零延时验证：同一 JS 回合 click 后面板已展开
    const syncFlipped = await page.evaluate(() => {
      const head = document.querySelector('.bot-card[data-bot-id="other"] .bot-head');
      const before = head.closest(".bot-card").classList.contains("expanded") && !!head.closest(".bot-card").querySelector(".run-sessions");
      const mid = (head.querySelector(".bot-title").getBoundingClientRect().right + head.querySelector(".bot-head-right").getBoundingClientRect().left) / 2;
      const y = head.getBoundingClientRect().top + 5;
      const target = document.elementFromPoint(mid, y) || head;
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: mid, clientY: y }));
      const card = head.closest(".bot-card");
      const after = card.classList.contains("expanded") && !!card.querySelector(".run-sessions");
      return { before, after };
    });
    assert.equal(syncFlipped.before, false);
    assert.equal(syncFlipped.after, true, `${label} 右侧空白单击必须同步立即展开（0ms 延时）`);
    assert.equal(await chatCount(), 0);

    // 再点一次立即收起
    await rawClick(geo.mx, geo.my, 1);
    assert.equal(await othOpen(), false, `${label} 第二次点击立即收起`);

    // 展开态下双击右侧空白：只开一次聊天且保持展开
    await rawClick(geo.mx, geo.my, 1);
    assert.equal(await othOpen(), true);
    let beforeChat = await chatCount();
    await doubleClickAt(geo.mx, geo.my);
    await page.waitForFunction((n) => window.testState.chatCalls.length >= n, beforeChat + 1, { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await othOpen(), true, `${label} 展开态双击空白不得收起面板`);
    assert.equal((await chatCount()), beforeChat + 1, `${label} 展开态双击空白只打开一次聊天`);

    // 收起态下双击右侧空白：只开一次聊天且保持收起
    await rawClick(geo.mx, geo.my, 1);
    assert.equal(await othOpen(), false);
    beforeChat = await chatCount();
    await doubleClickAt(geo.mx, geo.my);
    await page.waitForFunction((n) => window.testState.chatCalls.length >= n, beforeChat + 1, { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await othOpen(), false, `${label} 收起态双击空白不得展开面板`);
    assert.equal((await chatCount()), beforeChat + 1, `${label} 收起态双击空白只打开一次聊天`);

    // 触屏触摸（真实 touch 事件）在 coarse 模式下：单击立即切换、不触发双击逻辑
    if (coarse) {
      beforeChat = await chatCount();
      await page.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: geo.mx, y: geo.my }] });
      await page.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForFunction(() => {
        const c = document.querySelector('.bot-card[data-bot-id="other"]');
        return c.classList.contains("expanded") && !!c.querySelector(".run-sessions");
      }, undefined, { timeout: 1500 });
      assert.equal((await chatCount()), beforeChat, "触屏单击右侧空白只展开、不开聊天");
    }

    // 左侧标题文字单击仍立即打开聊天且不展开面板
    if (await othOpen()) await rawClick(geo.mx, geo.my, 1);
    assert.equal(await othOpen(), false);
    beforeChat = await chatCount();
    await page.click('.bot-card[data-bot-id="other"] .bot-title .bot-name');
    await page.waitForFunction((n) => window.testState.chatCalls.length >= n, beforeChat + 1, { timeout: 1500 });
    assert.equal(await othOpen(), false, `${label} 单击标题文字仍只开聊天不切面板`);
  }

  // 批量处理按钮上方身份与目标提示（编辑模式显示、纯净模式隐藏）
  await setViewport(1280, false);
  await mount("panel");
  await page.click("#edit-mode-toggle");
  await page.waitForFunction(() => document.body.classList.contains("edit-mode") || document.querySelector("#batch-apply-hint")?.hidden === false, undefined, { timeout: 5000 });
  const batchHintInfo = await page.evaluate(() => {
    const h = document.querySelector("#batch-apply-hint");
    return { hidden: h.hidden, display: getComputedStyle(h).display, h: h.getBoundingClientRect().height, text: h.textContent, posBeforeApply: Boolean(h.compareDocumentPosition(document.querySelector("#apply")) & Node.DOCUMENT_POSITION_FOLLOWING) };
  });
  assert.equal(batchHintInfo.hidden, false, "编辑模式批量提示可见");
  assert.notEqual(batchHintInfo.display, "none");
  assert.ok(batchHintInfo.h > 10);
  assert.ok(batchHintInfo.text.includes("以你的身份") && batchHintInfo.text.includes("目标"), `批量提示文案: ${batchHintInfo.text}`);
  assert.equal(batchHintInfo.posBeforeApply, true, "批量身份与目标提示位于应用按钮之前");
  await page.click("#view-mode-toggle");
  await page.waitForFunction(() => document.querySelector("#batch-apply-hint")?.hidden === true, undefined, { timeout: 5000 });
}
