import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function runActionsBrowserTest(page, { reproduce = false } = {}) {
  let html = await readFile(new URL("../pro.mira/ui/app.html", import.meta.url), "utf8");
  if (reproduce) {
    html = html.replace(".run-open-btn.chat-action", ".run-open-btn.primary")
      .replace('chat.className = "run-open-btn chat-action"', 'chat.className = "run-open-btn primary"');
  }
  const mock = `
    window.testCalls = [];
    window.testState = {
      disabled: false, listCalls: 0, beforeScrollCalls: 0,
      storage: { "assistant-model-batch.bot-scope.v1": { mode: "all" } },
      liveRunning: true, watchSessions: null, deferList: true,
      releaseList: null, rejectOpenSession: false,
    };
    window.space = {
      me: async () => ({ role: "owner", canWrite: true }),
      storage: {
        get: async (key) => window.testState.storage[key] ?? null,
        set: async (key, value) => { window.testState.storage[key] = value; return true; },
        watch: () => {},
      },
      ui: {
        title: () => {},
        toast: (message) => window.testCalls.push({ tool: "toast", message }),
        openSession: (key) => {
          if (window.testState.rejectOpenSession) {
            return Promise.reject(new Error("test openSession failure"));
          }
          window.testCalls.push({ tool: "openSession", key });
          return Promise.resolve();
        },
      },
      sessions: {
        watch: (callback) => { window.testState.watchSessions = callback; },
        list: async () => {
          window.testState.listCalls += 1;
          if (window.testState.deferList) {
            await new Promise((resolve) => { window.testState.releaseList = resolve; });
          }
          return ({ sessions:
          window.testState.liveRunning === false ? [] : [
            {
              key: "codex:ui-test", title: "界面测试任务", status: "running",
              activity: "thinking", assistant: { id: "ai-ui-test", name: "测试助手" },
            },
            {
              key: "codex:ui-other", title: "普通会话", status: "running",
              activity: "thinking", assistant: { id: "ai-ui-test", name: "测试助手" },
            },
            {
              key: "codex:ui-new", title: "新任务", status: "running",
              activity: "thinking", assistant: { id: "ai-ui-test", name: "测试助手" },
            },
            ],
          });
        },
      },
      service: { call: async (service, tool, args) => {
        window.testCalls.push({ service, tool, args });
        if (tool === "open_chat") return { ok: true };
        if (tool === "open_bot_chat") return { ok: true };
        if (tool === "get_session_targets") {
          const targets = {};
          for (const key of args.sessionKeys) {
            targets[key] = key === "codex:ui-new"
              ? { room: "new-room", seq: 7 }
              : null;
          }
          return { ok: true, targets };
        }
        if (tool === "get_session_items") return { ok: true, items: {} };
        if (tool === "get_attention") return { ok: true, items: [] };
        if (tool === "set_bot_enabled") {
          window.testState.disabled = !args.enabled;
          return { ok: true, assistant: { id: args.id, disabled: !args.enabled } };
        }
        if (tool !== "get_snapshot") throw new Error("Unexpected write: " + tool);
        return {
          ok: true, canEdit: true, snapshotId: "test-only",
          assistants: [{ id: "ui-test", name: "测试助手", agent: "codex",
            model: "test-model-0", effort: "high", runnable: true, credit: "account",
            disabled: window.testState.disabled },
          { id: "ui-test-2", name: "第二个助手", agent: "codex",
            model: "test-model-1", effort: "high", runnable: true }],
          agents: [{ id: "codex", label: "Codex" },
            { id: "acp-sigmaagents", label: "SigmaAgents" }],
          optionsByAgent: { codex: { models: Array.from(
            { length: 30 }, (_, index) => ({
              id: "test-model-" + index,
              label: index === 0 ? "GPT Test" : "",
              maker: index === 0 ? "openai" : "",
              providerName: index === 1 ? "opencode" : "",
            }),
          ),
            routeByModel: { "test-model-0": "direct", "test-model-1": "relay" },
            ownOnlyModels: ["test-model-0", "test-model-2"],
            effort: [{ id: "high", label: "high" }],
            effortByModel: { "test-model-3": [{ id: "low", label: "low" }] } } },
          sessions: [{ sessionKey: "codex:ui-test", botId: "ui-test",
            model: "legacy-model", title: "界面测试任务",
            chatRoom: "test-room", chatSeq: 1, updatedAt: Date.now() }],
        };
      } },
    };
  `;
  html = html.replace("<script>", `<script>${mock}</script><script>`);
  await page.goto("about:blank");
  await page.cdp("Page.setDocumentContent", { frameId: (await page.cdp("Page.getFrameTree")).frameTree.frame.id, html });
  await page.evaluate(() => {
    const root = document.documentElement.style;
    root.setProperty("--font-sans", "sans-serif");
    root.setProperty("--radius", "8px");
  });
  await page.waitForFunction(
    () => document.querySelector("#bot-summary")?.textContent.includes("正在读取运行状态"),
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() => Boolean(document.querySelector(".run-pill"))),
    false,
  );
  await page.evaluate(() => {
    window.testState.deferList = false;
    window.testState.releaseList?.();
  });
  await page.waitForSelector(".run-pill");
  assert.deepEqual(await page.evaluate(() => ({
    syncInSettings: !!document.querySelector("#sync-settings-overlay #session-sync-toggle"),
    helperInSettings: !!document.querySelector("#sync-settings-overlay #helper-row"),
    syncOnMain: !!document.querySelector("main #session-sync-toggle"),
    helperOnMain: !!document.querySelector("main #helper-row"),
    settingsGroups: [...document.querySelectorAll(
      "#sync-settings-overlay .settings-group-head h3",
    )].map((item) => item.textContent),
  })), {
    syncInSettings: true, helperInSettings: true,
    syncOnMain: false, helperOnMain: false,
    settingsGroups: ["同步", "显示"],
  });
  const summaryText = await page.evaluate(
    () => document.querySelector("#bot-summary").textContent,
  );
  assert.ok(!summaryText.includes("个 Bot"), summaryText);
  assert.ok(summaryText.includes("运行中会话 3"), summaryText);
  const defaultReadonly = await page.evaluate(() => ({
    switches: document.querySelectorAll(".bot-card .bot-switch").length,
    botLines: document.querySelectorAll(".bot-line").length,
  }));
  assert.equal(defaultReadonly.switches, 0);
  assert.equal(defaultReadonly.botLines, 0);
  await page.click("#edit-mode-toggle");
  await page.waitForSelector('[data-bot-id="ui-test-2"] .bot-switch');
  assert.ok(!summaryText.includes("已选"));
  assert.equal(
    await page.evaluate(() => document.querySelector(".run-pill").textContent),
    "运行会话 3",
  );
  assert.equal(
    await page.evaluate(() => Number(getComputedStyle(
      document.querySelector('[data-bot-id="ui-test"] .bot-open-btn'),
    ).opacity)),
    0,
  );
  const pillStability = await page.evaluate(async () => {
    const before = document.querySelector('[data-bot-id="ui-test"] .run-pill');
    before.focus();
    window.testState.watchSessions();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const after = document.querySelector('[data-bot-id="ui-test"] .run-pill');
    const result = {
      sameNode: before === after,
      focused: document.activeElement === after,
    };
    after?.blur();
    return result;
  });
  assert.deepEqual(pillStability, { sameNode: true, focused: true });
  const beforeConcurrentPoll = await page.evaluate(() => {
    window.testState.deferList = true;
    const before = window.testState.listCalls;
    window.testState.watchSessions();
    return before;
  });
  await page.waitForFunction(
    (before) => window.testState.listCalls === before + 1,
    beforeConcurrentPoll,
    { timeout: 5000 },
  );
  await page.evaluate(() => window.testState.watchSessions());
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(
    await page.evaluate(() => window.testState.listCalls),
    beforeConcurrentPoll + 1,
  );
  await page.evaluate(() => {
    window.testState.deferList = false;
    window.testState.releaseList?.();
  });
  assert.equal(
    await page.evaluate(() => document.querySelector("#session-sync-toggle").checked),
    true,
  );
  await page.waitForFunction(
    () => typeof window.testState.watchSessions === "function",
    undefined,
    { timeout: 5000 },
  );
  await page.waitForSelector(".run-sessions");
  await page.evaluate(() => {
    window.testState.liveRunning = false;
    window.testState.watchSessions();
  });
  await page.waitForFunction(
    () => !document.querySelector(".run-pill") && !document.querySelector(".run-sessions"),
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(() => {
    window.testState.liveRunning = true;
    window.testState.watchSessions();
  });
  await page.waitForFunction(
    () => document.querySelector(".run-pill") && document.querySelector(".run-sessions"),
    undefined,
    { timeout: 5000 },
  );
  await page.click(".run-pill");
  await page.waitForFunction(
    () => !document.querySelector(".run-sessions"),
    undefined,
    { timeout: 5000 },
  );
  const dragHandleBefore = await page.evaluate(() =>
    getComputedStyle(
      document.querySelector('[data-bot-id="ui-test-2"] .drag-handle'),
    ).opacity);
  assert.equal(Number(dragHandleBefore), 0);
  await page.cdp("DOM.enable");
  await page.cdp("CSS.enable");
  const dragDocument = (await page.cdp("DOM.getDocument")).root.nodeId;
  const dragCard = (await page.cdp("DOM.querySelector", {
    nodeId: dragDocument,
    selector: '[data-bot-id="ui-test-2"]',
  })).nodeId;
  await page.cdp("CSS.forcePseudoState", {
    nodeId: dragCard,
    forcedPseudoClasses: ["hover"],
  });
  await page.waitForFunction(
    () => Number(getComputedStyle(
      document.querySelector('[data-bot-id="ui-test-2"] .drag-handle'),
    ).opacity) > 0,
    undefined,
    { timeout: 2000 },
  );
  const dragHandleHover = await page.evaluate(() => {
    const card = document.querySelector('[data-bot-id="ui-test-2"]');
    const handle = card.querySelector(".drag-handle");
    const avatar = card.querySelector(".bot-avatar");
    return {
      opacity: Number(getComputedStyle(handle).opacity),
      handleRight: handle.getBoundingClientRect().right,
      avatarLeft: avatar.getBoundingClientRect().left,
    };
  });
  assert.ok(
    dragHandleHover.handleRight <= dragHandleHover.avatarLeft + 1,
    `drag handle is not left of the avatar: ${JSON.stringify(dragHandleHover)}`,
  );
  const openButtonHover = await page.evaluate(() => Number(getComputedStyle(
    document.querySelector('[data-bot-id="ui-test-2"] .bot-open-btn'),
  ).opacity));
  assert.ok(openButtonHover > 0, "hovering the card did not reveal the open button");
  await page.click('[data-bot-id="ui-test-2"] .bot-open-btn');
  await page.waitForFunction(
    () => window.testCalls.some((item) =>
      item.tool === "open_bot_chat" && item.args.id === "ui-test-2"),
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(() => {
    document.querySelector('[data-bot-id="ui-test-2"] .bot-open-btn').focus();
  });
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => window.testCalls.filter((item) =>
      item.tool === "open_bot_chat" && item.args.id === "ui-test-2").length >= 2,
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() =>
      Boolean(document.querySelector('[data-bot-id="ui-test-2"] .card-quick'))),
    false,
    "pressing Enter on a card button opened the editor",
  );
  await page.cdp("CSS.forcePseudoState", {
    nodeId: dragCard,
    forcedPseudoClasses: [],
  });
  const cardHeights = await page.evaluate(() => ({
    running: document.querySelector('[data-bot-id="ui-test"]').getBoundingClientRect().height,
    idle: document.querySelector('[data-bot-id="ui-test-2"]').getBoundingClientRect().height,
  }));
  assert.ok(
    Math.abs(cardHeights.running - cardHeights.idle) < 1,
    `running pill stretched the card: ${JSON.stringify(cardHeights)}`,
  );
  const cardSpacing = await page.evaluate(() => ({
    gap: Number.parseFloat(getComputedStyle(document.querySelector(".bot-list")).gap),
    top: Number.parseFloat(
      getComputedStyle(document.querySelector(".bot-pane .scroll-area")).paddingTop,
    ),
  }));
  assert.ok(cardSpacing.gap >= 10, `card gap too small: ${JSON.stringify(cardSpacing)}`);
  assert.ok(cardSpacing.top >= 4, `card hover shadow clipped: ${JSON.stringify(cardSpacing)}`);
  assert.equal(
    await page.evaluate(
      () => document.querySelector('[data-bot-id="ui-test"]').classList.contains("running"),
    ),
    true,
  );
  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#run-animation-toggle");
  assert.equal(
    await page.evaluate(() => document.querySelector("#run-animation-toggle").getAttribute("aria-checked")),
    "true",
  );
  assert.equal(
    await page.evaluate(() => document.querySelector("#run-auto-expand-toggle").getAttribute("aria-checked")),
    "true",
  );
  const runningVisual = await page.evaluate(() => {
    const card = document.querySelector('[data-bot-id="ui-test"]');
    const pseudo = getComputedStyle(card, "::after");
    return {
      top: pseudo.top,
      right: pseudo.right,
      bottom: pseudo.bottom,
      left: pseudo.left,
      background: pseudo.backgroundImage,
      animation: pseudo.animationName,
    };
  });
  assert.deepEqual(
    {
      top: runningVisual.top,
      right: runningVisual.right,
      bottom: runningVisual.bottom,
      left: runningVisual.left,
    },
    { top: "0px", right: "0px", bottom: "0px", left: "0px" },
  );
  assert.notEqual(runningVisual.background, "none");
  assert.equal(runningVisual.animation, "bot-running-card");
  await page.click("#run-animation-toggle");
  await page.waitForFunction(
    () => !document.querySelector('[data-bot-id="ui-test"]').classList.contains("running"),
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() => document.querySelector("#run-animation-toggle").getAttribute("aria-checked")),
    "false",
  );
  await page.click("#run-animation-toggle");
  await page.waitForFunction(
    () => document.querySelector('[data-bot-id="ui-test"]').classList.contains("running"),
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.run-animation.v1"]?.enabled === true,
    undefined,
    { timeout: 5000 },
  );
  await page.click("#sync-settings-close");
  console.log(await page.snapshot());
  await page.click("#agent-trigger");
  await page.waitForSelector("#agent-menu .model-option");
  const agentLabels = await page.evaluate(() => [...document.querySelectorAll(
    "#agent-menu .model-option-name",
  )].map((item) => item.textContent));
  assert.ok(agentLabels.includes("SigmaAgents"));
  await page.evaluate(() => {
    const option = [...document.querySelectorAll("#agent-menu .model-option")]
      .find((item) => item.textContent.includes("SigmaAgents"));
    option.click();
  });
  await page.waitForFunction(
    () => document.querySelector("#agent-value").textContent === "SigmaAgents",
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() => document.querySelectorAll("#bot-list .bot-card").length),
    2,
  );
  await page.click("#agent-trigger");
  await page.evaluate(() => {
    const option = [...document.querySelectorAll("#agent-menu .model-option")]
      .find((item) => item.textContent.trim().startsWith("保持当前"));
    option.click();
  });
  await page.click(".run-pill");
  await page.waitForSelector(".run-actions button");
  await page.waitForFunction(
    () => document.querySelectorAll(".run-sessions-row").length === 3
      && document.querySelectorAll(
        ".run-sessions-row:nth-child(3) .run-actions button",
      ).length === 2,
    undefined,
    { timeout: 5000 },
  );
  const rowLabels = await page.evaluate(() =>
    [...document.querySelectorAll(".run-sessions-row")].map((row) =>
      [...row.querySelectorAll(".run-actions button")].map((item) => item.textContent),
    ),
  );
  assert.deepEqual(rowLabels, [
    ["同步此模型", "话题", "会话"],
    ["会话"],
    ["话题", "会话"],
  ]);
  const results = [];
  for (const theme of ["light", "dark"]) {
    await page.evaluate((mode) => {
      const palette = mode === "light"
        ? { background: "#ffffff", foreground: "#202124", primary: "#3154a3",
          "primary-foreground": "#ffffff", muted: "#eff1f5", "muted-foreground": "#555b66", border: "#d4d8df", card: "#ffffff" }
        : { background: "#17191e", foreground: "#e8eaf0", primary: "#9bbcff",
          "primary-foreground": "#101b30", muted: "#2b303b", "muted-foreground": "#b1b8c7", border: "#464c59", card: "#20242b" };
      document.documentElement.style.colorScheme = mode;
      for (const [name, value] of Object.entries(palette)) {
        document.documentElement.style.setProperty("--" + name, value);
      }
    }, theme);
    for (const interaction of ["normal", "hover", "focus"]) {
      await page.cdp("DOM.enable");
      await page.cdp("CSS.enable");
      const documentNode = (await page.cdp("DOM.getDocument")).root.nodeId;
      const nodeId = (await page.cdp("DOM.querySelector", {
        nodeId: documentNode,
        selector: ".run-sessions-row:first-child .run-actions .chat-action",
      })).nodeId;
      await page.cdp("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: interaction === "normal" ? [] : [interaction === "focus" ? "focus-visible" : "hover"] });
      const style = await page.evaluate(() => {
        const button = document.querySelector(
          ".run-sessions-row:first-child .run-actions .chat-action",
        );
        const computed = getComputedStyle(button);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        const luminance = (color) => {
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const values = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
            .map((value) => value / 255)
            .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
          return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
        };
        const text = luminance(computed.color);
        const background = luminance(computed.backgroundColor);
        return { labels: [button.textContent], color: computed.color,
          background: computed.backgroundColor, padding: computed.paddingInlineStart,
          contrast: (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05) };
      });
      assert.deepEqual(style.labels, ["话题"]);
      assert.ok(style.contrast >= 4.5, `${theme}/${interaction}: invisible text ${JSON.stringify(style)}`);
      assert.equal(style.padding, "5px");
      results.push({ theme, interaction, ...style });
    }
  }
  console.log(await page.snapshot());
  await page.click(".run-sessions-row:nth-child(1) .run-actions .chat-action");
  await page.click(".run-sessions-row:nth-child(2) .run-actions button:first-child");
  await page.click(".run-sessions-row:nth-child(3) .run-actions .chat-action");
  await page.click(".run-sessions-row:nth-child(1) .run-actions button:last-child");
  const calls = await page.evaluate(() => window.testCalls);
  assert.deepEqual(calls.filter((item) => item.tool === "open_chat"), [
    {
      service: "mirasim", tool: "open_chat", args: { room: "test-room", seq: 1 },
    },
    {
      service: "mirasim", tool: "open_chat", args: { room: "new-room", seq: 7 },
    },
  ]);
  assert.deepEqual(calls.filter((item) => item.tool === "openSession"), [
    { tool: "openSession", key: "codex:ui-other" },
    { tool: "openSession", key: "codex:ui-test" },
  ]);
  const targetCalls = calls.filter((item) => item.tool === "get_session_targets");
  assert.ok(targetCalls.length >= 1);
  assert.deepEqual(
    [...new Set(targetCalls.flatMap((item) => item.args.sessionKeys))].sort(),
    ["codex:ui-new", "codex:ui-other"],
  );
  assert.ok(!calls.some((item) => item.tool === "apply_batch" || item.tool === "toast"));

  const beforeDoubleClick = await page.evaluate(() =>
    window.testCalls.filter((item) => item.tool === "open_bot_chat").length);
  await page.dblclick('[data-bot-id="ui-test"] .bot-line');
  await page.waitForFunction(
    (before) => window.testCalls.filter((item) => item.tool === "open_bot_chat").length
      === before + 1,
    beforeDoubleClick,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() => Boolean(document.querySelector('[data-bot-id="ui-test"] .card-quick'))),
    false,
  );

  await page.evaluate(() => { window.testState.rejectOpenSession = true; });
  await page.click(".run-sessions-row:nth-child(2) .run-actions button:first-child");
  await page.waitForFunction(
    () => window.testCalls.some((item) =>
      item.tool === "toast" && item.message.includes("无法打开会话")),
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(() => { window.testState.rejectOpenSession = false; });

  await page.click("#select-all");
  const expandedCheckboxLayout = await page.evaluate(() => {
    const card = document.querySelector('[data-bot-id="ui-test"]');
    return {
      columns: getComputedStyle(card).gridTemplateColumns.split(" ").filter(Boolean).length,
      hasCheckbox: Boolean(card.querySelector('input[type="checkbox"]')),
      expanded: card.classList.contains("expanded"),
    };
  });
  assert.equal(expandedCheckboxLayout.hasCheckbox, true);
  assert.equal(expandedCheckboxLayout.expanded, true);
  assert.equal(expandedCheckboxLayout.columns, 3);
  await page.click("#clear-selection");

  await page.click("#select-all");
  await page.click("#model-trigger");
  await page.evaluate(() => {
    [...document.querySelectorAll("#model-menu .model-option")]
      .find((item) => item.textContent.includes("test-model-3"))
      ?.click();
  });
  const keptEffortState = await page.evaluate(() => ({
    applyDisabled: document.querySelector("#apply").disabled,
    helper: document.querySelector("#helper").textContent,
    badges: [...document.querySelectorAll('[data-bot-id="ui-test"] .bot-status')]
      .map((item) => item.textContent),
  }));
  assert.equal(keptEffortState.applyDisabled, true);
  assert.ok(
    keptEffortState.badges.some((text) => text.includes("新模型不支持当前强度 high")),
    `missing kept-effort badge: ${JSON.stringify(keptEffortState)}`,
  );
  assert.ok(keptEffortState.helper.includes("不兼容"));
  await page.click("#clear-selection");

  await page.click('[data-bot-id="ui-test"] .bot-name');
  await page.waitForSelector(".card-quick");
  assert.ok(
    (await page.evaluate(() => document.querySelector("#apply").textContent))
      .includes("同步 1 个会话"),
  );
  await page.click('button.quick-trigger[title^="单独设置模型"]');
  await page.waitForSelector(".card-options");
  const modelOptionState = await page.evaluate(() => ({
    labels: [...document.querySelectorAll(".card-options .model-option-name")]
      .map((item) => item.textContent),
    brandIcons: [...document.querySelectorAll(
      ".card-options .brand-icon-tile img",
    )].map((item) => item.getAttribute("src")),
  }));
  assert.ok(!modelOptionState.labels.includes("test-model-1"));
  assert.ok(modelOptionState.labels.includes("test-model-0"));
  assert.ok(modelOptionState.brandIcons.length > 0);
  assert.ok(modelOptionState.brandIcons.every((src) => src?.startsWith("data:image/")));
  const brandIconState = await page.evaluate(() => {
    const option = (name) => [...document.querySelectorAll(".card-options .model-option")]
      .find((item) => item.textContent.includes(name));
    return {
      agentButton: Boolean(document.querySelector(
        'button.quick-trigger[title^="单独设置 Agent"] .brand-icon-tile img',
      )),
      modelButton: Boolean(document.querySelector(
        'button.quick-trigger[title^="单独设置模型"] .brand-icon-tile img',
      )),
      knownModel: Boolean(option("test-model-0")?.querySelector(".brand-icon-tile img")),
      fallbackIcon: Boolean(option("test-model-3")?.querySelector(".combo-icon svg")),
    };
  });
  assert.deepEqual(brandIconState, {
    agentButton: true,
    modelButton: true,
    knownModel: true,
    fallbackIcon: true,
  });
  await page.evaluate(() => {
    const menu = document.querySelector(".card-options");
    menu.scrollTop = 96;
    window.testState.menuNode = menu;
    window.testState.beforeScrollCalls = window.testState.listCalls;
  });
  await page.waitForFunction(
    () => window.testState.listCalls > window.testState.beforeScrollCalls,
    undefined,
    { timeout: 8000 },
  );
  const scrollState = await page.evaluate(() => ({
    top: document.querySelector(".card-options")?.scrollTop,
    sameNode: document.querySelector(".card-options") === window.testState.menuNode,
  }));
  assert.equal(scrollState.top, 96);
  assert.equal(scrollState.sameNode, true);

  await page.click("#bot-summary");
  await page.dragAndDrop(
    '[data-bot-id="ui-test-2"]',
    '[data-bot-id="ui-test"]',
    {
      sourcePosition: { x: 20, y: 15 },
      targetPosition: { x: 20, y: 10 },
    },
  );
  await page.waitForFunction(
    () => document.querySelector(".bot-card")?.dataset.botId === "ui-test-2",
    undefined,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.bot-order.v1"]?.ids?.[0] === "ui-test-2",
    undefined,
    { timeout: 5000 },
  );
  const orderState = await page.evaluate(() => ({
    order: [...document.querySelectorAll("#bot-list .bot-card")].map((card) => card.dataset.botId),
    stored: window.testState.storage["assistant-model-batch.bot-order.v1"]?.ids,
  }));
  assert.deepEqual(orderState.order, ["ui-test-2", "ui-test"]);
  assert.deepEqual(orderState.stored, ["ui-test-2", "ui-test"]);

  await page.click('[data-bot-id="ui-test"] .bot-switch');
  await page.waitForFunction(
    () => window.testCalls.some((item) => item.tool === "set_bot_enabled"),
    undefined,
    { timeout: 5000 },
  );
  const toggleCalls = await page.evaluate(() => window.testCalls);
  assert.deepEqual(toggleCalls.filter((item) => item.tool === "set_bot_enabled"), [{
    service: "mirasim", tool: "set_bot_enabled", args: { id: "ui-test", enabled: false },
  }]);
  await page.waitForFunction(
    () => document.querySelector("#disabled-bot-list .bot-card.disabled"),
    undefined,
    { timeout: 5000 },
  );
  const disabledGroupState = await page.evaluate(() => ({
    label: document.querySelector("#disabled-toggle-label").textContent,
    expanded: document.querySelector("#disabled-toggle").getAttribute("aria-expanded"),
    listHidden: document.querySelector("#disabled-bot-list").hidden,
    activeCount: document.querySelectorAll("#bot-list .bot-card").length,
  }));
  assert.equal(disabledGroupState.label, "已停用 1 个 Bot");
  assert.equal(disabledGroupState.expanded, "false");
  assert.equal(disabledGroupState.listHidden, true);
  assert.equal(disabledGroupState.activeCount, 1);
  await page.click("#disabled-toggle");
  await page.waitForSelector("#disabled-bot-list .bot-card.disabled");
  const disabledVisual = await page.evaluate(() => {
    const card = document.querySelector(".bot-card.disabled");
    const style = getComputedStyle(card);
    return {
      statusTexts: [...card.querySelectorAll(".bot-status")].map((item) => item.textContent),
      ariaChecked: card.querySelector(".bot-switch")?.getAttribute("aria-checked"),
      opacity: Number(style.opacity),
      filter: style.filter,
    };
  });
  assert.equal(disabledVisual.ariaChecked, "false");
  assert.ok(!disabledVisual.statusTexts.includes("已停用"));
  assert.ok(disabledVisual.opacity < 1);
  assert.ok(disabledVisual.filter.includes("grayscale"));

  await page.click("#sync-settings-toggle");
  await page.waitForSelector("#run-auto-expand-toggle");
  await page.click("#run-auto-expand-toggle");
  assert.equal(
    await page.evaluate(() => document.querySelector("#run-auto-expand-toggle").getAttribute("aria-checked")),
    "false",
  );
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.run-auto-expand.v1"]?.enabled === false,
    undefined,
    { timeout: 5000 },
  );
  await page.click("#run-auto-expand-toggle");
  assert.equal(
    await page.evaluate(() => document.querySelector("#run-auto-expand-toggle").getAttribute("aria-checked")),
    "true",
  );
  await page.waitForFunction(
    () => window.testState.storage["assistant-model-batch.run-auto-expand.v1"]?.enabled === true,
    undefined,
    { timeout: 5000 },
  );
  await page.click("#sync-settings-close");
  return results;
}
