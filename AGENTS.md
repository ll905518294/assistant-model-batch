# Bot 模型批量设置：项目约定

本文件面向在这个仓库里工作的 Agent。先读这里，再改代码；项目现状以本机 Mira 0.0.935+ 的实际接口为准。

## 交付与验证

- 用中文写提交信息、说明和用户可见文案；代码标识符保留英文。
- 修改后至少运行：
  - `node tests/bridge-core.test.mjs`
  - `mirasim-publish plugin check .`
- 需要更新可安装包时运行 `mirasim-publish plugin pack . dist-plugin`；不要手改 `dist-plugin`。
- 新增或修改桥接逻辑必须补 `tests/bridge-core.test.mjs` 的隔离测试，用假 CLI/假会话，不对真实用户会话发一轮同步。
- 运行列表的“任务话题”按钮使用独立的 `chat-action` 类，不复用全局 `primary` 按钮类，避免文字与背景同色。`tests/ui-run-actions.browser.mjs` 的 `runActionsBrowserTest(page)` 可用 ego-browser 在隔离页面运行，覆盖明暗主题、悬停、焦点和两个入口的模拟调用；不访问真实会话。
- 运行列表的“任务话题”按钮和“会话”按钮要区分；前者打开助手的任务话题卡片，后者打开执行会话。每行按该会话实际可用的跳转目标显示入口：没有任务卡片位置（如普通助手会话）时只显示“会话”，不能渲染必然失败的“任务话题”。实时轮询只能原位更新运行状态，不能整页重绘，也不能重置下拉或列表的滚动位置。
- 右上角设置按钮使用传统齿轮 SVG（不是指纹或滑杆）；图标顺序固定为搜索、指南、设置。
- 发布前核对 `plugin.json` 版本、README、内置指南和 `docs/user-guide.md` 的“是否改已有会话”表述一致。

## 项目结构

- `plugin.json`：Mira 插件清单；服务工具为 `get_snapshot`、`apply_batch`、`get_session_targets`、`open_chat`、`open_bot_chat`、`set_bot_enabled`。
- `pro.mira/ui/app.html`：单文件插件页面（无 CDN、无 ES module import）。
- `pro.mira/bridge/bridge-core.mjs`：读取 Bot/会话、预检、保存、同步。
- `pro.mira/bridge/server.mjs`：本地 MCP 桥接；只接受 `mira-plugin-service` 客户端。
- `tests/bridge-core.test.mjs`：桥接单元测试，所有写入都走假 CLI。

## Mira 模型层级（已核实）

把模型分成三层，不要混用：

1. **Bot 默认模型**：`ChatAssistant.model` / `effort`，用宿主原子 `chatAssistants` 读、`chatAssistantsSave` 写；插件当前通过本地 `mirasim ui-cli` 调这两个原子。
2. **会话覆盖模型**：宿主按 `sessionKey` 保存的 `modelOverrides`；用原子 `setSessionModel` 写，字段是 `sessionKey`、`model: string | null`。
3. **Agent 默认模型**：设置里每个 Agent 的默认模型；Bot 没有填 `model` 时才轮到它。

关键事实：

- `setSessionModel` 传 `model: null` 或空串会删除会话覆盖，返回 `{ok:true, model:null}`；传具体模型会写覆盖并**清除该会话的 effort 覆盖**。
- 宿主按目标模型校验 `effort`：换 Agent/模型但未显式选强度时，若 Bot 原强度不在新模型菜单，`chatAssistantsSave` 会返回 `effort:not-offered`。插件预检用 `kept-effort-not-on-model` 先行拦截，UI 的 `settingCompatibility` 保持同一判断；不要改回静默保留。
- 没有持久化的 `inherit` / `followDefault` 字段；`followDefault` 只在私聊派发代码里临时计算，不落盘、不向插件 SDK 暴露。
- 没有批量“把所有会话设为继承”的接口；只能枚举会话后逐个写。
- 写入会话模型会清除该会话的推理强度覆盖；没有可用的 `setSessionEffort` 原子来恢复。凡涉及同步，UI 必须明确提示，不要把“只改模型”说成完全无副作用。

## 发送时怎么取模型（已核实）

- **Bot 私聊（chat 模式）**：每次派发重新读 Bot 当前 `model`；Bot 没填模型时走 `followDefault` 并调用 `forgetModel` 清掉会话覆盖，改用 Agent 默认。因此私聊下一条会跟最新 Bot 默认。
- **新派发任务**：派发时读 Bot 当前模型；执行后 `rememberModel` 会把当时模型写进该会话覆盖。新任务继承一次。
- **已派发任务**：优先用会话自己的覆盖，后续 Bot 改默认不会自动跟。
- **错误停住的任务**：任务因错误停住、且 Bot 之后保存过，下一条/下一次重试会重新取 Bot 设置（T-5214）。
- **正在跑的轮次**：本轮不受影响，下一轮才按新设置。

## 任务会话与发起 Bot（已核实）

`mirasim ui-cli sessions --limit N --full` 返回的会话行里，任务信息在 `task`：

- `task.dispatcher`：发起 Bot，格式 `ai-<botId>`；历史任务持久化这个字段。
- `task.assistant`：执行 Bot；**当执行 Bot 与发起 Bot 相同时会省略**。
- 因此判断执行 Bot 必须用：`task.assistant || task.dispatcher`。
- `task.requester`：发起人；`task.origin`：来源房间/消息；`task.doerDm`：执行 Bot 的私信位置。

时间字段：

- `updatedAt`：会话最后活动/保存时间，毫秒 epoch；同步范围用它判断。
- `sentAt`：最后一次 prompt/轮次开始时间，不是完成时间。
- `seatAt`：侧栏入座时间，不是活动时间。
- `updatedAt` 缺失或非正数：会话时间不可确认，直接排除，不进入预选。

已核实样例：

- `codex:cd05f06c-96ea-4008-85f2-32bc4f359b0e`：`task.dispatcher = ai-matrix`，`task.assistant = ai-developer-uvjoiv`，说明主 Bot 发起、产品研发执行。
- `codex:c4122910-99a8-4e87-a468-b3d0320c6427`：`task.dispatcher = ai-matrix`，无 `task.assistant`，说明主 Bot 自己执行。

同步逻辑只按**执行 Bot**匹配；发起 Bot 不参与同步。不要把 `task.dispatcher` 当成执行者。

## 插件 SDK 边界（已核实）

- 页面 SDK `space.*` 只有 `session:read` / `session:activity` / `session:prompt`：`space.session.info/send`、`space.sessions.list/watch/avatar`；没有模型读写，也没有 `chatAssistants*`。
- 桥接白名单只有 `session.info`、`session.send`、`sessions.list`、`sessions.avatar`。
- 当前插件改 Bot/会话模型走的是本机 `mirasim ui-cli` / 本机 WebSocket 原子，不是插件页面 SDK。这属于本机宿主协议，版本变动风险由插件承担；不要把内部实现写成“官方插件接口”。

## 会话同步的约定

- 默认勾选“同步更新近期活跃会话”，并预选最近 30 分钟内模型不同的候选会话；用户可取消总开关或逐个取消会话。
- 同步开关、当前配置提示、时间范围与候选会话列表放在右上角同步设置面板；主界面底部不显示同步勾选和配置提示。默认「最近 30 分钟」，可改为「最近 10 分钟」或「最近 1 小时」；不提供不限时间的全历史范围。
- 只预选时间范围内、所选执行 Bot 名下、且目标模型不同的任务；时间不可确认的会话不纳入。
- 切换范围、增减勾选、改 Bot/模型时，页面实时显示“预计更新 N 条”，只计实际会变化且已勾选的会话。
- 每个会话写它**执行 Bot** 的目标模型；不同 Bot 写不同模型。
- 未勾选的会话保留原模型；模型已经一致的会话跳过。
- 写入前重新读取会话；如果会话模型在快照后变了，按“已变化”跳过，避免覆盖用户手动选择。
- 写入前还要按 `updatedAt` 再核一次时间范围；范围外的会话不写，按跳过报告。
- 结果必须分别报告：Bot 已保存数、会话成功数、会话跳过数、会话失败项。
- 这是一次性同步，不是永久继承；每次改 Bot 模型后要再同步一次。
- 测试只用假 CLI/假会话；不要对用户真实会话调用 `setSessionModel` 或 `apply_batch`。

## 页面约定

- 页面是单文件、无构建；所有 CSS/JS 内联，图片用 `pro.mira/` 内资源。
- 新增用户可见中文时，同时考虑英文/日文？当前页面只有中文文案；按现有风格即可。
- 新增按钮/提示必须说明副作用，尤其是“清除强度覆盖”。
- 不要把大列表一次性渲染成不可滚动区域；任务会话列表限制高度并可滚动。
- Bot 拖动顺序保存在插件 `space.storage` 的 `assistant-model-batch.bot-order.v1`；Mira 当前没有官方 Bot 排序接口，不要改宿主 Bot 顺序。

## 发布

- 功能版本按 minor 递增；当前 0.9.x 线。
- 市场发布需要公开 GitHub 仓库、`mira-plugin` topic、每个版本一个 tag，并人工审核；本地先 `plugin check`/`pack`。
- 不主动删除或回滚其他线程的改动；提交只 add 本任务明确文件。
