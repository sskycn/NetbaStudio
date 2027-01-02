# Netba Studio 架构与 Netba CLI 集成

[English](architecture.md) · [构建与安装](../README.zh-CN.md) · [原始迁移与回滚](migration-log.zh-CN.md)

## 审核结论

基线为 NetbaStudio `a8b73d9`，当时的 NetbaUI SDK 锁定 `f163d5a`。旧版在异步读取结束后直接激活文件，忙碌时直接丢弃刷新请求，写入后又逐一读取磁盘。回归用例通过延迟文件读取、叠加刷新、注入状态请求失败复现了这些问题。所有读写验证都使用临时项目。

| 模块 | 文件与职责 |
| --- | --- |
| Core 和 Extension | `core.js` 选择内置入口，`extension.js` 管理各模块的注册、启动、停用与资源释放 |
| Workspace | `workspace.js` 负责导航与刷新调度，`tabs.js`、`file-list.js`、`asset-cache.js` 管理标签、文件树与资源缓存 |
| UI Designer | `workbench.js` 组合画布、布局、模式及编辑会话，`canvas.js`、`handles.js`、`styles.js` 管理增量渲染和手势 |
| Editor | `editor.js`、`search.js`、`ranges.js` 处理源码、搜索替换及 UTF-8 位置 |
| 草稿 | `sessions.js`、`drafts.js`、`draft-versions.js` 处理多窗口版本、项目日志、浏览器缓存、撤销和恢复 |
| 构建与诊断 | `build.js`、`publication.js`、`work-diagnostics.js`、`runtime-preview.js` 处理审阅、写入回执、诊断、临时预览和调试消息 |
| 项目工具 | `studio.js`、`project-browser.js`、`review-diff.js`、`batch.js` 管理主题、源码入口、OpenAPI 和差异审阅 |

同一路径只共享当前缓存代次中尚未完成的读取。旧读取成功或失败都要核对选择序号和工作区代次。只为仍有效的选择重读，含首次最多尝试三次。当前版本的真实错误直接显示。文件树按快照建立路径索引，资源缓存最多保留 128 项，同时读取两项。后一次点击、直接选择已打开标签或关闭会话都可以使旧请求失效。刷新时保留最新请求和重绘要求，等待写入、恢复或弹窗结束。文件树与项目配置版本必须一致，标签对象、摘要及托管属性也要匹配。连续三次取不到一致版本时，保留原视图并提示重新刷新。源码的外部修改通过单独的文件摘要检测。

文件列表刷新时保留匹配的按钮，避免鼠标按下到松开之间的刷新吞掉点击。OpenAPI 文档导入独立运行，允许一个导入任务排队。每个项目会话仍按顺序处理编辑请求，最多排队 8 个请求，排队正文合计上限为 16 MiB。HTTP 429 表示请求尚未进入处理流程。

源码编辑可使正在进行的扫描或预览失效，只有当前渲染可以更新画布。预览使用独立来源和既有沙箱策略。临时构建失败时，旧链接会失效，编辑器缓冲区仍保留。

工作台、画布、结构树和源码编辑器的尺寸变化在下一帧统一处理，避免在尺寸通知回调中再次改变布局。模块停用时取消待执行的帧回调。

`save.js` 负责工作台保存流程，`project-review.js` 负责项目工具页的审阅和回执。`conflicts.js` 在确认前重新核对磁盘摘要、托管属性或其他窗口的活动草稿版本。`project-operations.js` 管理文件操作和工程恢复。`preview-coordinator.js` 为设计画布与临时预览统一取消过期请求。

## 保存失败时如何处理

| 状态 | 推荐操作 |
| --- | --- |
| 写入前发现草稿、文件或审阅版本变化 | 保留草稿，比较冲突，重新审阅 |
| 写入或构建失败 | 检查诊断和工程历史。回滚遇到并发修改时，先核对提示的路径 |
| 写入结果未知 | 不重复提交。刷新后核对磁盘、工程历史与草稿 |
| 已写入，后续同步失败 | 工作台手动刷新。项目工具页点击“重试同步”，只重新读取状态 |
| 临时预览失败 | 草稿仍在编辑器中。修正后重新预览 |

工作台使用服务端返回的 `written` 摘要和已审阅的文本更新保存基线。写入期间的新输入仍是未保存内容。多进程写入先获取同一项目锁，再重读配置并核对草稿。没有工作台草稿凭据的工具不能覆盖相关活动草稿。源文件经临时文件同步后提交。构建失败时逆序恢复，保留期间出现的手工修改。不要删除 `.netbaui`、浏览器存储或旧项目目录。

## 内置模块接口

在 `web/core.js` 注册可信的 `activate(context)` 或 `load()`。后者按需加载导出 `activate` 的模块。不同 ID 可以并存。使用 `start(id)` 启动，`stop(id)` 停用，`destroy(id)` 停用并注销。省略停用或销毁的 ID 会作用于全部模块。

停用会立即撤下界面注册、服务、命令和事件监听。使用 `await stop(id)` 或 `await destroy(id)` 等待激活、逆序清理和已发出的异步命令及事件结束。同一 ID 在停用期间重新启动会等待上一代结束。长任务应响应 `signal`，命令处理函数内部不能等待自己所属模块的停用。

设计器停用时取消草稿查询，保留已经排队的草稿写入，等写入完成后再关闭存储。

- 使用 `signal` 绑定监听器，使用 `own(cleanup)` 托管观察器、计时器和连接。清理顺序与注册顺序相反。
- 使用 `command`、`execute`、`menu`、`panel`、`list` 注册或查找命令与界面描述。命令调用方处理返回值与异常。
- 使用 `on`、`emit` 订阅或发布事件，单个订阅者异常不影响其他订阅者。使用 `provide`、`service` 提供或获取当前有效服务。
- 按模块前缀命名，同类同名注册会被拒绝。激活失败只清理当前模块。NetbaDB、NetbaIoT、NetbaServer 可以分别接入视图。本次不加载项目脚本或第三方插件。

## 当前原生源码归属

Studio 当前从 `src/host.rs` 和 `src/lib.rs` 启动。`src/core/` 管理编辑器、多项目会话和本机 HTTP 服务；`src/editor/` 实现交互式源码与画布操作。`src/batch.rs`、`src/projects.rs` 和 `src/recovery.rs` 分别支持批量编辑、项目管理和草稿恢复。共享的工作区、设计器、构建、运行库验证和编译器功能来自锁定的 `netba-tools` SDK。[迁移记录](migration-log.zh-CN.md)中的早期路径和归属不代表当前目录。

## Netba CLI 与库接口

[迁移清单与接口约定](netbacli.zh-CN.md) 记录共享源码、工具宿主分工和命令对照流程。Netba CLI 内的解析器 `cli::parse` 接收不含可执行文件名的参数。重复别名、正反开关并用、空值、无效端口和冲突写入参数会在操作前报错。OpenAPI 仍沿用版本化诊断。宿主通过 `ToolReport::write_to` 选择 JSON 或文本，通过 `Status::exit_code` 获取退出码。`Development::watch` 和 `Development::dev` 可供无界面宿主调用。

`ToolReport` 的状态码为 0（成功）、1（失败）或 2（待审阅），`data` 保留各命令的 JSON 数据，文本输出和诊断单独处理。调用方应同时检查状态和内容，避免在诊断日志中记录凭据或草稿内容。`Development::open` 复用公开 SDK 监听器；宿主通过 `sender()` 和 `run(callback)` 处理事件，自行发送 `Message::Stop` 并管理系统退出信号。

结束 `watch` 或 `dev` 后，先运行 `build` 再运行 `check --deep`。开发模式和生产模式的资源名称可能不同，直接核对开发产物可能报 `NB2001`。

Studio 生成 netba-studio-host。只接收 `--netba-session-v1` 和序列化的 EditorSession。依赖方向为 Studio → netba-tools → netba-compiler，后两个包来自同一 NetbaCLI Git 提交。editor-api 提供编辑器使用的公开类型，浏览器资源、会话、草稿和交互式审阅保留在 Studio。

1. 在 NetbaCLI 适配器中调用 `execute(ProjectOptions, Command)`，覆盖 init、build、check、test、openapi、upgrade、content 和 publish。调用方显式传入工作目录与匹配的运行库。
2. 通过 `Development::open` 复用 watch 和 dev。宿主订阅 Ready、Built、Request 事件，自行管理退出信号和 `Message::Stop`。Studio 继续负责可视化交互、编辑会话及草稿恢复。
3. 对照现有命令的参数、文本、JSON、退出码与产物。成功、失败和检查待处理分别对应 0、1、2。保留 SDK 原诊断码，参数、编辑器和 OpenAPI 的兜底码分别为 NB5002、NB8001、NB8002。
4. Studio 锁定 NetbaCLI 的 Git 提交，单独发布宿主。CLI 可选打包已编译的宿主。

```sh
cargo clippy --release --locked --all-targets -- -D warnings
cargo test --release --locked --all-targets
pnpm build
pnpm test
pnpm test:browser tests/concurrency.spec.mjs --project chromium
pnpm benchmark
```

CI 在三平台执行 Rust、Node 和集成测试。宿主与 CLI 分别从各自的源码构建。Windows 和 macOS 增加 Chromium 基础场景，macOS 另跑 WebKit 基础场景，Linux 跑完整的 Chromium、Firefox 和 WebKit。基准涵盖连续编辑、已打开文件切换、资源保留和大列表过滤。标签切换延迟统计同步点击处理时间，绘制性能另行测量。

在本次 macOS 测试机上，单个 WebKit 进程连续打开第 64 个页面时会出现导航超时，纯静态 HTML 对照也能复现。可用以下命令分四组运行全部用例，每组启动新进程并单独保留失败记录。

```sh
for part in 1 2 3 4; do
  pnpm test:browser --workers 2 --shard="$part/4" --output="test-results/part-$part" || exit 1
done
```
