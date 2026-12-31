# Bot工作台：项目约定

本文件面向在这个仓库里工作的 Agent。先读这里，再改代码；项目现状以本机 Mira 0.0.935+ 的实际接口为准。

## 产品定位

- 插件是「多 Bot 模型与运行状态的轻量工作台」，不是单纯的批量换模型工具。核心能力包括：批量或单独修改模型与推理强度、规则预设、运行状态与异常直达、跨 Bot 任务流转、近期会话模型同步、快速启停与打开 Bot 对话。
- 对外显示名使用「Bot工作台 / Bot Workbench」；插件唯一 id `assistant-model-batch`、包目录、`space.storage` 键和 `plugin.json` 的应用/服务标识保持不变，避免丢失安装数据、预设与用户配置。
- 社区封面、详情分页、README 和宣传文案要体现模型之外的运行状态、任务流转、预设等能力，不能只写“换模型”，且应与当前真实界面一致。

## 交付与验证

- 用简体中文写提交信息、说明和用户可见文案；代码标识符保留英文。页面文案沿用现有中文风格，`plugin.json` 保留中英文元数据。
- 修改后运行与改动最相关的验证：
  - `node tests/bridge-core.test.mjs` 和 `node tests/bridge-inbox.test.mjs`
  - UI 改动运行对应隔离浏览器回归：`tests/ui-run-actions.browser.mjs`、`tests/ui-flow-view.browser.mjs`、`tests/ui-refresh-cache.browser.mjs`、`tests/ui-run-status-sync.browser.mjs`、`tests/ui-version-info.browser.mjs`、`tests/ui-flow-motion.browser.mjs`、`tests/ui-layout-look.browser.mjs`、`tests/ui-workbench.browser.mjs`、`tests/ui-inbox-workbench.browser.mjs`、`tests/ui-session-tools.browser.mjs`、`tests/ui-merge-status.browser.mjs`、`tests/ui-poll-resilience.browser.mjs`、`tests/ui-density-modes.browser.mjs`、`tests/ui-topic-nav.browser.mjs`、`tests/ui-error-summary.browser.mjs`、`tests/ui-ack-pinned.browser.mjs`、`tests/ui-card-zones.browser.mjs`、`tests/ui-pure-mode.browser.mjs`、`tests/ui-quality-races.browser.mjs`、`tests/ui-tag-placement.browser.mjs`、`tests/ui-width-stability.browser.mjs`、`tests/ui-bottom-toast.browser.mjs`、`tests/ui-pending-filter.browser.mjs`、`tests/ui-item-bar-route.browser.mjs`、`tests/ui-reply-and-expand.browser.mjs`、`tests/ui-unbound-sessions.browser.mjs`、`tests/ui-boost-cards.browser.mjs`、`tests/ui-attention-brief.browser.mjs`、`tests/ui-reply-row-expand.browser.mjs`、`tests/ui-session-sync-slider.browser.mjs`、`tests/ui-defect-regressions.browser.mjs`（官方入口 `tests/run-ui-browser-tests.mjs` 已含全部 31 套；在 ego-browser nodejs 中运行时用动态 `await import("file:///…/tests/run-ui-browser-tests.mjs")` 加载，不要直接用 stdin 管道跑该文件，否则相对模块路径解析失败）

  - `mirasim-publish plugin check .`
- 需要更新可安装包时运行 `mirasim-publish plugin pack . dist-plugin`；不要手改 `dist-plugin`。
- 新增或修改桥接逻辑必须补 `tests/bridge-core.test.mjs` 的隔离测试，使用假 CLI/假会话；不要对真实用户会话调用 `setSessionModel`、`apply_batch` 或 `sync_session_model`。
- 浏览器测试放在后台隔离窗口/页面运行，不占用用户当前桌面，不触碰真实工作会话或真实模型配置。界面用模拟数据渲染；涉及界面验证时保存截图或输出作为证据，交付说明写清命令、结果、截图位置和未验证项。

## 并行协作与 Git 纪律

- 同仓库可能有并行任务，动画等任务会使用独立 worktree。动手前先看 `git status` 和 `git log -5`，只改本任务负责的文件，不把其他 worktree 的改动带进当前分支。
- 不覆盖、不回退、不暂存他人的未提交改动；禁止 `git add -A`、force push 和随意 reset/rebase 他人工作。提交只 `git add` 明确文件。
- 并行任务尚未定稿的细节（动画参数、布局开关等）写入稳定原则，不把临时值写死；最终以合入后的实现核对。
- 提交信息用中文；未明确要求时不 push、不发布、不改生产或部署配置。

- **右边缘对齐约定（0.9.70）**：`.bot-pane .scroll-area` 保持 `scrollbar-gutter: stable`，并将左右水平 `padding-left: 0; padding-right: 0`（纵向 padding 不变）；`setupScrollbarGutterSync()` 在 boot 启动并用 ResizeObserver 把 `round(sa.offsetWidth - sa.clientWidth)` 写入 `.bot-pane` 的 CSS 变量 `--sb-gutter-w`，`.pane-head`/`.list-toolbar`/`#status-inline-alert` 以 `margin-right: var(--sb-gutter-w, 0px)` 补偿。禁止给 `.scroll-area` 左右水平加回非 0 padding 或去掉该补偿 margin，否则右侧再次出现 2px/12px 错位。
- **运行/需决策自动上移约定（0.9.69）**：`visibleAssistants()` 过滤后在 `!state.editMode && state.boostActiveCards !== false` 时经 `applyActiveCardBoost` 稳定排序——rank 2 = `attentionFor(a)` 含 `attentionNeedsReply`（需决策/回答）、rank 1 = `sessionRowsForBot(a)` 含 `status==="running"`、rank 0 = 其他，排序比较器 `(rankB-rankA)||(indexA-indexB)` 保证组内与剩余组绝对稳定。编辑模式手动 `botOrder` 拖拽优先不启用自动上移。**0.9.78 起指针悬停列表（`#bot-list` 匹配 `:hover`）时暂缓 `renderRows()` 顺序重排**（卡片内容仍在原位循环里刷新），`pointerleave` 时补 `renderLiveState()` 应用最新顺序，防止轮询瞬间位移导致误点。开关按钮 `#boost-active-cards-toggle`（`.bot-switch` `role="switch"`）在设置「显示」分组，存 `space.storage` 键 `assistant-model-batch.boost-active-cards.v1`（`{version:1, enabled}`，默认 true，解析用 `resolveBoostActiveCards`），`loadBoostActiveCards` 必须在 boot 与 `runStorageWatchSync` 都调用、并在 `preferenceSignature` 与 `render`/`boot` 中调 `updateBoostActiveCardsToggle()`。
- **行首彩色竖线粗细与热区约定（0.9.76）**：视觉竖条 `.tree-bar-line` 为 `6px×18px`（2px 圆角，原 4px）。竖条原生按钮 `.run-id-slot.tree-bar-chip` / `.tree-bar-chip.id-chip-fixed` 宽 `12px`（`min/max-width:12px; flex:0 0 12px; margin-left:0; margin-right:-4px; height:20px`）——利用 `-4px` 右边距让 flex 净外占位仍为 `8px`，从而保持左沿与头像左沿重合（`leftAlign` 断言）、标题左沿约 13px（`ui-tag-placement` 硬约束 `doingPaddingLeft:13px`）不变，而原生按钮可点击盒扩大为 12×20px（禁用伪元素负 left 扩热区：Blink 对 `<button>` 负左偏移伪元素不做框外命中；也禁止把 margin-right 负得更多导致按钮右沿 `X+12` 越过标题左沿 `X+13`）。三处宽度断言（`ui-inbox-workbench` 两处、`ui-workbench` 一处）同步为 12。
- **普通「待你看」行概况展开约定（0.9.75）**：`!needsReply && chooseActions.length === 0` 的 `.attention-row` 在 `doing` 内、`.attention-doing-actions`（对勾）之后（行内最右侧）渲染 `.attention-brief-toggle`（带 `.attention-icon-btn`、20×20 灰色无边框向下 chevron，`data-attention-brief-toggle=item.id`、`aria-expanded`；精简模式下必须用 `.attention-icon-btn.attention-brief-toggle` 双类 + `!important` 覆盖 compact 隐藏规则，`order:7; margin:0 0 0 auto` 排在话题/会话后并贴行最右；详细模式 DOM 在 `ackWrap` 后故在最右）。展开状态存内存 `state.expandedAttentionIds`（Set），纳入 `syncAttentionPanel` signature（另含 `sessionMeta[key].preview`），切换调 `renderLiveState()`。展开卡用 `.attention-brief-card`（**禁止用 `.attention-handle` 类**，`ui-workbench` 断言普通 fyi 行无 `.attention-handle`），渲染 `.attention-brief-summary`（完整 summary 最多 2000 字）、可选最近回复/元信息行、`.attention-brief-reply`（`replyIdentityHint(item)` 紧邻 `.attention-reply-line` 之前）与 `.attention-brief-ok-btn`（文案「可以，收掉」，走 `submitAttentionAction(item, "dismiss")`）。精简展开时给行加 `.brief-open`（`flex-wrap:wrap`、卡 `order:20; flex:0 0 100%`）。合并行详情卡 `.run-detail-card` 顶部渲染 `.detail-brief-overview` 完整概况且 `mergedSummary` 纳入其 `sig`。样式放 `</head>` 前最后 `<style>`。
- **内联确认对勾图标约定（0.9.68 图标化、0.9.71 去框改灰）**：`!needsReply && chooseActions.length === 0` 的普通确认行右侧确认控件使用 `makeInlineAckIconButton`（保留 `.attention-inline-ack` 类供既有测试定位，12px SVG 对勾、`aria-label="知道了"`、20×20 本体 + `::after` 外扩热区），外观与 `.run-icon-btn` 完全一致：`border: 1px solid transparent`、`background: transparent`、默认 `color: var(--muted-foreground)` 灰色（不要青绿色或外框）、4px 圆角，仅 `:hover` 浅底深字、`:focus-visible` 轻描边；禁止加回 `attention-btn primary` 或可见边框/青绿字色。点击仍调 `submitAttentionAction(item, "dismiss")`。
- **独立会话管理卡约定（0.9.66）**：无 `botId` 或 `botId` 对应不到 `state.assistants` 任何 `botMatchKey` 的活跃会话由 `#unbound-sessions-card`（位于 `#bot-list` 外的兄弟节点、不加 `.bot-card` 类名，`aria-label="独立会话"`）承接显示；`visibleUnboundSessions()` 仅在 `all`/`running` 视图返回行，`renderLiveState`/`renderRows` 后统一调 `syncUnboundSessionsCard()` 原位更新并抑制空态提示（`showEmpty` 同时排除存在可见未绑定会话的情况）。行渲染复用 `makeRunPanel`/`syncRunPanel` 与 `UNBOUND_ASSISTANT`（`model` 为空故不提供模型同步），展开状态存 `state.unboundExpanded`（默认 true），计数与 `summaryActiveLiveSessions`/`inbox-count-running` 保持不矛盾。
- **设置面板紧凑约定（0.9.72）**：`#sync-settings-overlay` 内「显示」分组不渲染 `.settings-group-head`（`section.settings-group[aria-label="显示"]` 保留无障碍语义，禁止恢复重复大标题说明块；「同步」组头保留但紧凑）。纵向紧凑样式必须带 `#sync-settings-overlay` 作用域并写 `align-content: start; grid-auto-rows: max-content`（防 grid `align-content: stretch` 摊空间），不动 `.bot-switch` 宽高与 12.5/11px 字号。改动设置 DOM 后同步更新 `ui-run-actions` 的 `settingsGroups` 期望（纯文本标题列表为 `["同步"]`）。
- **审核边界与身份提示约定（0.9.65）**：README「安全与边界」必须保留并如实维护：① 读取 `run/local-*.token` 本机令牌直连 `127.0.0.1` WS 的原因与范围；② 只读文件类别（会话接替记录、助手会话索引/元数据、`session-marks.json` 未读标记、`chat/blobs` 头像缓存）；③ 通过 `mirasim ui-cli` 子进程调宿主原子；④ 回复、`triageAct` 与批量模型处理以用户本人身份由宿主校验执行。回复框（普通待办与 `syncMergedReplyHandle`）必须在 `.attention-reply-line` 前渲染 `.reply-identity-hint`（文案 `以你的身份回复到：…`），发送按钮 `title` 明示目标；`#batch-apply-hint` 位于 `.action-row` 之前，编辑模式显示（`[hidden]` 配 `display:none !important`），文案含 `以你的身份` 与目标 Bot/会话摘要；`#inbox-ack-all-btn` 的 `title`/`aria-label` 明确本人身份与知会范围。不得在无说明情况下回退上述文案。
- **运行进展同源约定（0.9.64）**：运行行第二行 `progress.doing` 必须与收件箱同源——桥接 `createSessionLiveMonitor` 用常驻 WS `chatOpen`（`liveAgainMs:3500`）订阅宿主 `chatTyping.live`，以 `live.session` 为键（TTL 默认 15s，同 uid/room/thread 的非 live typing 清除），`readInboxBoard` 通过 `liveMonitor` 参数接收并用 `formatLiveDoing`（宿主 `pf`/`HBt` 口径：`note` → 命令类优先 `hbSummary(said)` → 简洁动作标签，复杂脚本绝不贴原文）覆盖 `getTurnFacts` 推断（`queued`/`asking`/`done`/`error` 不覆盖）；无 live 时用 `summarizeTurnFacts` 同口径兜底；`INBOX_BOARD_MAX_PROGRESS = 60`，前端 `updateRunRow` 原样渲染 `progress.doing`（禁止再剥 `执行命令 · ` 前缀），并在 title 显示 `progress.liveAt` 进展更新时间。`server.mjs` 退出时必须 `liveMonitor.close()`。
- **合并行就地回复框约定（0.9.63）**：`syncMergedReplyHandle` 只要 `isMergedReplyOpen(key, item)` 为 true（详情卡「就地回复这条事项 / 收起回复框」切换 `state.mergedReplyOverride`），无论是否 `attentionNeedsReply` 都必须渲染 `.attention-reply-line`（`.attention-reply-input` + 发送按钮），非 `needsReply` 只是下方 `extra` 行改渲染可选项与知道了；handle 位置紧跟 `.run-detail-card` 之后且不在输入聚焦时搬动节点；精简模式用 `body.density-compact .run-sessions-row.detail-open > .merged-reply-handle { display: grid !important; order: 11 }` 覆盖隐藏规则，保证详情卡里按钮显示「收起回复框」时输入框必然可见。
- **底部浮动操作反馈栈（0.9.60）**：临时操作反馈统一放界面底部固定容器 `#bottom-toast-stack`（`position:fixed` 置于 `</head>` 前最后 `<style>` 块覆盖，禁止放回 `.scroll-area` 内或用 `sticky` 挤压列表）。撤销条目放在 `#inbox-undo-bar` 内以 `.inbox-undo-item` 并列渲染，最新一条带 `id="inbox-undo-text"/#inbox-undo-btn/#inbox-undo-close`，事件用容器委托（不要直接绑定会被替换的按钮 ID）；多条撤销各自独立 8 秒计时与关闭，悬停/聚焦暂停计时；通用成功/失败/轻提示统一调 `showBottomToast(message, kind)`（默认 4s/6.5s/4s 自动消失；0.9.74 起同 `message`+`kind` 已存在时只重置原条目计时并原位复用，禁止重复堆叠相同提示），不再调 `space.ui?.toast` 发操作反馈（会落在宿主默认位置且无法统一在底部）。DOM 更新用按 `data-undo-key`/`data-toast-key` 原位复用节点，禁止每次轮询重建吞点击；`--bottom-toast-offset` 负责把 `#flow-toast` 抬高到提示栈上方；**0.9.78 起新增 `--bottom-toast-lift`**（由 `syncBottomToastOffset()` 在 `.action-row` 可见时按视口底到 `.action-row` 顶的距离加 6px 计算，纯净模式为 `0px`），`.bottom-toast-stack` 和 `.flow-toast` 的 `bottom` 都必须包含 `var(--bottom-toast-lift, 0px)`（含 ≤420px media 覆写），确保提示栈不遮挡、不拦截底部「应用」按钮（测试用 `elementFromPoint` 断言）。
- **中断与报错区分（0.9.59）**：宿主 `listSessions` 的 `row.failed` 是真实错误对象（手动中断 `Interrupted by user.` 时 `failed` 为 null）。`sessionMeta.hasFailure` 传给前端后，`isNonErrorInterruptedSession` 必须严格 `=== false` 才豁免红报错计数与面板；字段缺失（undefined）一律按报错处理。`liveStatusCounts` 与 `liveErrorSessions` 保持同一豁免口径（`counts.error === liveErrorSessions().length`），行标签对中断会话显示中性 `已中断`。
- **拖宽高度稳定约定（0.9.58）**：禁止在宽度 `@media` 里改 `main.shell` / `.bot-pane` / `.bot-card` / `.run-sessions-row` / `.attention-row` 的纵向 padding、上下 gap/`row-gap`（横向 `padding-inline` 可调），统一靠 `</head>` 前最后 `<style>` 块的桌面纵向基准覆盖（行 `row-gap: 6px` 也须保持，媒体里的 `row-gap: 3px` 会漏网跳 3px）。`.bot-pane .scroll-area` 必须 `scrollbar-gutter: stable` 防滚动条槽宽 0↔10px 反馈抖动；纯净模式（`body:not(.edit-mode)`）`.bot-head` 必须 `flex-wrap: nowrap` 防卡头折行撑高，编辑模式仍可换行。新增覆盖样式只用 CSS，不改用户展开集合。
- **右上角无打开聊天图标（0.9.57）**：Bot 卡片头部不再渲染 `.bot-open-btn` / `makeBotOpenButton`（禁止恢复，含内嵌 SVG、`aria-label` 与专属 CSS）；打开 Bot 聊天统一走左侧标题/头像单击与右侧双击（`openBotChat`）。原位刷新插入 `.bot-status` 徽标用 `right.insertBefore(flag, right.firstChild)`。
- **状态标签上移第一行（0.9.53）**：详细模式 `.run-status` 与合并行的 `.merged-att-state` DOM 放在 `.run-sessions-title` 内（顺序 `[slot, titleText, status, attStateEl?, planChip?]`，0.9.67 起事项入口不再放右侧文字按钮，`titleText` `flex:0 1 auto`、标签 `flex:none` 20px 高），普通待办 `.attention-state`（含 `待你看` 与 `等你回复` 两种文案，均为此类名）放在 `.attention-info` 内 `.attention-title` 后；`等你回复` 的回复框在下方默认展开，可用行尾箭头收起（0.9.81 起）。第二行 `.run-sessions-meta` 只放 `.run-doing-text` 正文（`padding-left:13px` 对齐标题文字，容器 padding 不用以免改右距断言）和靠右的排队/轮次/详情按钮；普通待办第二行 `.attention-doing` 只以 `.attention-doing-text` 起头（同样 `padding-left:13px`）。精简模式容器仍 `display:contents`，`.run-status`/`merged-att-state`/`.attention-state` 原 compact `order` 不变。
- **稳定性与竞态约定（0.9.52）**：`sessionErrorOccurredAt` 必须取 `Math.max(failedAt, session.errorSince)`（`errorSince` 在非 error→error 跳变时重置，保护恢复运行再失败能重现，同时避免连续 error 中 `seatAt`/`updatedAt` 变动让已忽略报错闪回），`isErrorDismissed` 不得出现永久 true 分支。全局 `cardClickTimer` 的取消监听必须放在捕获阶段（`document.addEventListener('click', ..., true)`，加 `wheel`/`touchmove` capture）且 `setEditMode` 取消；`toggleCardPanels` 只按 `sessionRowsForBot` 判断有无行。手动收起待办用 `manualCollapsedAttentionSet()`，`applyAttentionAutoExpand` 不得忽略该集合。`syncAttentionPanel` 在回复 input 为 `document.activeElement` 时禁止 `replaceChildren`（写 `dataset.deferredSig` 靠 `focusout` 后 `renderLiveState` 补刷，并由 `scheduleAttentionPanelFlush` 800ms 看门狗兜底检查焦点已离开后补刷，重建前清理定时器）。`inboxBoardSupported` 禁止因泛化 `not found` 一次失败永久置 false；保持 60s 探测恢复 `inboxBoardUnsupportedRetryAt`。`loadDismissedErrors` 逐键 `Math.max` 单调合并；`storage.watch` 带 200ms 防抖且 `applying` 重试。桥接快照缓存统一经 `pruneSnapshotMap` 保持最多 8 份。
- **纯净模式与停用 Bot 隐藏（0.9.51）**：原「查看模式」正式更名「纯净模式」（`#view-mode-toggle` 文本恒为 `纯净模式`，`state.editMode` 字段名与默认值 false 不变；用户可见文案、title、指南、README、user-guide 统一用「纯净模式」，历史 changelog 条目可保留旧名）。非编辑模式 `visibleAssistants()` 必须过滤 `assistant.disabled`（放在搜索 query 过滤之前），`#disabled-bots` 与 `#disabled-bot-list` 必须 `hidden`（`hidden` 条件含 `!state.editMode`），`setEditMode(false)` 收起 `disabled-toggle` 的 `aria-expanded`；编辑模式保持原停用分组与启停管理。左侧标题单击开聊天也仅作用于 `!state.editMode`。
- **正式事项入口唯一化（0.9.67 取代 0.9.62 右侧文字标签方案）**：行内**禁止再渲染 `.run-item-tag-btn`**（也不再写 `open-item` runAction / `openBoundItem` / `resolveRunRowItemTarget`）。正式 T 事项入口统一由行首蓝色竖条 `.run-id-slot.kind-item`（`dataset.ref = T-xx`、`title` 含「点击直接进入该事项内部」）承担：`slot.dataset.runAction = room ? "open-chat" : "open-session"`，复用 `openTaskChat`→桥接 `open_chat` 打开 `room#itemSeq/thread`（回退 `room#itemSeq`，手机端走客户端壳定向）。桥接 `open_item` 工具与 `openItemPage` 保留用于兼容已授权配置及单测，但默认 UI 不调用。左侧蓝条（正式事项）与青绿竖条（普通会话/任务记录）、右侧「话题」（任务卡片话题）「会话」（会话页）分工在 README/user-guide 写明。
- **历史约定（0.9.62，UI 文字标签已于 0.9.67 移除）**：绑定正式 T 编号事项的运行行（含合并行）在第一行状态标签后渲染 20px 高 `.run-item-tag-btn`（文案「事项」、`data-run-action="open-item"`、蓝色浅底 4px 圆角、`flex:none`；精简模式 `order:4` 位于 `.run-status` 与 `.merged-att-state` 之后、`.run-plan-chip` 之前），无正式事项 `itemNo` 的普通会话（含 `kind:"task"` 仅有任务记录号的行）不渲染。事项编号优先取 `state.sessionItems[key].no` 或 `sessionBadges[key]`（`kind==='item'`）的 `no`，合并行缺失时回退 `mergedAttention` 的 `itemNo`；按钮随 `updateRunRow` 原位复用更新，`resolveRunRowItemTarget` 纳入 `runPanelSignature` 保证异步查回后原位补显。点击调桥接只读工具 `open_item`（`writes:false`、parallel 车道，前端 `openBoundItem` 传 `itemNo/itemId/room/seq/display` 并用 `state.openingItems` 防连点）：桥接先用宿主原子 `chatItems`（`lookupNos:[itemNo]`）的 `refs` 按 T 编号权威解析 `room/seq`（解析不到返回 `item_not_found` 且绝不发 `chat.open` 回退会话/话题；仅原子调用本身失败才用前端提示位置兜底），再经 `shellOp` `interact` 下发 `place.open("items")` + `chat.open <room>#<seq>/beside`（桌面事项页；`/beside` 失败回退 `/thread` 再回退 `room#seq`；手机 `place.open("items")` 后优先 `room#seq/thread` 回退 `room#seq`，壳顺序同 `open_chat`），并在有读回能力时用 `chat.state`/`place.state` 核对落点漂移后重试一次。跳转成功不调 `open_chat`、不调 `space.ui.openSession`，可用宿主 `nav.back` 返回。
- **「待处理」筛选口径（0.9.61）**：`action`（「待处理」）= 所有等待用户处理的事项（`attentionFor(assistant)` 全部待办），既含「等你回复」（`attentionNeedsReply`），也含普通「待你看」（`fyi`、`isAction:false`、`priority≠0`），不再用桥接内部 `isAction` 过滤掉「待你看」。前端 `attentionItemIsAction` 恒为真（入 `attentionItems` 的均已过滤 `disposition==='pending'`）；`inbox-count-action` 角标取 `actionItemCount()`（当前模式可见 Bot 的待办数之和，纯净模式排除停用 Bot），必须与「待处理」视图实际渲染的待办条数、卡片「待你看 / 等你处理」标签数量一致。
- **单行筛选工具栏约定（0.9.41）**：不再有「全部 BOT / 相关 BOT」控件与 `state.botScope`（`bot-scope.v1` 不再读取，不要再加回）；`visibleAssistants()` 完全由 `state.inboxView` 决定范围——`all` 显示全部 Bot，`action`/`running` 只显示有对应事项的 Bot，`snoozed`/`recent` 返回 false 改用 `#inbox-kept-panel`/`#inbox-recent-panel` 专用列表。`#inbox-view-bar` 位于 `.list-toolbar` 内且带 `.segmented-group` 类（与 `#mode-switch` 同行并排，按钮统一 24px 高小圆角，勿改回独立 `.inbox-view-bar` 长条）。`#inbox-ack-all-btn` 在 `.pane-actions`（顶栏图标组内，`#refresh` 之前）是复用 `.icon-btn` 的纯 SVG 图标按钮，仅在 `fyiCount > 0` 时显示（**0.9.78 起 `fyiCount = visibleFyiItems().length`，点击提交的 `ids` 也统一取 `visibleFyiItems().map(i => i.id)`**——即 `visibleBotAttentionItems()` 中 `bucket === "fyi"` 的项，只含当前可见 Bot，不含纯净模式隐藏 Bot 或孤儿事项；`[hidden]` 配 `display:none !important` 防被 `.icon-btn` display 覆盖），禁止对其写 `textContent` 覆盖 SVG；0.9.41 覆盖样式统一放在 `</head>` 前最后一个 `<style>` 块，防止被后置样式块覆盖。

- **显示密度约定（0.9.43）**：`state.displayDensity` 默认 `"detail"`，存 `assistant-model-batch.display-density.v1`；切换靠 `body.density-compact` CSS 类（`updateDisplayDensityUi` 挂在 `updateWorkbenchStatusWidgets` 内），不要为切密度重建行或改动 `inboxView`/`expanded*Sets`/轮询计时器。精简模式用 `display: contents` 拍平标题/状态容器并指定 `order`，`titleText` 点击监听器只在 `body.density-compact` 时打开会话，详情卡用 `flex: 0 0 100%` 换行展开；编辑模式下行按钮组保持可见换行。

- **会话模型同步滑杆约定（0.9.79 起、0.9.80 放开纯净模式）**：`#settings-sync-section` 在纯净与编辑模式均显示（禁止恢复 `body:not(.edit-mode) #settings-sync-section { display:none }`）；纯净模式隐藏 `.session-sync-list-head` / `#session-sync-list` / `#session-sync-count` 并显示「在编辑模式应用模型时…」说明，`toggle.disabled` 在纯净模式不因 `all.length===0` 禁用。总开关 `state.sessionSync` 持久化于 `assistant-model-batch.session-sync-enabled.v1`（默认 true，`load` 不得重置）。滑杆部分约定：设置「同步」组开关文案固定为「同步更新近期活跃会话模型」（`#session-sync-label`），时间范围用 `<input type="range" id="session-range" min="0.1" max="24" step="0.1">` 替代旧 10m/30m/1h `<select>`；`state.sessionRangeHours` 存数值小时（默认 0.5，用 `normalizeSessionRangeHours` 钳制 0.1–24 并四舍五入到 0.1 步进），持久化于 `space.storage` 键 `assistant-model-batch.session-range-hours.v1`（`{version:1, hours}`，`loadSessionRangeHours` 在 boot 与 `runStorageWatchSync` 调用、纳入 `preferenceSignature`），未保存（null）时才回默认 0.5，旧字符串档 `"10m"/"30m"/"1h"` 分别映射为 0.2/0.5/1；`load({preserveSelection:false})` 禁止重置 `sessionRangeHours`。`apply_batch` 传数值 `sessionRangeHours`（桥接 `sessionRangeHoursMs` 校验 0.1–24 并算 `Math.round(h*3600000)` 毫秒，越界返回 0 触发 `session-range-required`），旧 `sessionRange` 字符串仅作兼容；前端 `sessionInRange` 用同一小时数计算窗口。
- **向下展开按钮最右约定（0.9.77、0.9.81 统一待回答行）**：所有行级向下展开箭头都放在该行操作组的最右侧——`.attention-brief-toggle`（同时带统一类 `.attention-row-toggle` 与 `data-attention-row-toggle`）在 `.attention-doing` 内 DOM 位于 `.attention-doing-actions`（对勾 `ackWrap`）之后（`needsReply` / 带选项行无 `ackWrap` 故直接在 `pinBtn`/`snoozeBtn` 后，由 `makeAttentionRowToggleButton` 统一构建，同款 chevron SVG、20×20 热区、`aria-expanded`/`aria-controls`、键盘焦点保持）；精简模式用 `.attention-icon-btn.attention-brief-toggle` 规则 `order:7; margin:0 0 0 auto` 贴行最右且可见。
- **「等你回答」行默认展开与设置约定（0.9.81）**：`needsReply` 或 `chooseActions.length > 0` 的待办行走 `else` 分支（保留 `.attention-handle` 节点），展开状态统一由 `isAttentionRowExpanded(item)` 计算：手动展开/收起存 `state.attentionRowOpenOverrides[item.id]`（布尔覆盖，轮询、`renderLiveState`、自动展开逻辑均不得清空），未手动覆盖时普通「待你看」默认收起（`expandedAttentionIds`）、`needsReply`/带选项行取 `state.replyCardsDefaultOpen`（默认 true，存 `space.storage` 键 `assistant-model-batch.reply-cards-default-open.v1` `{version:1, enabled}`，解析 `resolveReplyCardsDefaultOpen`）。设置「显示」分组开关为 `#reply-cards-default-open-toggle`（`.bot-switch`），改动后调 `updateReplyCardsDefaultOpenToggle` + `persistReplyCardsDefaultOpen` + `renderLiveState()`，并纳入 `boot`、`runStorageWatchSync`、`preferenceSignature` 与 `render`。收起态给行去掉 `.brief-open` 并设 `handle.hidden = true`（靠末段 CSS `.attention-row > .attention-handle[hidden] { display:none !important }` 隐藏）；展开态行带 `.brief-open`（精简模式 `.attention-row.brief-open` 切为 5 列 grid（`auto minmax(0,1fr) auto auto 20px`，禁止 flex-wrap 导致第一行折行）并让 `.brief-open > .attention-handle` 以 `grid-column:1/-1; grid-row:2` 整宽显示在第二行）。展开态回复区首项为 `.attention-reply-summary`（完整说明，不与标题重复时渲染），其后仍保持 `.reply-identity-hint` 紧邻 `.attention-reply-line`（`ui-reply-and-expand` 断言）。改 DOM/设置后同步维护 `tests/ui-reply-row-expand.browser.mjs` 与官方 `tests/run-ui-browser-tests.mjs`（现 31 套）。运行行 `.detail-toggle` 在 `.run-extra-actions` 内固定排在 `.run-error-ack-btn` 与 `.merged-ack-btn` 之后（`updateRunRow` 用 `tailOrder` 光标原位校正顺序，仅在顺序错位时 `insertBefore`，避免轮询搬动正确节点吞点击）。

## 项目结构

- `plugin.json`：Mira 插件清单；服务工具为 `get_snapshot`、`apply_batch`、`get_session_targets`、`get_session_items`、`get_attention`、`reply_attention`、`act_attention`、`get_inbox_board`、`act_inbox`、`mark_session`、`archive_session`、`sync_session_model`、`open_chat`、`open_item`、`open_bot_chat`、`set_bot_enabled`。就地回复/处理走宿主正式 `triageAct`（`reply` / `dismiss` / 校验归属且非 high-risk 的 `choose`），不要伪造 `author`/`userToken`。

## 全景会话能力约定（0.9.30）

- 会话未读标记用官方 `setSessionMark`（无直接 ack，靠同一 WS 顺序发 `watchSessionMarks on:true` 读回 `sessionMarks.marks[key]` 校验）；会话归档用 `setSessionArchived`（无 ack，发完同连接 `getSessionRow` 回读 `row.archived`）。两个工具归 `triage` 串行队列。未读列表读取可读本机 `session-marks.json` 的 `people[uid]`（uid 取自 `triageView.view.uid`）。
- 用量成本来自 `getTrafficStats`（`bucket:"week", groupBy:"kind"`），桥接缓存 120 秒。账本里的会话键是不带 `agent:` 前缀的原生 UUID，而 `sessionKey` 带前缀——匹配时必须同时兼容 `key` 与 `slice(indexOf(":")+1)`（全景的 `LP` 规则）。花费显示严格按全景 `rMe`/`bA` 规则：`usd==null` 显示 `—`，部分未计价用 `≥`，绝不把未计价 0 当免费。**0.9.78 起失败缓存 30 秒退避**：`readSessionCostMapCached` 失败时记录 `failedAt`，30 秒内直接返回上次缓存（没有则 `{}`）不再调用 `getTrafficStats`，避免每轮轮询都重新等最长 15 秒；成功仍缓存 120 秒，`resetSessionCostCacheForTests` 同时清 `failedAt`。
- 卡片点击分区约定（0.9.50 建立、0.9.63 零延时修正）：查看模式左侧标题区选择器为 `.bot-title, .bot-avatar`（纯 CSS `body:not(.edit-mode) .bot-head .bot-title { flex: 0 1 auto }` 让 `.bot-title` 紧贴文字宽度，右侧整片空白留给 `.bot-head` 热区，禁止再把它 `flex:1` 拉满整行），单击立即 `void openBotChat(...)` 且 `cancelPendingCardClick()`（要求 `event.detail <= 1`），不得切展开；右侧头部空白限定为 `.bot-head` 内非左侧标题、非按钮区域，**每次 click（含 detail 1、detail 2）都同步立即调 `toggleCardPanels`**（0 延时），双击时两次切换自然抵消，再由 `dblclick` 只调一次 `openBotChat` 且不碰面板状态（分支须放在 `event.detail > 1` 提前 return 之前；编辑模式 `cardClickTimer` / `CARD_CLICK_DELAY_MS` 仅用于编辑模式选卡）。编辑模式 `.bot-line` 单击延时 `openSingleCard` 与双击 `openBotChat` 保持不变。标题区 `click` 在查看模式要求 `event.detail <= 1` 才 `openBotChat` 且查看模式 `dblclick` 跳过 `.bot-title, .bot-avatar`（不用时间防抖，避免误拦键盘连按；编辑模式保持选卡编辑不变），排除选择器含 `button,input,select,textarea,a,label,.card-quick,.run-sessions,.attention-panel,.run-detail-card`。
- 待办「知道了」与置顶约定（0.9.49）：宿主 `triageAct` 的 `dismiss`/`snooze`/`ackMany` 都拒绝或跳过置顶项（`rs(item)` 即 `pinnedAt`）。`actAttentionItem` 对 `dismiss` 必须先自动 `pin pinned:false`（预知置顶先解顶；宿主返回 `error==="pinned"` 兜底解顶后重试 `dismiss` 一次），解顶导致的 `not-found` 视为成功，禁止回退把原始 `code` 拼成 `（pinned）` 展示。`triageErrorMessage` 禁止再拼英文 `（code）`；`ack_many` 只收未置顶 fyi 并如实报告 `skippedPinned`，全置顶返回 `pinned-only`。前端「知道了」成功必须调 `markSessionErrorDismissed(item.sessionKey)` 同步清报错；失败反馈统一走 `makeAttentionFeedback`（中文原因 + 20px `.attention-retry-inline` 重试按钮，合并行 `!open` 也要显示错误行），`submitAttentionAction` 状态带 `actionId`。`.attention-btn.primary` 底色固定用 `rgba(24, 108, 142, 0.10)`（嵌套 `color-mix` 会被部分渲染器画成实心蓝块遮字），自定义 20px 按钮必须写齐 `height/min-height/max-height: 20px`。**0.9.78 起解顶必须可恢复**：原本置顶的 dismiss 成功返回 `unpinned:true` + `wasPinned:true`；解顶后 dismiss 失败（非 `not-found`）或抛异常时自动补偿一次 `pin:true`，成功返回 `pinRestored:true` 并在 message 追加「（已恢复原来的置顶状态）」，失败返回 `unpinned:true, pinRestored:false` 并提示原置顶未恢复，错误码保持原码；`act_inbox` 的 `reopen`/`reopen_many` 支持可选 `restorePinnedIds`（schema 已放行，maxItems 50），对「实际重开成功的 id ∩ restorePinnedIds」逐个 pin，返回 `pinsRestored`/`pinRestoreFailed` 并在失败时追加「其中 N 条置顶未能恢复」。前端撤销时把 `wasPinned` 记入 undo 条目 `pinIds` 并随 reopen 传 `restorePinnedIds`。
- 报错统计与消除约定（0.9.48）：顶部 `updateLiveSummary` 与卡片 pill 统一从排除已归档（`includeArchivedSessions` 为 false 时）且 `isActiveLiveSession` 的集合取数，卡片 pill 用 `sessionRowsForBot(assistant)`，禁止回退用未排除归档的 `runningSessionsFor`；`isActiveLiveSession` 对已消除报错（`isErrorDismissed`）返回 false，`sessionIsActiveForDisplay` 报错要求 `errorSince || updatedAt > 0` 且在 15 分钟窗口内（`errorSince` 在 `sanitizeLiveSessions` 里对报错首次见到时落时间戳/沿用上次 `errorSince`，不要改 `updatedAt` 以免破坏无时间戳会话排序）。所有计入 `counts.error` 的报错会话必须 100% 出现在 `#live-error-panel`（`liveErrorSessions()` 是唯一明细来源，无 `botId` 的独立会话也要在这里可见，不能悄悄丢弃）。消除走本地持久化 `assistant-model-batch.dismissed-errors.v1`（`state.dismissedErrors`），比对 `sessionErrorOccurredAt`（优先桥接 `sessionMeta.failedAt`，回退 `updatedAt`），只允许更晚的新失败重现，不改宿主会话 `runState`、不伪造 ack。
- **话题跳转路由（0.9.74 更新手机原生规则）**：禁止退回 `cli.runJson([..., "chat", "window", "open", ...])`（CLI 写死 `target:"main"` 驱动电脑桌面主窗口）。**手机 `mobile` 壳不注册 `chat.open`/`place.open` 等 ui 命令**（下发必报 `unknown ui command`），因此手机路径（`display==="phone"` 或 `shell==="mobile"`）必须先走 `openMobileNativeViaInteract`：`shellOp` `op:"interact"` 的 `args` 直接为 `{action:"read"|"list"|"click", selector}`（不传 `target`），依次点 `nav button[data-mx-tab="chats"]`、再切「话题 / 全部」筛选、精确点 `[data-chat-thread-item="${room}#${seq}"]`（可用 `list` 返回的精确 `selector` 点击，禁止宽泛 selector），找不到再回退切「全部」点 `[data-chat-room-row="${room}"]` 与 `[data-chat-thread-summary="${seq}"]`。**0.9.78 起筛选标签优先查 `[data-mx-kinds]` 容器内 `role==="tab"` 且文本 `/^话题/`、`/^全部/`（兼容「话题未读」未读角标文本），找不到再回退 `section:nth-of-type(1)`，仍为空则直接点 `[data-mx-kind="thread"]`/`[data-mx-kind="all"]`（宿主真实结构是 `.mx-kinds` 的 `div[role=tablist]`，不是 `<section>`）；只有 `threadViewPresent()` 确认进入话题视图才返回 `ok:true`，未确认一律 `{ok:false, code:"mobile_thread_unverified", error:"已在手机端执行跳转，但未能确认已进入目标话题视图…"}`，禁止再返回 `verified:false` 的 `ok:true` 或 `mobile-room-message-located` 成功路径。** 非 Electron 浏览器网页（`display` 非空且非 `"phone"`、UA 不含 `Electron/`）前端 `openTaskChat`/`openBotChat` 传 `shell:"desktop-client"`（`open_bot_chat` schema 也需放行 `shell`），`desktop-client` 未注册时返回中文「当前网页客户端未注册可跳转的桌面壳，已避免在电脑桌面弹窗…」而绝不回退桌面主窗口；CLI 回退只允许 `shell` 为空且「连接未建立/无 shell 立即失败」类错误，超时与 `desktop-client`/`mobile` 壳永不 CLI 重放。`mobile` 壳在线但定位失败直接返回中文可操作错误（**绝不**回退打开桌面壳窗口、绝不把 `chat.open` 发给 `mobile`）；仅 `mobile` 壳不在线（`noShell`）才回退 `desktop-client` 的 `chat.open`（先试 `${room}#${seq}/thread` 再试 `${room}#${seq}`）。桌面路径仍用 `chat.open`（默认壳 `""` 省略 `shell`、`target:"main"`）。前端 `openTaskChat` 传 `currentSpaceDisplay()`，「会话」按钮用官方 `space.ui.openSession(key)`。工具名保持 `open_chat` / `open_bot_chat` 不变以免新授权。
- 轮询错误宽限（0.9.46）：横幅 `#status-inline-alert` 与摘要「重试中」只读 `state.liveDisplayError / attentionDisplayError`（由 `notePollFailure` 在连续失败 ≥10s 且 ≥3 次时写入，`notePollSuccess` 清零），禁止直接拿原始 `liveError/attentionError` 弹横幅造成短抖动频闪；不支持 `sessions.list` 的硬环境限制与缓存读取保持直接清理/展示。
- 0.9.34 复审约定：顶部摘要与卡片 pill 必须把 `attentionNeedsReply`（`等你处理`）与非回复（`待你看`）分开计数（混合 pill 用 `待你处理 N`）；`pollLiveSessions` 失败禁止清空 `state.liveSessions`（保留上次现场+提示重试）；`get_inbox_board` 偶发失败只做 `inboxBoardRetryAfter` 退避重试（5s 起、上限 30s），禁止一次失败永久置 `inboxBoardSupported = false`；顶栏只保留 4 个图标（搜索/指南/刷新/设置），不再放 `全部收起` 按钮；会话行尾只放 `detail-toggle`（合并行加 `merged-ack-btn`），标未读/归档用详情卡底部 `.detail-unread-btn` / `.detail-archive-btn` 文字按钮调 `performSessionQuickAction`；`.id-chip-placeholder` 宽度 0 高 20px（无编号行标题左移不留 48px 空带）；编辑模式 `.bot-title` 设 `flex: 1 1 130px; min-width: 120px` 保底宽度、不够时 `.bot-head` 换行，禁止 `display:none` 隐藏 `.run-pill`（测试要求它可聚焦）；纸飞机不渲染跟随浮标 `.plane-route-tag`（只留底部 `#flow-toast`）；判断事项/会话竖线类型的依据优先 `sessionItems[key]`，缺失时看 `sessionBadges[key]`（`kind === 'item'`），类型判断与实际合并依据保持一致（仅类型着色，文字不显示编号）；编辑模式下 `.run-sessions-row .run-model` 用 CSS `display: none` 隐藏（卡片上方已有模型行，元素与 textContent 仍保留供测试断言），行首只留「同步此模型/话题/会话」按钮，行高 ≤68px，保证同步模型/跳转按钮挤压时标题仍可见。
- 历史约定（0.9.32）：主界面不渲染「活跃 / 今天 / 含已归档」第二行工具条，不再放顶栏 `全部收起` 图标：固定活跃会话视图（前端不再把 `todaySessions` 合入卡片会话行）；「显示已归档会话」开关放在设置「显示」分组（`#include-archived-toggle`，`.bot-switch`，存 `assistant-model-batch.include-archived.v1`）；`全部收起` 按钮已在 0.9.34 彻底移除（含顶栏图标）。`manualCollapsedAll` 只保留状态字段兼容，不再由按钮置 true，「全部收起」置 `state.manualCollapsedAll = true` 并让 `applyAttentionAutoExpand`/`syncAutoExpandedRuns` 在它为 true 时不自动重开；用户手动点卡片 run/attention pill、切换视图时清除该标志。历史 0.9.30 条目里的「活跃 / 今天」只是版本历史说明，不代表当前界面。

## 同一事项双状态合并约定（0.9.31）

- `pairSessionsWithAttention(sessions, items)` 只在 `view === "all"` 合并：严格 1 对 1，Pass 1 按 `item.itemNo`（或 badge `T-n`）等于会话 `sessionBadges[key].no` / `sessionItems[key].no`；Pass 2 按同命名空间字段匹配（0.9.78 明确）：`item.thread` 只匹配 `sessionThreadNumberFor`（`sessionTasks.thread` / `session.thread`，禁止回退 `taskRecord`），或 `item.taskRecord` 匹配 `sessionMeta[key].taskRecord`；绝不拿 `item.thread` 去和 `taskRecord` 跨类型比较；且双方 `room` 都必须非空且相等（任一方缺 room 不在 Pass 2 合并）。**禁止按裸 `sessionKey` 合并**，否则无法支持跨接替会话且容易误并。
- 运行行网格布局（0.9.38 起）：`.run-sessions-row` 为两列 grid；`.run-sessions-row > .run-sessions-info` 必须保持 `display: contents`（不能把 `title` 和 `meta` 重新包回一个 grid item，否则 meta 被挤进左列、右列第二行空出大片死区），`title` 显式 `grid-column:1; grid-row:1`、`.run-actions` `grid-column:2; grid-row:1`、`.run-sessions-meta` `grid-column:1/-1; grid-row:2`；`.merged-reply-handle` 与 `.run-detail-card` 只用 `grid-column:1/-1` 加自动行号（禁止写死 row:3/4，避免无回复框时产生空行 gap）。
- 轮次与排队靠右分组（0.9.37 引入轮次，0.9.44 重排左右分区）：`.row-turns-chip` 由 `syncAllRowTurnChips()` 原位同步，`sessionMeta[key].turns` 为 `null` 时不显示；0.9.53 起状态软标签上移到第一行（见下条新约定），第二行 `.run-sessions-meta` 子项顺序为 `.run-doing-text`（order 1 弹性 + 13px 左缩进对齐标题文字）、`.run-queue-chip`（4）、`.row-turns-chip`（5）、`.run-extra-actions`（6）靠右成组；精简模式同样标签在标题后，行级 `order` 为 bar 1、title 2、run-status 3、merged-att-state 4…（普通待办 bar 1、attention-title 2、attention-state 3，0.9.55 修正，禁止再把标签排在标题前）。
- 合并行渲染在 `.run-sessions`（`.run-sessions-row.merged-state-row`，`dataset.mergedAttentionId` 记录事项 id），未合并项留在 `.attention-panel`；**0.9.36 起卡片不渲染任何 `.panel-section-label` 分组标题行**（「会话状态 · N / 待办事项 · N / 事项与状态 · N」均已删除，不要再加回；`orderPanelGroups` 只排 `.run-sessions` 和 `.attention-panel` 顺序并清理旧标签；两个面板相邻时靠 1px 浅 `border-top` 分隔）。顶部 `.attention-pill` 只计未合并项。
- 布局：`.bot-content` 为 `display: contents`（仅 `.bot-head` 在第 1 行第 2 列，其余面板 `grid-column: 1 / -1` 与头像左沿对齐，无左侧空白带）。行内标签（`.run-status`、`.attention-state`、`.merged-att-state`）统一 20px 高且必须 `flex: none` 防横向挤字；合并行 `.merged-ack-btn` 复用 `.run-icon-btn` 20×20 无边框样式，不能套 `.merged-quick-btns button` 的 6px 横向 padding 和边框。

## 收件箱整合与任务进度约定（0.9.25）

- 运行会话行是收件箱式两行：第一行前缀为 8px 彩色竖线 `.run-id-slot.tree-bar-chip`（0.9.39 起不再显示编号文字，不要改回 48px 数字徽标）与 `.run-sessions-title-text` + `.run-plan-chip`（`planShort`）+ 排队 chip，第二行 `.run-sessions-meta` 自 0.9.53 起以 `.run-doing-text` 起头（状态标签上移第一行，0.9.53 前在第二行），内容来自 `getTurnFacts` 实时轨迹的当前动作/最近进展，排队阶段显示「排队中」。
- 实时进度来自 `getTurnFacts`（`{sessionKey, ids:[], latest:true, trace:true}`）：`plan` 为 `{done,total,now}`，`summarizeTurnFacts` 生成 `planShort`/`planFull`/`doing`；`chatDelegations` 提供任务 `state`（`working/queued/asking`）与 `under.no` 事项号。
- `callAtomsBatch` 在一条 WebSocket 上并发多个原子请求、按输入下标对齐返回数组（缺响应补 `null`），禁止在循环里各开一条 WS。桥接 `get_inbox_board` 必须带 `sessionQueues`（`queueMonitor.readQueues`）与 `supersededSessionKeys`；UI `pollAttention` 优先走它并保留回退 `get_attention`。
- `act_inbox` 只放行 `pin`/`snooze`/`reopen`/`reopen_many`/`ack_many`：`snooze` 只传未来 `until`（不传 `preset` 给宿主避免污染标签），`ack_many` 在桥接侧也只允许 `bucket === "fyi"` 且宿主 `ackMany` 本身也只收 fyi。置顶事项需先取消置顶才能延后。处理成功用 `reopen`/`reopenMany` 实现 8 秒撤销与「已处理 / 已延后」捞回，并配合 `handledAttentionAt` 防闪回。
- 事项视图筛选 `state.inboxView`（`all/action/running/snoozed/recent`）仅内存态、每次打开默认 `all`；`snoozed`/`recent` 显示独立面板（隐藏 Bot 列表与空闲尾部说明）；`guide-pane-concepts` 必须保留 `grid-template-columns: minmax(0,1fr)` 防 `min-width` 表格撑爆弹窗。
- `pro.mira/ui/app.html`：单文件插件页面，CSS/JS 内联，无 CDN、无 ES module import。
- `pro.mira/bridge/bridge-core.mjs`：读取 Bot/会话、预检、保存与单会话模型同步。
- `pro.mira/bridge/server.mjs`：本地 MCP 桥接，只接受 `mira-plugin-service` 客户端，并从插件根目录的 `plugin.json` 读取真实版本。
- `tests/bridge-core.test.mjs`：桥接单元测试，所有写入都走假 CLI；`tests/ui-*.browser.mjs` 是隔离浏览器回归。

## Mira 模型层级（已核实）

模型分三层，不要混用：

1. **Bot 默认模型**：`ChatAssistant.model` / `effort`，用宿主原子 `chatAssistants` 读、`chatAssistantsSave` 写；插件当前通过本地 `mirasim ui-cli` 调这两个原子。
2. **会话覆盖模型**：宿主按 `sessionKey` 保存的 `modelOverrides`，用原子 `setSessionModel` 写，字段为 `sessionKey`、`model: string | null`。
3. **Agent 默认模型**：设置里每个 Agent 的默认模型；Bot 没有填 `model` 时才轮到它。

关键事实：

- `setSessionModel` 传 `model: null` 或空串会删除会话覆盖，返回 `{ok:true, model:null}`；传具体模型会写覆盖并**清除该会话的 effort 覆盖**。
- 宿主按目标模型校验 `effort`：换 Agent/模型但未显式选强度时，若 Bot 原强度不在新模型菜单，`chatAssistantsSave` 返回 `effort:not-offered`。插件预检用 `kept-effort-not-on-model` 先行拦截，UI 的 `settingCompatibility` 保持同一判断，不要改回静默保留。
- 没有持久化的 `inherit` / `followDefault` 字段；`followDefault` 只在私聊派发代码里临时计算，不落盘、不向插件 SDK 暴露。
- 没有批量“把所有会话设为继承”的接口；只能枚举会话后逐个写。
- 没有可用的 `setSessionEffort` 原子来恢复会话强度覆盖。凡涉及会话同步或单会话“同步此模型”，UI 必须明确提示强度覆盖会被清除，不能把“只改模型”说成完全无副作用。

## 发送时怎么取模型（已核实）

- **Bot 私聊（chat 模式）**：每次派发重新读 Bot 当前 `model`；Bot 没填模型时走 `followDefault` 并调用 `forgetModel` 清掉会话覆盖，改用 Agent 默认。因此私聊下一条会跟最新 Bot 默认。
- **新派发任务**：派发时读 Bot 当前模型；执行后 `rememberModel` 把当时模型写进该会话覆盖。新任务继承一次。
- **已派发任务**：优先用会话自己的覆盖，后续 Bot 改默认不会自动跟。
- **错误停住的任务**：任务因错误停住且 Bot 之后保存过，下一条或下一次重试会重新取 Bot 设置。
- **正在跑的轮次**：本轮不受影响，下一轮才按新设置。

## 任务会话与发起 Bot（已核实）

`mirasim ui-cli sessions --limit N --full` 的会话行里，任务信息在 `task`：

- `task.dispatcher`：发起 Bot，格式 `ai-<botId>`。
- `task.assistant`：执行 Bot；**当执行 Bot 与发起 Bot 相同时会省略**。因此判断执行 Bot 必须用 `task.assistant || task.dispatcher`。
- `task.requester`：发起人；`task.origin`：来源房间/消息；`task.doerDm`：执行 Bot 的私信位置。

时间字段：

- `updatedAt`：会话最后活动/保存时间，毫秒 epoch；同步范围用它判断。
- `sentAt`：最后一次 prompt/轮次开始时间，不是完成时间。
- `seatAt`：侧栏入座时间，不是活动时间。
- `updatedAt` 缺失或非正数：会话时间不可确认，直接排除，不进入预选。

会话同步只按**执行 Bot**匹配，发起 Bot 不参与同步；不要把 `task.dispatcher` 当成执行者。

## 插件 SDK 边界（已核实）

- 页面 SDK 的 `space.*` 只有 `session:read` / `session:activity` / `session:prompt`：`space.session.info/send`、`space.sessions.list/watch/avatar`；没有模型读写，也没有 `chatAssistants*`。
- 桥接白名单只有 `session.info`、`session.send`、`sessions.list`、`sessions.avatar`。
- 当前插件改 Bot/会话模型走本机 `mirasim ui-cli` / 本机 WebSocket 原子，不是插件页面 SDK。这属于本机宿主协议，版本变动风险由插件承担；不要把内部实现写成“官方插件接口”。

## 会话同步的约定

- 默认勾选“同步更新近期活跃会话模型”，并预选时间范围内模型不同的候选会话；用户可取消总开关或逐个取消。时间范围为滑杆（`#session-range` `type=range`）0.1–24 小时、步进 0.1 小时、默认 0.5 小时（30 分钟），不提供不限时间的全历史范围。
- 同步开关、当前配置提示、时间范围与候选会话列表只放在右上角设置面板；主界面底部不显示同步勾选和配置提示。
- 只预选时间范围内、所选执行 Bot 名下且目标模型真实不同的任务；时间不可确认的会话不纳入。切换范围、增减勾选、改 Bot/模型时实时显示“预计更新 N 条”，只计实际会变化且已勾选的会话。
- 每个会话写它**执行 Bot** 的目标模型；不同 Bot 写不同模型。未勾选的会话保留原模型；模型已经一致的会话跳过。
- 写入前重新读取会话；若会话模型在快照后变了，按“已变化”跳过，避免覆盖用户手动选择。写入前再按 `updatedAt` 核一次时间范围；范围外的会话不写，按跳过报告。
- 结果必须分别报告 Bot 已保存数、会话成功数、会话跳过数、会话失败项。
- 这是一次性同步，不是永久继承；每次改 Bot 模型后要再同步一次。单次最多读取/同步 300 个任务会话，超过时按时间范围收紧。
- 单个运行会话的“同步此模型”复用同一套预检、写入与回读路径（桥接 `sync_session_model`）；同步中禁用防重复，成功原位更新模型并提示强度覆盖已清除，失败原位显示原因并允许重试。
- 测试只用假 CLI/假会话；不要对用户真实会话调用 `setSessionModel`、`apply_batch` 或 `sync_session_model`。
- **0.9.78 起单会话同步必须先读真实会话**：`sync_session_model` 不再信任快照里的旧 session，总是 `readRawSessions` 后按真实 `model/updatedAt/lastActivityAt/botId` 重建 `workingSnap.sessions` 再预检；读列表抛错返回 `session-list-unavailable`（不写）、列表无该 key 返回 `session-not-found`；真实模型已等于目标时返回 `{ok:true, unchanged:true, effortCleared:false, message:"会话当前已是目标模型，未做修改（会话强度覆盖保持不变）"}`，**不调用 `setSessionModel`**（避免把继承覆盖固化成显式覆盖），前端展示「已是此模型（强度覆盖未变）」。
- **0.9.78 起批量保存逐项容错 + 时间预算**：`applyUpdates` 的 `saveOne` 用 try/catch，单个 Bot 抛异常记为失败项（`results` 中 `ok:false, code:"save-failed", reason`）并继续；接受 `maxDurationMs`（默认 240000，小于 `apply_batch` 300s 工具超时）与 `nowFn`，超预算时剩余 Bot 记 `code:"batch-time-budget"` 结果项、剩余会话记入 `sessionSkips`，返回 `partial/stoppedEarly/timeBudgetExceeded`；`applied`/`savedCount` 必须是实际成功数（`results.filter(ok===true)`），UI 结果框按 `applied` 报告「已成功保存 N 个」、从 `results` 的 `batch-time-budget` 行统计「N 个 Bot 因时间预算未写入」、失败原因列表取 `results` 中 `ok:false` 行（去重后再合并 `problems/sessionFailures`）。`server.mjs` 的 `apply_batch` 必须 `try/finally` 删除快照，意外抛错返回 `apply_batch_failed` 中文提示，不得只抛裸 `bridge_error`。

## 运行状态、模型显示与布局

- 运行状态以 host 真实 `status` 为准：绿=运行中，橙=等待用户处理，红=报错。Mira 目前只提供粗粒度状态（running / waiting / error / idle），不提供具体报错原因或等待类型时，界面只展示可确认的信息，不编造原因。
- 被新会话接替（`session-succession.json` `switchedTo`）或同任务线程已有更新会话的旧 sessionKey 由桥接计算进 `supersededSessionKeys`（快照、`get_session_targets`、`get_attention` 下发），页面从 `liveSessions` 和展示中剔除；未接替报错保留窗口为 15 分钟（`RUN_ERROR_FRESH_MS`），不要改回 24 小时。
- 等待和报错状态可点击直达对应会话；卡片汇总仍原位更新，不整页重绘、不抢键盘焦点、不重置下拉或列表滚动位置。实时轮询也不改用户真实配置。
- 运行行比较会话当前实际模型与当前有效目标模型：一致时隐藏模型名且不显示“同步此模型”；不一致时才在“同步此模型”旁显示当前模型。没有有效目标模型时不显示同步入口。
- “同步此模型”是否显示必须按真实模型差异判断，不能被草稿 dirty 状态、别名/前缀/空白或原始字符串格式差异误触发；比较前按模型规范标识归一，只有真实不同才显示并允许写入。**0.9.78 起 `normalizeModelId`（桥接与 `app.html` 各一份，必须保持一致）只做去空白/零宽字符/小写，禁止再剥离 `account:<xxx>~` 前缀**——`account:A~m` 与 `account:B~m` 是不同的模型（不同账号路由），跨账号不得判为相同；空值与同值判断统一用 `sameSessionModel`（trim 相等或 `modelsSame`）。`modelFamilyId`/`collapseModelVariants` 仍可按 `profile|account` 前缀折叠下拉显示，但不得用于“是否需要同步”的真实差异判断。
- 运行会话关联的 `T-xx` 事项 chip 保持轻量紧凑；悬停显示完整事项标题，点击打开对应事项卡片，不新增常驻事项区。
- 卡片布局默认单列，面板拉宽也不自动变多列；设置中提供多列开关，默认关闭并持久化到插件 storage。窄屏/手机即使开启了多列，也强制单列。
- 多列列数按面板容器宽度判断，不按窗口宽度；切换开关原位生效，不刷新整页，保留滚动位置、展开状态与已输入草稿。

## 视觉与交互约定

- 卡片展开内容布局：`.bot-content` 用 `display: contents`（不改变 DOM 父子与 `orderPanelGroups` 的父节点逻辑），只有 `.bot-head` 在第 1 行第 2 列与头像并排；分区标签、`.run-sessions`、`.attention-panel`、模型行一律 `grid-column: 1 / -1` 且 `padding-left: 0`，左边缘与头像左沿对齐，不在头像下方留左侧空白带。

- 触屏 `pointer: coarse` 严禁再写全局 `button { min-height: 42px }` 或给 `#refresh` 单独 `min-height: 44px`（会把行内编号徽标、话题/会话按钮撑成大灰块）；只给 `.action-pane`、预设等表单主按钮放大触控热区，行内所有外框控件（编号徽标、状态标签、排队 N、话题/会话、知道了、快捷短语）统一 20px 等高且不依赖 pointer: coarse（触屏 media 块内不得再覆写高度），回复输入框+发送 25px、分段/筛选 chip 24px、预设 28px、下拉 32px、底部按钮 30px，顶栏四个图标按钮等高 30/32px 且圆角 5px、分段选中态轻底无重描边。主题变量（`--card`/`--border`/`--primary` 等）由宿主运行时注入，页面用 `:where(:root)` 零优先级兜底；隔离测试若验证边框宽度须确保 `--border` 已定义。运行行标题前 `↪` 前缀展示时去掉，`排队 N` chip 放第二行 `.run-sessions-meta` 而非第一行标题内。

- 小圆角、轻边框：控件约 4px、卡片/浮层约 6px；禁止 999px 胶囊大圆角、厚重大边框和大面积白底圆角按钮框；头像和状态小圆点保持圆形。
- 运行会话行的跳转按钮统一使用「话题」「会话」文案：有任务卡片位置时显示「话题」，点击仍打开任务话题卡片，`title` 可保留“打开任务话题”的完整说明；普通会话只显示「会话」。两者统一浅色中性样式与点击热区，彼此不再一蓝一白；保留键盘 `focus-visible`，不残留鼠标点击焦点蓝框。只有强调动作（如“同步此模型”）和状态语义（等待橙/报错红）使用强调色。
- 标题栏左侧用插件自身品牌 SVG（`#brand-mark`），右侧顺序为搜索、指南、`#refresh` 刷新图标按钮、设置齿轮（设置使用传统齿轮 SVG）。设置面板集中放同步设置（纯净与编辑模式均显示，纯净模式只显示开关、滑杆与说明）与显示开关，底部显示当前版本与运行方式。
- 行首前缀（0.9.39 起替代 48px 编号块）：统一 `.tree-bar-chip`（按钮宽 12px、高 20px、`margin-right:-4px` 使净占位仍为 8px，内部 `.tree-bar-line` 6×18px 圆角 2px，0.9.76 起加宽视觉与热区）。`kind-item`（事项，蓝 `#5b8def`）保留兼容类 `.run-item-chip`，`kind-session`（会话/任务记录，青绿 `#3fb39a`）保留 `.run-task-chip`；所有会话行与待办行都渲染竖线不空占位，标题统一左对齐；不显示数字文本，`dataset.ref` / `title` / `aria-label` 存完整编号，详情卡 `.detail-tags` 加 `refTagLabel()` 编号标签，竖线可点击打开对应话题/会话。
- `#guide-overlay` 用 `setGuideTab("concepts" | "model")` 双标签：默认打开 `#guide-pane-concepts`（Bot/任务/事项/会话/Triage 与 T 号、# 任务记录号关系图解），模型教程在 `#guide-pane-model`（隐藏时不可参与主界面选择器断言）。
- 工具栏 `.list-toolbar` 左组 `#mode-switch` 为「纯净模式 / 编辑模式」双标签（`#view-mode-toggle` 文案恒为「纯净模式」、`#edit-mode-toggle` 经 `setEditMode` 互斥切换，`state.editMode` 每次打开默认 false 不持久化）；0.9.41 起已移除 `#bot-scope-row`（全部 BOT / 相关 BOT）与 `bot-scope.v1`，0.9.61 起卡片范围完全由 `#inbox-view-bar`（全部/待处理/进行中/已延后/已处理）决定，不要再加回 `bot-scope-*` 控件或主 Bot 强制固定显示旧规则。非编辑隐藏模型配置行、`.action-row`（除纯净模式仍显示的操作入口外按 `body:not(.edit-mode) .action-row { display:none }` 规则）、卡片启停开关与拖动把手。读取失败用 `#status-inline-alert` 单条提示 + 重试，不给每卡挂「状态未知」pill。
- 展开区域的运行会话与待办事项按 `orderPanelGroups` 排列，**0.9.36 起不渲染任何 `.panel-section-label` 分组标题行**（仅靠相邻面板 1px 浅 `border-top` 分隔）；卡片内 `.run-sessions` 与 `.attention-panel` 全部展开、`max-height: none` 且不设内部纵向滚动条，由外层 `.scroll-area` 滚动。面板排序用 `orderPanelGroups` 只在位置不对时 `insertBefore`，禁止每次刷新无条件 `append` 搬动已就位面板（会吞掉 mousedown→mouseup 点击并打断输入）。只读模式 `loadNow` 允许 `patchCardsInPlace` 原位更新以防输入框丢焦点。
- 桥接轮询原子（`triageView`/`triageAct`/`chatHistory`/`sessions`）在 `createCli.trySocket` 走 WebSocket 直连，不为轮询起 CLI 子进程；`server.mjs` 用 `toolConcurrencyLane` 分流——`model` 写队列、`triage` 写队列各自串行，其余只读工具并发执行不排队。前端 `handledAttentionAt` 15 秒防闪回守卫配合 `attentionPollQueued` 强制补拉。**0.9.78 传输稳健性**：`socketRoundTrip` 对 `type:"error"` 帧只在 `reqId` 或 `clientRef` 双方都存在且不等时忽略，否则立即用真实 message 失败而不是等满 timeout；`runJson` 的 `trySocket` 抛错时先清 `cachedPort`，写 atom（`chatAssistantsSave`/`setSessionModel`/`triageAct`/`setSessionMark`/`setSessionArchived`/`shellOp` 与 CLI 写子命令）**绝不自动 CLI 重放**并抛中文「连接中断，未自动重试写操作以防重复提交」；只读 atom/子命令重新 `resolvePort(true)` 后替换 `--port` 回退 CLI 一次；`apply_batch`/`sync_session_model` 使用新解析端口而不是 10 分钟前的 `snapshot.port`。`sessions.watch` 回调**不得重置 `lastLivePoll=0`**：窗口外立即拉，窗口内用 `scheduleWatchLivePoll()` 合并排一个到期尾部补刷（≤2.5s），既防请求风暴又不丢最后状态。
- 「待我处理会话自动展开」用独立键 `assistant-model-batch.attention-auto-expand.v1`，默认 true（未设置过的老用户也为 true），与运行自动展开分开；关闭时不强制展开并尊重手动折叠。
- 图标严格按宿主 `Byn` 规则在 `resolveAssistantIconSpec` 中实现：有效显式 `face` > `avatarUrl`（桥接从 `chat/blobs/sha256/<前2>/<后62>` 读出的同源 data URL）> Mira Bot 专用蓝脸（`MATRIX_FACE_SVG`，来自宿主 `ra` 组件 `Bvn` 路径与 `#2a58c0` 配色）> 模板默认脸（20 项 `templateFaces` 映射，按 `id` 及去 6 位后缀查）> 对 `id` 做 FNV-1a 哈希取前 16 脸。宿主 `space.sessions.avatar` 只返回自定义图片字节、对纯 face Bot 返回 null，不要再用它决定脸型；`MIRA_FACES` 几何来自宿主 `rS`/`y_` 不要手改。
- 每行按该会话实际可用的跳转目标显示入口，不渲染必然失败的入口；入口的可见文案与打开目标保持上节约定。
- 新增按钮/提示必须说明副作用，尤其是“清除强度覆盖”。同步成功类 `runSyncStates` ok 提示 4 秒自动清除（`scheduleRunSyncOkDismiss`），失败提示保留到重试或下一次操作。
- Bot 拖动顺序保存在 `space.storage` 的 `assistant-model-batch.bot-order.v1`；Mira 当前没有官方 Bot 排序接口，不要改宿主 Bot 顺序。预设同样只存插件自己的 storage，不写入 Bot 配置，不要随意重命名已有存储键。

## 任务流转动画与提示

- 纸飞机表示跨 Bot 任务流转：任务交接时从发起 Bot 飞向执行 Bot，完成时反向飞回；同一 Bot 自己执行不飞。
- 造型（0.9.33 起）为手绘简笔画卡通纸飞机：统一用 `PLANE_DOODLE_SVG`（纸白 `#fffdf8`、浅蓝 `#d8ebff`/`#bcd8ff`、深灰蓝 `#2f3d59` 描边，外层 `<g>` 带 `stroke-linecap/linejoin="round"`），外层 `.plane-token` 透明无圆底、无重投影；不要改回深蓝几何块或蓝色圆底。
- 转向与轨迹（0.9.35 约定）：`posAt(p)` 用三次贝塞尔（控制点沿弦随机比例 `l1/l2` 加沿法向（向上或竖向随机左右侧）的独立随机拱高 `liftA/liftB`（`maxLift` 按视口余量封顶），叠加正弦微摆与起飞小跳，允许转弯处机身自然侧倾过 90° 但机头永远对准切线），瞬时速度用 `posAt(p±0.0035)` 中心差分求得，**禁止退回单帧位移差分或把俯仰 clamp 在 ±38°**。`dirSign` 一趟固定（`|dx|≥24` 取 `sign(dx)`，竖向卡片去程 1 回程 -1，且竖向时落点 x 加 `dirSign·(10~26)` 保证有前向分量），`--flip` 固定写一次，角度公式 `dirSign>0 ? atan2(vy,vx) : atan2(-vy,-vx)` 并包进 `(-180,180]`（水平飞行段恒在 ±75° 内不倒立）；尺寸包络 `0.38 + 0.9·sin(πp)`（起止小、中段大，opacity 首尾 `smooth01` 淡入淡出，`progress=1` 直接 `cleanupNow` 不在末尾补定时器）。方向由 `--flip` 在 `.plane-flip` 内做固定水平镜像，外层 `.plane-token` 承担 `rotate(pitch)` + `scale`；三段卡通节奏改为起飞淡入小跳、中段放大滑翔、末段缩小淡出落点。上下单列接近垂直对齐（`|dx|<80`）时去程向右绕弧、回程向左绕弧（`dirSign` 由水平位移或 `isReturn` 兜底决定），形成分流闭环而不是原路倒退。尾迹用最近 15 帧轨迹点画圆点短尾迹（不画全程长线），粒子 `.plane-doodle-puff` 与 `.plane-landing-ring` 在 `cleanupNow` 和 `clearPlaneElements` 里一并清理。切回面板或原位刷新时不能被清掉，也不重播历史任务。
- 尊重 `prefers-reduced-motion` 和设置中的流转动画开关；关闭动画时只显示短暂文字提示。首次打开可补播当前正在运行的跨 Bot 任务，不重放已有历史。
- 流转提示框悬浮在面板底部模型选择区下方，不能遮挡下拉与底部操作；自动消失，保留任务话题入口供必要时点击。

- 卡片运行小标签（0.9.40）：`appendRunPill` 的 `.run-label` 纯运行显示 `运行 N`，混合显示 `运行 X · 等待 Y / 报错 Z`，禁止再拼 `itemSuffix` 或 `T-xx` 编号上按钮面；具体事项编号只放 `pill.title` 悬停说明。

- 版本提示（0.9.45 起）：不再使用独立升级横幅 `#version-notice`（HTML 已删，禁止恢复）；升级未读只显示 `#version-update-dot` 小红点，打开 `#version-popover` 时调 `persistSeenVersion` 并清除 `versionUpdatePending`。`#header-version` 保持 `border:none; background:transparent` 纯文字，不要改回胶囊框/底色；`PLUGIN_CHANGELOG` 条目必须带真实 `releasedAt: "YYYY-MM-DD HH:mm"`，弹窗 `<time class="version-entry-time">` 展示。

## 版本信息与本机生效

- 标题右侧显示轻量版本号，点击打开版本与更新说明浮层；升级到未看过的新版本时显示一次小红点和一次性提示，关闭后记住该版本，首次安装不误报升级。使用 `assistant-model-batch.last-seen-version.v1` 记录已读版本。
- 真实版本从 `plugin.json` 读取（桥接随快照返回），不要在页面里另写一份“当前版本”常量；更新说明（页面内置 changelog）用用户能理解的中文写用户可见变化，新增版本时同步更新。
- 区分本地安装版 `assistant-model-batch@direct`（安装缓存副本）和 dev 调试挂载（工作区带 `.git`，支持热更新）。本地安装版更新后，用户已打开的旧页面不会自动变成新版本，需关闭重开页面，必要时重启 Mira；设置底部显示运行方式，便于排查。
- 首次成功读取后把快照缓存到 `assistant-model-batch.snapshot-cache.v1`；再次打开或手动刷新先显示缓存卡片，再后台静默刷新并原位更新，不白屏、不重置滚动/展开/下拉，顶部仅给“更新中…”的轻提示。首次无缓存时正常加载。
- 版本号沿用当前 `0.9.x` 的 patch 递增实践：常规功能、修复、文案与素材更新都升 patch（如 `0.9.13` → `0.9.16`）；出现不兼容变更、需要用户迁移的数据/接口调整或跨代结构调整时才升 minor；major 只用于长期稳定后的重大不兼容版本。发布时保持 `plugin.json`、README、页面 changelog、内置指南和 `docs/user-guide.md` 一致。

## 页面与发布

- 页面是单文件、无构建；图片使用 `pro.mira/` 内资源。不要引入外部 CDN 或运行时构建依赖。
- 发布前运行 `mirasim-publish plugin check .`，需要安装包时再 `pack`。发布前核对各文档中“是否改已有会话”“清除强度覆盖”“默认时间范围”等表述一致，并确认市场素材与当前界面/定位一致。
- 市场发布依赖公开 GitHub 仓库、`mira-plugin` topic、每个版本一个 tag 和人工审核；本地先完成测试、校验与打包。未明确要求时不 push、不打 tag。
