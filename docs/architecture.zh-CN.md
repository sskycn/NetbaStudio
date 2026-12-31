# Netba Studio 架构与 NetbaCLI 迁移计划

[English](architecture.md) · [构建与安装](../README.zh-CN.md) · [原始迁移与回滚](migration-log.md)

## 审核结论

基线为 NetbaStudio `a8b73d9`，NetbaUI SDK 继续锁定 `f163d5a`。旧版在异步读取结束后直接激活文件，忙碌时直接丢弃刷新请求，写入后又逐一读取磁盘。回归用例通过延迟文件读取、叠加刷新、注入状态请求失败复现了这些问题。所有读写验证都使用临时项目。

| 模块 | 文件与职责 |
| --- | --- |
| Core 和 Extension | `core.js` 选择内置入口，`extension.js` 管理各模块的注册、启动、停用与资源释放 |
| Workspace | `workspace.js` 负责导航与刷新调度，`tabs.js`、`file-list.js`、`asset-cache.js` 管理标签、文件树与资源缓存 |
| UI Designer | `workbench.js` 组合画布、布局、模式及编辑会话，`canvas.js`、`handles.js`、`styles.js` 管理增量渲染和手势 |
| Editor | `editor.js`、`search.js`、`ranges.js` 处理源码、搜索替换及 UTF-8 位置 |
| 草稿 | `sessions.js`、`drafts.js`、`draft-versions.js` 处理多窗口版本、项目日志、浏览器缓存、撤销和恢复 |
| 构建与诊断 | `build.js`、`publication.js`、`work-diagnostics.js`、`runtime-preview.js` 处理审阅、写入回执、诊断、临时预览和调试消息 |
| 项目工具 | `studio.js`、`project-browser.js`、`review-diff.js`、`batch.js` 管理主题、源码入口、OpenAPI 和差异审阅 |

同一路径只共享当前缓存代次中尚未完成的读取。后一次点击、直接选择已打开标签或关闭会话都可以使旧请求失效。刷新时保留最新请求和重绘要求，等待写入、恢复或弹窗结束。文件树与项目配置版本必须一致，标签对象、摘要及托管属性也要匹配。连续三次取不到一致版本时，保留原视图并提示重新刷新。源码的外部修改通过单独的文件摘要检测。

文件列表刷新时保留匹配的按钮，避免鼠标按下到松开之间的刷新吞掉点击。OpenAPI 文档导入独立运行，允许一个导入任务排队。每个项目会话仍按顺序处理编辑请求，最多排队 8 个请求，排队正文合计上限为 16 MiB。HTTP 429 表示请求尚未进入处理流程。

工作台、画布、结构树和源码编辑器的尺寸变化在下一帧统一处理，避免在尺寸通知回调中再次改变布局。模块停用时取消待执行的帧回调。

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

- 使用 `signal` 绑定监听器，使用 `own(cleanup)` 托管观察器、计时器和连接。清理顺序与注册顺序相反。
- 使用 `command`、`execute`、`menu`、`panel`、`list` 注册或查找命令与界面描述。命令调用方处理返回值与异常。
- 使用 `on`、`emit` 订阅或发布事件，单个订阅者异常不影响其他订阅者。使用 `provide`、`service` 提供或获取当前有效服务。
- 按模块前缀命名，同类同名注册会被拒绝。激活失败只清理当前模块。NetbaDB、NetbaIoT、NetbaServer 可以分别接入视图。本次不加载项目脚本或第三方插件。

## NetbaCLI 的下一步

Cargo 包仍为 `netbastudio`，库目标为 `netba_tools`。禁用默认的 `studio` 功能即可构建无界面工具库，排除编辑器 HTTP 服务、内置前端、交互式设计和项目管理入口。生成、引用更新、审阅事务与恢复保护继续共享。

1. 在 NetbaCLI 适配器中调用 `execute(ProjectOptions, Command)`，覆盖 init、build、check、test、openapi、upgrade、content 和 publish。调用方显式传入工作目录与匹配的运行库。
2. 通过 `Development::open` 复用 watch 和 dev。宿主订阅 Ready、Built、Request 事件，自行管理退出信号和 `Message::Stop`。Studio 继续负责可视化交互、编辑会话及草稿恢复。
3. 对照现有命令的参数、文本、JSON、退出码与产物。成功、失败和检查待处理分别对应 0、1、2。保留 SDK 原诊断码，参数、编辑器和 OpenAPI 的兜底码分别为 NB5002、NB8001、NB8002。
4. 对照通过后再迁移共享库、独立版本及仓库，两个宿主都锁定经过验证的版本。现有命令保留兼容入口。

```sh
cargo clippy --release --locked --no-default-features --lib -- -D warnings
cargo test --release --locked --no-default-features --lib --test tools
pnpm build
pnpm test
pnpm test:browser tests/concurrency.spec.mjs --project chromium
pnpm benchmark
pnpm pack:studio
```

CI 在三平台执行 Rust、Node 和打包测试。Windows 和 macOS 增加 Chromium 基础场景，Linux 跑完整的 Chromium、Firefox 和 WebKit。基准涵盖连续编辑、已打开文件切换、资源保留和大列表过滤。标签切换延迟统计同步点击处理时间，绘制性能另行测量。

在本次 macOS 测试机上，单个 WebKit 进程连续打开第 64 个页面时会出现导航超时，纯静态 HTML 对照也能复现。可用以下命令分四组运行全部用例，每组启动新进程并单独保留失败记录。

```sh
for part in 1 2 3 4; do
  pnpm test:browser --workers 2 --shard="$part/4" --output="test-results/part-$part" || exit 1
done
```
