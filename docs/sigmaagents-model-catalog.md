# SigmaAgents 模型目录核验（2026-12-29）

## 结论

缺项发生在 SigmaAgents 的 ACP 接入层，插件来源过滤和去重没有再减少模型。不能仅把桌面 API 的模型名补进下拉：原 ACP 对缺失模型的选择会返回 `model not found`。

21:24（北京时间）的只读核验：

| 入口 | 模型数 | 说明 |
| --- | ---: | --- |
| SigmaAgents 正在运行的本机服务 `GET /api/model` | 145 | `enabled` 的聊天目录，完整 ID 去重后仍为 145 |
| Mira `getCatalog(acp-sigmaagents)` / 插件快照 | 31 | 完整 ID 去重后仍为 31，全部 `direct` |
| 插件按 `account`（本机账号）过滤 | 31 | 排除数为 0，`ownLegRefused` 为 false |

两个目录中有 30 个相同 ID：ACP 缺少 115 个 API 模型，同时保留 1 个已不在实时 API 中的旧模型组。当前 SigmaAgents Bot 的 `credit` 是 `account`；核验未修改其来源或默认模型。数量是当时快照，目录可随后变化。

## 调用链与边界

- 插件 `bridge-core.mjs` 通过 `getCatalog` 读取 Mira 的 ACP 目录。
- Mira 从 `~/.mirasim/bin/sigmaagents-acp.js` 启动 SigmaAgents，再读取 ACP `session/new` 的模型配置选项，并缓存到 `agent-models/custom/acp-sigmaagents.json`。
- 当前 SigmaAgents 2.6.7 的 ACP 实现内部启动独立 `serve --stdio --port 0`，不复用桌面正在使用的本机服务。所加载目录与桌面服务不同。
- 重新读取目录后仍有差异；不是插件截断、额度来源过滤或完整 ID 去重导致。没有证据表明需要改共享权限。
- 在独立临时目录、无 prompt 的测试会话中，原 ACP 选择 `thape/qwen/qwen3.6-35b-a3b` 返回 `model not found`。没有模型推理调用或真实业务会话同步。
- 仅添加桌面官方文档中的 `OPENCODE_CONFIG_DEFAULTS_DIR` 可以让该 THAPE 模型被 ACP 接受，但不能使两个目录一致，因此没有把这个不完整方案安装到用户接入。

## 双通道落地（2026-12-29 晚间）

按用户确认保留本机账号/ACP 通道，并复用 Mira 现有 BYOK/profile 实现 API Key 通道：

- `acp-sigmaagents` 在 Mira 宿主中追加 OpenCode 兼容能力与 `C3i` BYOK 注入；`routeChoiceAgents` 加入该 Agent。
- 前端来源选择对该 Agent 只显示“本机账号 / API key”，无 key 时默认本机；API key 来源使用现有 `magpie` profile，不新增云端额度。
- 本地安装的 Mira `server-main.cjs` 与 `app.asar` 已打补丁，备份位于 `C:\Users\Administrator\.mirasim\diag\sigmaagents-dual-channel-20261229\backup-2026-12-29T14-12-55-562Z`。这是本机补丁，Mira 更新可能覆盖；重启 Mira 后界面生效。
- 临时独立 host（临时 home、端口 4981，不触碰用户会话）验证：`routeChoiceAgents` 包含 `acp-sigmaagents`；`setAgentRoutes` 可切换 local/key；`getCatalog` 合并 `profile:` 模型；API key 实际调用回复 `OK`；本机来源实际调用完成；切换后旧会话仍为本机模型、新会话使用 API key profile。
- 插件 0.9.6 已从 `dist-plugin` 安装到本地 Mira；同步开关和配置提示位于设置面板，主界面不再显示两行。桥接测试、插件校验、独立 ego-browser 回归通过。

启动器 `sigmaagents-acp.js` 未改，调试日志已移除；不涉及凭据、provider、共享权限或费用设置。原 0.9.5 插件缓存由安装器替换为 0.9.6，旧版可从 Git 标签恢复。

## 本机通道目录范围

实测桌面 SigmaAgents 本机服务在 home 目录返回 144 个可用模型，而 ACP 独立服务只返回 29 个（无 `OPENCODE_CONFIG_DEFAULTS_DIR`）或 32 个（加载默认配置后）；桌面专属 provider（如 Google、Cerebras、Kimi Plan 等）不会自动出现在 ACP 目录。本次双通道通过 Mira 现有 Magpie BYOK profile 为 API Key 来源补充 17 个模型，并开放 local/API key 来源选择；没有伪称本机 ACP 已包含桌面全部 144 个模型。若要本机通道也显示全部 144 个，需要 SigmaAgents 提供合并目录/复用桌面服务的正式接口或额外代理。
