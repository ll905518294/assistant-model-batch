import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function runPureModeBrowserTest(page, { screenshotDir = "" } = {}) {
  const html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const snapshot = {
    ok: true, canEdit: true, snapshotId: "pure-mode-snap", pluginVersion: "0.9.51", pluginMode: "local",
    supersededSessionKeys: [],
    assistants: [
      { id: "matrix", name: "Mira Bot", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-matrix", face: "mira" },
      { id: "dev", name: "产品研发", agent: "codex", model: "m1", effort: "high", runnable: true, credit: "account", uid: "ai-dev", face: "star" },
      { id: "off1", name: "停用甲助手", agent: "codex", model: "m1", effort: "high", runnable: false, disabled: true, credit: "account", uid: "ai-off1", face: "star" },
      { id: "off2", name: "停用乙助手", agent: "codex", model: "m1", effort: "high", runnable: false, disabled: true, credit: "account", uid: "ai-off2", face: "star" },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: { codex: { models: [{ id: "m1" }], routeByModel: { m1: "direct" }, effort: [{ id: "high", label: "high" }], effortByModel: { m1: [{ id: "high" }] } } },
    sessions: [],
  };
  const board = {
    ok: true, items: [], kept: [], recent: [], p0: null, counts: { action: 0, fyi: 0 },
    sessionMeta: {}, progressBySession: {}, sessionQueues: {}, badgesBySession: {}, tasksBySession: {},
    costsBySession: {}, unreadKeys: [], todaySessions: [],
  };

  const buildHtml = () => {
    const mock = `
      window.testState = { storage: {} };
      window.space = {
        me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
        storage: { get: async (k) => window.testState.storage[k] ?? null, set: async (k, v) => { window.testState.storage[k] = v; return true; }, watch: () => {} },
        ui: { title: () => {}, toast: () => {}, display: () => "panel", openSession: async () => {} },
        sessions: { watch: () => {}, avatar: async () => null, list: async () => ({ ok: true, data: { sessions: [] } }) },
        service: {
          call: async (svc, tool) => {
            if (tool === "get_snapshot") return structuredClone(${JSON.stringify(snapshot)});
            if (tool === "get_inbox_board") return structuredClone(${JSON.stringify(board)});
            if (tool === "get_attention") return { ok: true, items: [] };
            if (tool === "get_session_targets") return { ok: true, targets: {}, flows: {}, models: {} };
            if (tool === "get_session_items") return { ok: true, items: {} };
            return { ok: true };
          },
        },
      };
    `;
    return html.replace("<script>", `<script>${mock}</script><script>`);
  };

  const mount = async (width, coarse) => {
    await page.goto("about:blank");
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: coarse });
    await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: coarse ? "coarse" : "fine" }] });
    await page.cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await page.cdp("Page.setDocumentContent", {
      frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
      html: buildHtml(),
    });
    await page.waitForFunction(() => document.querySelectorAll("#bot-list .bot-card").length >= 1, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 200));
  };

  // 1) 纯净模式（默认）：按钮叫「纯净模式」，停用分组与卡片全部消失，连折叠入口文字都没有
  await mount(360, true);
  const pureInit = await page.evaluate(() => {
    const vb = document.querySelector("#view-mode-toggle");
    const db = document.querySelector("#disabled-bots");
    return {
      btnText: vb.textContent.trim(),
      btnPressed: vb.getAttribute("aria-pressed"),
      btnTitle: vb.title,
      dbHidden: db.hidden,
      dbDisplay: getComputedStyle(db).display,
      disabledCards: document.querySelectorAll(".bot-card.disabled").length,
      off1Card: !!document.querySelector('.bot-card[data-bot-id="off1"]'),
      bodyTextHasGroupLabel: document.body.innerText.includes("已停用 2 个 Bot"),
      activeCardIds: [...document.querySelectorAll("#bot-list .bot-card")].map((c) => c.dataset.botId),
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  });
  assert.equal(pureInit.btnText, "纯净模式");
  assert.equal(pureInit.btnPressed, "true");
  assert.ok(pureInit.btnTitle.includes("纯净模式") && pureInit.btnTitle.includes("隐藏已停用"), pureInit.btnTitle);
  assert.equal(pureInit.dbHidden, true);
  assert.equal(pureInit.dbDisplay, "none");
  assert.equal(pureInit.disabledCards, 0);
  assert.equal(pureInit.off1Card, false);
  assert.equal(pureInit.bodyTextHasGroupLabel, false);
  assert.deepEqual(pureInit.activeCardIds, ["matrix", "dev"]);
  assert.ok(pureInit.scrollW <= pureInit.innerW + 1, "360px 纯净模式无横向溢出");

  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, "pure-mode-mobile-360.png") });
  }

  // 2) 纯净模式搜索停用 Bot 名字也搜不出来
  await page.click("#search-toggle");
  await page.fill("#bot-search", "停用甲");
  await new Promise((r) => setTimeout(r, 200));
  const searchState = await page.evaluate(() => ({
    foundDisabled: document.querySelectorAll(".bot-card[data-bot-id='off1']").length,
    dbHidden: document.querySelector("#disabled-bots").hidden,
  }));
  assert.equal(searchState.foundDisabled, 0, "纯净模式搜索也不能显示已停用 Bot");
  assert.equal(searchState.dbHidden, true);

  // 3) 桌面切到编辑模式：恢复「已停用 N 个 Bot」分组与展开管理
  await mount(1280, false);
  await page.click("#edit-mode-toggle");
  await page.waitForFunction(() => {
    return document.querySelector("#edit-mode-toggle")?.getAttribute("aria-pressed") === "true"
      && !document.querySelector("#disabled-bots")?.hidden;
  }, undefined, { timeout: 5000 });
  const editState = await page.evaluate(() => ({
    viewPressed: document.querySelector("#view-mode-toggle").getAttribute("aria-pressed"),
    viewText: document.querySelector("#view-mode-toggle").textContent.trim(),
    label: document.querySelector("#disabled-toggle-label").textContent,
    dbDisplay: getComputedStyle(document.querySelector("#disabled-bots")).display,
  }));
  assert.equal(editState.viewPressed, "false");
  assert.equal(editState.viewText, "纯净模式", "编辑模式下按钮仍叫纯净模式（是切回它的标签）");
  assert.equal(editState.label, "已停用 2 个 Bot");
  assert.notEqual(editState.dbDisplay, "none");

  await page.click("#disabled-toggle");
  await page.waitForFunction(() => !document.querySelector("#disabled-bot-list").hidden && document.querySelectorAll("#disabled-bot-list .bot-card.disabled").length === 2);
  assert.ok(await page.evaluate(() => !!document.querySelector('#disabled-bot-list .bot-card[data-bot-id="off1"]')));

  // 4) 在停用分组展开状态下切回纯净模式：强制整块隐藏且 aria-expanded 收起
  await page.click("#view-mode-toggle");
  await page.waitForFunction(() => {
    return document.querySelector("#view-mode-toggle")?.getAttribute("aria-pressed") === "true"
      && document.querySelector("#disabled-bots")?.hidden === true;
  }, undefined, { timeout: 5000 });
  const backPure = await page.evaluate(() => ({
    btnText: document.querySelector("#view-mode-toggle").textContent.trim(),
    ariaExpanded: document.querySelector("#disabled-toggle").getAttribute("aria-expanded"),
    disabledCards: document.querySelectorAll(".bot-card.disabled").length,
    off1Card: !!document.querySelector('.bot-card[data-bot-id="off1"]'),
    bodyHasLabel: document.body.innerText.includes("已停用 2 个 Bot"),
  }));
  assert.equal(backPure.btnText, "纯净模式");
  assert.equal(backPure.ariaExpanded, "false");
  assert.equal(backPure.disabledCards, 0);
  assert.equal(backPure.off1Card, false);
  assert.equal(backPure.bodyHasLabel, false);

  // 5) 内置图文指南文案已同步「纯净模式」
  await page.click("#guide-toggle");
  await page.waitForFunction(() => !document.querySelector("#guide-overlay").hidden, undefined, { timeout: 5000 });
  const guideText = await page.evaluate(() => document.querySelector("#guide-overlay").textContent);
  assert.ok(guideText.includes("纯净模式") && guideText.includes("隐藏已停用"), "内置指南包含纯净模式与隐藏停用说明");
}
