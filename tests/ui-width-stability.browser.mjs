import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runWidthStabilityBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");

  const makeHtml = (botCount, initialStorage) => {
    const snapshot = {
      ok: true, canEdit: true, snapshotId: "ws-test", pluginVersion: "0.9.58", pluginMode: "local",
      supersededSessionKeys: [],
      assistants: Array.from({ length: botCount }, (_, i) => ({
        id: `b${i}`, name: i === 0 ? "产品研发Bot长名称示例" : `助手Bot${i + 1}`,
        agent: "kimi", model: "k3", effort: "high", runnable: true, disabled: false,
        credit: "account", uid: `ai-b${i}`, face: "star",
      })),
      agents: [{ id: "kimi", label: "Kimi" }],
      optionsByAgent: { kimi: { models: [{ id: "k3" }], effort: [{ id: "high" }], effortByModel: { k3: [{ id: "high" }] } } },
      sessions: [],
    };
    const live = [
      { key: "s0", title: "运行任务一标题", status: "running", activity: "thinking", updatedAt: Date.now() - 500, model: "k3", assistant: { id: "ai-b0", name: "产品研发Bot长名称示例" } },
      { key: "s1", title: "运行任务二标题", status: "running", activity: "command", updatedAt: Date.now() - 800, model: "k3", assistant: { id: "ai-b0", name: "产品研发Bot长名称示例" } },
    ];
    const items = [
      { id: "at0", whoUid: "ai-b0", title: "待办事项甲", oneLineSummary: "待办进展正文甲", sessionKey: "sa0", room: "r", seq: 11, bucket: "fyi", waitState: "fyi", isAction: false, actions: [{ id: "dismiss", label: "知道了", kind: "dismiss" }], updatedAt: Date.now() - 300 },
    ];
    const board = {
      ok: true, items, kept: [], recent: [], p0: null, counts: { action: 0, fyi: 1 },
      sessionMeta: {}, progressBySession: { s0: { doing: "正在读取文件并编写实现代码" } },
      sessionQueues: {}, badgesBySession: {}, tasksBySession: {}, costsBySession: {}, unreadKeys: [], todaySessions: [],
    };
    const mock = `
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => (${JSON.stringify(initialStorage)})[k] ?? null, set: async () => true, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, display: () => "panel", openSession: async () => {} },
        sessions: { watch: () => {}, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: ${JSON.stringify(live)} } }) },
        service: {
          call: async (s, t) => {
            if (t === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (t === "get_inbox_board") return structuredClone(${JSON.stringify(board)});
            if (t === "get_attention") return { ok: true, items: ${JSON.stringify(items)} };
            if (t === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (t === "get_session_items") return { ok: true, items: {} };
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const mount = async (botCount, height, initialStorage = {}, expandFirst = true) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 400, height, deviceScaleFactor: 1, mobile: false });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: makeHtml(botCount, initialStorage),
    });
    await page.waitForFunction((n) => document.querySelectorAll("#bot-list .bot-card").length >= n, botCount, { timeout: 10000 });
    if (expandFirst) {
      await page.evaluate(() => {
        const c = document.querySelector('.bot-card[data-bot-id="b0"]');
        if (c && !c.querySelector(".run-sessions")) c.querySelector(".run-pill")?.click();
        if (c && !c.querySelector(".attention-panel")) c.querySelector(".attention-pill")?.click();
      });
      await new Promise((r) => setTimeout(r, 120));
    }
    await new Promise((r) => setTimeout(r, 120));
  };

  const measure = () => page.evaluate(() => {
    const sa = document.querySelector(".scroll-area");
    const c0 = document.querySelector('.bot-card[data-bot-id="b0"]');
    return {
      paneH: document.querySelector(".bot-pane").getBoundingClientRect().height,
      saH: sa.getBoundingClientRect().height,
      sbW: sa.offsetWidth - sa.clientWidth,
      listH: document.querySelector("#bot-list").getBoundingClientRect().height,
      toolbarH: document.querySelector(".list-toolbar").getBoundingClientRect().height,
      headH: c0.querySelector(".bot-head").getBoundingClientRect().height,
      docSW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      expandedStill: c0.classList.contains("expanded") && !!c0.querySelector(".run-sessions"),
    };
  });

  // helper taking explicit viewport height
  const sweep = async (label, vh, { w0 = 280, w1 = 1120, step = 2, singleCol = true, expandedBefore = true } = {}) => {
    const up = new Map(), down = new Map();
    for (let w = w0; w <= w1; w += step) {
      await page.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: vh, deviceScaleFactor: 1, mobile: false });
      up.set(w, await measure());
    }
    for (let w = w1; w >= w0; w -= step) {
      await page.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: vh, deviceScaleFactor: 1, mobile: false });
      down.set(w, await measure());
    }
    const arr = [...up.values()];
    const range = (key) => Math.max(...arr.map((m) => m[key])) - Math.min(...arr.map((m) => m[key]));
    assert.ok(range("paneH") < 0.01, `${label}: 拖动宽度外层面板高度必须恒定，实际波动 ${range("paneH")}`);
    assert.ok(range("saH") < 1.5, `${label}: 滚动区高度不得有明显跳变（亚像素取整容差 1.5px），波动 ${range("saH")}`);
    assert.equal(range("sbW"), 0, `${label}: 滚动条槽宽不得出现/消失抖动，波动 ${range("sbW")}`);
    assert.ok(range("toolbarH") < 0.01, `${label}: 工具行高度不得随拖宽跳变，波动 ${range("toolbarH")}`);
    let hyst = 0, maxListH = 0;
    for (const [w, u] of up) {
      const d = down.get(w);
      if (Math.abs(u.listH - d.listH) > 0.5 || Math.abs(u.paneH - d.paneH) > 0.01 || u.sbW !== d.sbW) hyst++;
      if (u.docSW > u.innerW + 1) maxListH = Math.max(maxListH, u.docSW - u.innerW);
    }
    assert.equal(hyst, 0, `${label}: 正扫与反扫不得出现滞回高度不一致`);
    assert.ok(maxListH <= 1, `${label}: 窄宽下不得横向溢出 ${maxListH}`);
    if (singleCol) {
      assert.ok(range("headH") < 0.5, `${label}: 纯净模式卡头不得折行跳高，波动 ${range("headH")}`);
      assert.ok(range("listH") < 0.5, `${label}: 单列详细列表总高在拖宽时保持稳定，波动 ${range("listH")}`);
    }
    if (expandedBefore) {
      assert.ok(up.get(w0).expandedStill && down.get(w0).expandedStill, `${label}: 扫宽前后展开状态保持不变`);
    }
  };

  // 1) 单列详细 + 展开卡片：常规全段扫宽
  await mount(7, 820);
  await sweep("纯净详细单列 7 Bot", 820);

  // 2) 滚动条临界出现/消失场景（修复前这组在 521px 有 +16px 高度反跳与槽宽切换）
  for (const [bots, vh] of [[8, 560], [9, 600], [6, 520]]) {
    await mount(bots, vh);
    await sweep(`滚动条临界 bots=${bots} vh=${vh}`, vh, { w0: 300, w1: 900, step: 2 });
  }

  // 3) 1px 步进细扫跨 340/380/420/430/520 所有窄屏媒体断点（含 ±4px 全覆盖）
  for (const center of [340, 380, 420, 430, 520]) {
    await mount(7, 700);
    for (let w = center - 6; w <= center + 6; w += 1) {
      await page.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: 700, deviceScaleFactor: 1, mobile: false });
      const m = await measure();
      if (w === center - 6) globalThis.__ref = m;
      const ref = globalThis.__ref;
      assert.ok(Math.abs(m.paneH - ref.paneH) < 0.01 && Math.abs(m.listH - ref.listH) < 0.5 && m.sbW === ref.sbW,
        `1px 细扫跨断点 ${center}px 处宽度 ${w} 高度须恒定: pane ${m.paneH}/${ref.paneH} list ${m.listH}/${ref.listH} sb ${m.sbW}/${ref.sbW}`);
    }
  }

  // 4) 固定宽度连续 rAF 采样 12 帧：不得有原地高度/滚动条振荡
  await mount(8, 560);
  for (const w of [340, 420, 430, 519, 520, 521, 522]) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: 560, deviceScaleFactor: 1, mobile: false });
    const distinct = await page.evaluate(async () => {
      const out = [];
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const sa = document.querySelector(".scroll-area");
        out.push(`${sa.offsetWidth - sa.clientWidth}|${document.querySelector("#bot-list").getBoundingClientRect().height.toFixed(2)}|${document.querySelector(".bot-pane").getBoundingClientRect().height.toFixed(2)}`);
      }
      return [...new Set(out)];
    });
    assert.equal(distinct.length, 1, `固定宽度 ${w}px 下 10 帧采样不得有抖动: ${JSON.stringify(distinct)}`);
  }

  // 5) 编辑模式全段扫宽 paneH 恒定（修复前跨 521px 跳 6px）
  await mount(6, 760, {}, false);
  await page.click("#edit-mode-toggle");
  await new Promise((r) => setTimeout(r, 150));
  await sweep("编辑模式扫宽", 760, { singleCol: false, expandedBefore: false });

  // 6) 精简模式扫宽 paneH 与槽宽恒定
  await mount(7, 820, { "assistant-model-batch.display-density.v1": { density: "compact", version: 1 } });
  await sweep("精简模式扫宽", 820, { singleCol: false, expandedBefore: false });

  // 7) 多列开启扫宽跨 @container 分栏点：外层 paneH 与滚动槽宽恒定、无滞回、变宽时列表只降不反跳
  await mount(10, 760, { "assistant-model-batch.card-layout.v1": { multiColumn: true, version: 1 } });
  assert.equal(await page.evaluate(() => document.querySelector("#bot-list").classList.contains("multi-column")), true, "多列模式已开启");
  const prevBefore = new Map();
  let lastW = 280, lastH = null, nonMono = 0;
  for (let w = 280; w <= 1180; w += 2) {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: w, height: 760, deviceScaleFactor: 1, mobile: false });
    const m = await measure();
    prevBefore.set(w, m);
    if (lastH !== null && m.listH > lastH + 1) nonMono += 1;
    lastW = w; lastH = m.listH;
  }
  const multiArr = [...prevBefore.values()];
  assert.ok(Math.max(...multiArr.map((m) => m.paneH)) - Math.min(...multiArr.map((m) => m.paneH)) < 0.01, "多列分栏切换时外层 paneH 仍恒定");
  assert.equal(Math.max(...multiArr.map((m) => m.sbW)) - Math.min(...multiArr.map((m) => m.sbW)), 0, "多列分栏切换时滚动槽宽仍恒定");
  assert.equal(nonMono, 0, "多列下变宽时列表高度只会下降或不变，不应突然反跳增高");

  // 8) 右边缘对齐：顶栏、筛选工具栏、列表与卡片右框一致；左边缘不动且一致（有/无滚动条、桌面细指针与手机 overlay）
  const rightAlignment = async (label, width, mobile) => {
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 700, deviceScaleFactor: 1, mobile });
    await page.waitForFunction(() => {
      const sa = document.querySelector(".bot-pane .scroll-area");
      const toolbar = document.querySelector(".list-toolbar");
      const card = document.querySelector("#bot-list .bot-card");
      if (!sa || !toolbar || !card) return false;
      const tr = toolbar.getBoundingClientRect().right;
      const cr = card.getBoundingClientRect().right;
      return Math.abs(tr - cr) <= 1;
    }, undefined, { timeout: 3000 });
    return page.evaluate(() => {
      const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, r: b.right }; };
      const sa = document.querySelector(".bot-pane .scroll-area");
      return {
        headR: r(".bot-pane > .pane-head").r,
        toolbarR: r(".bot-pane > .list-toolbar").r,
        listR: r("#bot-list").r,
        cardR: r("#bot-list .bot-card").r,
        headL: r(".bot-pane > .pane-head").l,
        toolbarL: r(".bot-pane > .list-toolbar").l,
        cardL: r("#bot-list .bot-card").l,
        sbW: sa.offsetWidth - sa.clientWidth,
        padRight: parseFloat(getComputedStyle(sa).paddingRight),
      };
    });
  };
  for (const [bots, label] of [[2, "无溢出少卡片"], [10, "有滚动条多卡片"]]) {
    await mount(bots, 700);
    for (const w of [340, 360, 420, 520, 900]) {
      const m = await rightAlignment(label, w, false);
      const rights = [m.headR, m.toolbarR, m.listR, m.cardR];
      const lefts = [m.headL, m.toolbarL, m.cardL];
      assert.ok(Math.max(...rights) - Math.min(...rights) <= 1, `${label} ${w}px 各右边缘须对齐（≤1px）: ${JSON.stringify(m)}`);
      assert.ok(Math.max(...lefts) - Math.min(...lefts) <= 1, `${label} ${w}px 左边缘保持对齐（≤1px）: ${JSON.stringify(lefts)}`);
      assert.equal(m.padRight, 0, "滚动区右内边距为 0");
    }
  }
  for (const w of [360, 420]) {
    await mount(2, 700);
    const m = await rightAlignment(`mobile-overlay-${w}`, w, true);
    assert.ok(Math.max(m.headR, m.toolbarR, m.listR, m.cardR) - Math.min(m.headR, m.toolbarR, m.listR, m.cardR) <= 1, `手机 overlay ${w}px 右边缘对齐: ${JSON.stringify(m)}`);
    assert.ok(Math.max(m.headL, m.toolbarL, m.cardL) - Math.min(m.headL, m.toolbarL, m.cardL) <= 1, "手机 overlay 左边缘对齐");
  }
  // 固定宽度下滚动条出现/消失：卡片右边缘不跳动
  await mount(2, 700);
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 420, height: 700, deviceScaleFactor: 1, mobile: false });
  const mFew = await rightAlignment("fixed-few", 420, false);
  await mount(10, 700);
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 420, height: 700, deviceScaleFactor: 1, mobile: false });
  const mMany = await rightAlignment("fixed-many", 420, false);
  assert.ok(Math.abs(mMany.cardR - mFew.cardR) <= 1, `滚动条出现/消失卡片右边缘不跳: ${mFew.cardR} vs ${mMany.cardR}`);

  // 实拍一张拖宽中段展开卡片的稳定画面
  await mount(7, 820);
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 820, deviceScaleFactor: 1, mobile: false });
  await page.evaluate(() => document.querySelector('.bot-card[data-bot-id="b0"] .run-pill')?.click());
  await new Promise((r) => setTimeout(r, 120));
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "width-stability-390.png") });
  }
}
