# Mira Bot 模型批量设置

在 Mira 内勾选全部或部分 Bot，为它们统一设置默认模型和可选的推理强度。页面适配桌面侧边栏和手机全屏；Bot 列表在上，Agent/模型/强度设置和保存操作集中在底部。Agent 默认选中第一个，并只处理该 Agent 下的 Bot；Agent 与模型选择器显示对应图标，模型与推理强度保持所属 Agent 的菜单顺序。宽侧栏下 Bot 以两列紧凑卡片排列，窄屏为单列，卡片显示与 Mira 一致的生成头像图标。

## 实现方式

插件提供一个 Mira 独立页面（`contributes.apps`）和一个按需启动的本地 MCP 服务（`host:service`）。页面读取本机 Mira 的 Bot 列表与模型菜单，保存时通过本机 Mira CLI 调用宿主已有的 `chatAssistantsSave` 接口，由宿主继续做权限、模型和推理强度校验。

本地服务只在页面调用时启动，空闲 10 分钟后自动停止；插件不常驻后台程序。

## 使用

1. 在 Mira 的插件页安装并批准本插件。
2. 从右侧栏“应用 > 插件页面”或命令面板打开“Bot 模型批量设置”。手机端（Android 应用或手机浏览器）从“更多 > 应用 > 插件页面”打开；iPhone 应用暂不支持插件页面，可用手机浏览器。
3. 页面默认选中全部可运行 Bot；可按名称、id 或 Agent 搜索筛选，再选择统一模型和可选推理强度。
4. 点击“选择兼容项”可快速排除不兼容 Bot；点击“应用”（桌面端可用 Ctrl+Enter），在 Mira 弹出的确认框中确认。
5. 页面会逐个保存并重新读取列表，显示成功项和失败项。

## 限制

- 只支持连到本机 Mira 桌面实例的客户端（电脑、手机应用或浏览器），不支持云空间或受控空间；手机端必须连着这台电脑。
- 需要本机 Mira CLI 可执行文件，并且当前 Mira 实例正在运行。
- 不同 Bot 可能绑定不同 Agent；所选模型或推理强度不在某个 Agent 的菜单中时，页面会提前标为不兼容。
- 只修改 Bot 的默认配置，不修改已建立的会话。
- 仅 owner/admin 可保存；页面会同时检查 Mira 返回的当前角色和 `canEdit`。
- 桥接 MCP 服务名为 `assistant-model-batch-bridge`，只接受 Mira 插件服务客户端；不要把它作为 Agent MCP 工具使用。

## 开发检查

```powershell
& "$env:USERPROFILE\.mirasim\bin\mirasim-publish.cmd" plugin check .
& "$env:USERPROFILE\.mirasim\bin\mirasim-publish.cmd" plugin pack . dist-plugin
```

检查本地桥接协议：

```powershell
node tests/bridge-core.test.mjs
```
