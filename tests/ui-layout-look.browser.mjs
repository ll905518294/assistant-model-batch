import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runLayoutLookBrowserTest(page, { screenshotDir = "" } = {}) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  const now = Date.now();
  const snapshot = {
    ok: true,
    canEdit: true,
    snapshotId: "layout-look-test",
    pluginVersion: "0.9.17",
    pluginMode: "dev",
    assistants: [
      {
        id: "matrix", name: "Mira Bot", agent: "codex", model: "gpt-6.2-sol",
        effort: "high", runnable: true, credit: "account", uid: "ai-matrix",
      },
      {
        id: "developer-uvjoiv", name: "产品研发", agent: "codex", model: "group/mg-dgz",
        effort: "high", runnable: true, credit: "account", uid: "ai-developer-uvjoiv",
      },
      {
        id: "design-sr8rur", name: "设计", agent: "codex", model: "kimi/k3.2-flash",
        effort: "high", runnable: true, credit: "account", uid: "ai-design-sr8rur",
      },
      {
        id: "content-78v6q6", name: "内容运营", agent: "codex", model: "gpt-6.2-sol",
        effort: "high", runnable: true, credit: "account", uid: "ai-content-78v6q6",
      },
    ],
    agents: [{ id: "codex", label: "Codex" }],
    optionsByAgent: {
      codex: {
        models: [
          { id: "gpt-6.2-sol" },
          { id: "gpt-6.1-sol" },
          { id: "group/mg-dgz" },
          { id: "kimi/k3.2-flash" },
        ],
        routeByModel: {},
        effort: [{ id: "high", label: "high" }],
        effortByModel: {},
      },
    },
    sessions: [
      {
        sessionKey: "codex:matrix-run",
        botId: "matrix",
        botName: "Mira Bot",
        title: "检查较长的运行会话标题是否仍然美观",
        model: "gpt-6.1-sol",
        effort: "high",
        status: "running",
        updatedAt: now,
        lastActivityAt: now,
        dispatcher: "ai-matrix",
        executor: "ai-matrix",
        chatRoom: "room-test",
        chatSeq: 5,
      },
    ],
  };
  const live = [
    {
      key: "codex:matrix-run",
      title: "检查较长的运行会话标题是否仍然美观",
      status: "running",
      activity: "thinking",
      updatedAt: now,
      assistant: { id: "ai-matrix", name: "Mira Bot" },
    },
  ];
  const mock = `
    window.testState = {
      storage: { "assistant-model-batch.bot-scope.v1": { mode: "all" } },
      snapshot: ${JSON.stringify(snapshot)},
      live: ${JSON.stringify(live)},
      watchSessions: null,
      calls: [],
    };
    window.space = {
      me: async () => ({ id: "usr_test", role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: () => {},
      },
      ui: {
        title: () => {},
        toast: () => {},
        openSession: async () => {},
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => ({ sessions: window.testState.live }),
      },
      service: {
        call: async (service, tool, args) => {
          window.testState.calls.push({ service, tool, args });
          if (tool === "get_snapshot") return window.testState.snapshot;
          if (tool === "get_session_targets") {
            const targets = {};
            const flows = {};
            const models = {};
            for (const key of args.sessionKeys) {
              targets[key] = { room: "room-test", seq: 5 };
              flows[key] = null;
              models[key] = { model: "gpt-6.1-sol", effort: "high" };
            }
            return { ok: true, targets, flows, models };
          }
          if (tool === "get_session_items") return { ok: true, items: {} };
          if (tool === "get_attention") return { ok: true, items: [] };
          if (tool === "open_chat" || tool === "open_bot_chat") return { ok: true };
          throw new Error("Unexpected write: " + tool);
        },
      },
    };
  `;
  html = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", {
    frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id,
    html,
  });
  await page.evaluate(() => {
    const root = document.documentElement.style;
    for (const [name, value] of Object.entries({
      primary: "#3154a3",
      "primary-foreground": "#ffffff",
      background: "#ffffff",
      foreground: "#202124",
      card: "#ffffff",
      border: "#d4d8df",
      muted: "#eff1f5",
      "muted-foreground": "#555b66",
      ok: "#147a4b",
      warn: "#9a5c0b",
      bad: "#b43b3b",
      "font-sans": "sans-serif",
    })) {
      root.setProperty("--" + name, value);
    }
  });
  await page.waitForSelector('#bot-list .bot-card[data-bot-id="matrix"]', {
    timeout: 5000,
  });
  await page.waitForSelector('[data-bot-id="matrix"] .run-pill', { timeout: 5000 });
  await page.click("#edit-mode-toggle");
  await page.waitForSelector(".bot-line");

  const readLayout = () => page.evaluate(() => {
    const list = document.querySelector("#bot-list");
    const cards = [...list.querySelectorAll(".bot-card")];
    const style = getComputedStyle(list);
    const lefts = [...new Set(cards.map((card) =>
      Math.round(card.getBoundingClientRect().left)))];
    const rowTops = new Set(cards.map((card) =>
      Math.round(card.getBoundingClientRect().top)));
    return {
      columns: style.gridTemplateColumns.split(" ").filter(Boolean).length,
      lefts,
      rows: rowTops.size,
      cardWidths: cards.map((card) => Math.round(card.getBoundingClientRect().width)),
      listWidth: Math.round(list.getBoundingClientRect().width),
      pageWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      toggle: document.querySelector("#multi-column-toggle")?.getAttribute("aria-checked"),
    };
  });

  const wideDefault = await readLayout();
  assert.equal(wideDefault.toggle, "false");
  assert.equal(wideDefault.columns, 1, JSON.stringify(wideDefault));
  assert.equal(wideDefault.lefts.length, 1, JSON.stringify(wideDefault));
  assert.equal(wideDefault.pageWidth <= wideDefault.innerWidth + 1, true);
  assert.ok(wideDefault.cardWidths.every((width) =>
    Math.abs(width - wideDefault.listWidth) <= 2), JSON.stringify(wideDefault));
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/layout-wide-single.png` });
  }

  const runAlreadyOpen = await page.evaluate(() =>
    Boolean(document.querySelector('[data-bot-id="matrix"] .run-sessions')));
  if (!runAlreadyOpen) await page.click('[data-bot-id="matrix"] .run-pill');
  await page.waitForSelector('[data-bot-id="matrix"] .run-sessions', { timeout: 5000 });
  await page.evaluate(() => {
    window.__layoutCard = document.querySelector('[data-bot-id="matrix"]');
  });
  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#sync-settings-overlay:not([hidden])", { timeout: 5000 });
  const radius = await page.evaluate(() => {
    const pick = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const style = getComputedStyle(node);
      return {
        radius: style.borderRadius,
        borderWidth: style.borderTopWidth,
        height: Math.round(node.getBoundingClientRect().height),
      };
    };
    return {
      card: pick(".bot-card"),
      switch: pick("#multi-column-toggle"),
      version: pick("#header-version"),
      runModel: pick(".run-model"),
      open: pick(".run-open-btn"),
    };
  });
  assert.equal(radius.card.radius, "6px");
  assert.equal(radius.switch.radius, "6px");
  assert.equal(radius.version.radius, "2px");
  assert.equal(radius.version.borderWidth, "0px");
  assert.equal(radius.open.radius, "4px");

  await page.click("#multi-column-toggle");
  await page.waitForFunction(
    () => document.querySelectorAll("#bot-list .bot-card").length === 4
      && new Set([...document.querySelectorAll("#bot-list .bot-card")]
        .map((node) => Math.round(node.getBoundingClientRect().left))).size > 1,
    undefined,
    { timeout: 5000 },
  );
  const wideMulti = await readLayout();
  assert.equal(wideMulti.toggle, "true");
  assert.ok(wideMulti.columns >= 2, JSON.stringify(wideMulti));
  assert.ok(wideMulti.lefts.length >= 2, JSON.stringify(wideMulti));
  assert.deepEqual(
    await page.evaluate(() => window.testState.storage["assistant-model-batch.card-layout.v1"]),
    { version: 1, multiColumn: true },
  );
  const preserved = await page.evaluate(() => ({
    sameCard: document.querySelector('[data-bot-id="matrix"]') === window.__layoutCard,
    expanded: document.querySelector('[data-bot-id="matrix"]')?.classList.contains("expanded"),
    runPanel: Boolean(document.querySelector('[data-bot-id="matrix"] .run-sessions')),
  }));
  assert.deepEqual(preserved, { sameCard: true, expanded: true, runPanel: true });
  await page.click("#sync-settings-close");
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/layout-wide-multi.png` });
  }

  await page.cdp("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  const mobileMulti = await readLayout();
  assert.equal(mobileMulti.toggle, "true");
  assert.equal(mobileMulti.columns, 1, JSON.stringify(mobileMulti));
  assert.equal(mobileMulti.lefts.length, 1, JSON.stringify(mobileMulti));
  assert.ok(mobileMulti.pageWidth <= mobileMulti.innerWidth + 1, JSON.stringify(mobileMulti));

  await page.click('[data-bot-id="matrix"] .bot-name');
  await page.waitForSelector('[data-bot-id="matrix"] .card-quick', { timeout: 5000 });
  const mobileQuick = await page.evaluate(() => {
    const quick = document.querySelector('[data-bot-id="matrix"] .card-quick');
    const row = quick.querySelector(".card-quick-row");
    return {
      rowOverflow: row.scrollWidth - row.clientWidth,
      quickOverflow: quick.scrollWidth - quick.clientWidth,
      triggers: [...quick.querySelectorAll(".quick-trigger")].map((node) =>
        Math.round(node.getBoundingClientRect().height)),
      pageWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  assert.ok(mobileQuick.rowOverflow <= 1, JSON.stringify(mobileQuick));
  assert.ok(mobileQuick.quickOverflow <= 1, JSON.stringify(mobileQuick));
  assert.ok(mobileQuick.triggers.every((height) => height >= 24 && height <= 44),
    JSON.stringify(mobileQuick));
  assert.ok(mobileQuick.pageWidth <= mobileQuick.innerWidth + 1, JSON.stringify(mobileQuick));
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/layout-mobile-multi-single.png` });
  }

  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#sync-settings-overlay:not([hidden])", { timeout: 5000 });
  await page.click("#multi-column-toggle");
  await page.waitForFunction(
    () => document.querySelector("#multi-column-toggle")?.getAttribute("aria-checked") === "false",
    undefined,
    { timeout: 5000 },
  );
  await page.click("#sync-settings-close");
  const mobileSingle = await readLayout();
  assert.equal(mobileSingle.columns, 1, JSON.stringify(mobileSingle));
  assert.equal(mobileSingle.toggle, "false");
  assert.deepEqual(
    await page.evaluate(() => window.testState.storage["assistant-model-batch.card-layout.v1"]),
    { version: 1, multiColumn: false },
  );

  const toastLook = await page.evaluate(() => {
    const toast = document.createElement("div");
    toast.id = "flow-toast-look";
    toast.className = "flow-toast show";
    toast.style.position = "fixed";
    toast.innerHTML = '<span class="flow-toast-route">Mira Bot → 产品研发</span>'
      + '<span class="flow-toast-title">检查较长的运行会话标题是否仍然美观</span>'
      + '<button class="flow-btn" type="button">任务话题 #1470</button>';
    document.body.append(toast);
    const button = toast.querySelector(".flow-btn");
    const toastStyle = getComputedStyle(toast);
    const buttonStyle = getComputedStyle(button);
    return {
      toastRadius: toastStyle.borderRadius,
      toastBorder: toastStyle.borderTopWidth,
      buttonRadius: buttonStyle.borderRadius,
      buttonBorder: buttonStyle.borderTopWidth,
      buttonHeight: Math.round(button.getBoundingClientRect().height),
      pageWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  assert.equal(toastLook.toastRadius, "6px");
  assert.equal(toastLook.toastBorder, "1px");
  assert.equal(toastLook.buttonRadius, "4px");
  assert.equal(toastLook.buttonBorder, "1px");
  assert.ok(toastLook.buttonHeight >= 20 && toastLook.buttonHeight <= 28,
    JSON.stringify(toastLook));
  assert.ok(toastLook.pageWidth <= toastLook.innerWidth + 1, JSON.stringify(toastLook));
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/look-mobile-toast.png` });
  }
  await page.evaluate(() => document.querySelector("#flow-toast-look")?.remove());
  await page.cdp("Emulation.clearDeviceMetricsOverride").catch(() => {});
  console.log("layout look browser test passed");
}
