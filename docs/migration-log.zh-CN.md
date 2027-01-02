# Netba Studio 迁移记录

[English](migration-log.md) · [当前架构](architecture.zh-CN.md) · [CLI 集成与回退](netbacli.zh-CN.md)

后续工作区、模块生命周期和无界面工具的变化见[当前架构](architecture.zh-CN.md)。本文记录历史，旧命令和归属不一定适用于当前版本。

## 独立宿主与共享开发工具

在 Studio 9bd9085 时，SDK 和命令操作仍位于不同的上游仓库。NetbaCLI b906412 现在拥有编译器和 netba-tools。Studio 锁定该提交，构建自己的编辑器宿主并验证共享运行库。当前集成和回退步骤见 [CLI 指南](netbacli.zh-CN.md)。以下各节记录更早的版本。

## 来源审查与切换计划

基线是 NetbaUI 0.13.0，提交 `361ef0e9f8a1c1a932df3ca80062ab8ca6a24972`，包含早期提案之后的采购控件和待处理面板修复。原 Studio 子树有 79 个文件，唯一受支持的宿主是编译器程序：其私有监听循环处理编辑器调用、提供预览并启动项目会话；CLI 还拥有模板和诊断适配器。网页服务从 UI 源码树嵌入三个模块，测试使用私有 Node 桥并依赖该检出目录，原生打包器通过编辑器命令准备 Fleetdesk。

1. 保留原子树历史，并为测试、样例和文档创建快照。
2. 通过 NetbaUI Rust SDK 提供构建循环、模板初始化、诊断、链接范围、设置和运行库分发，提取期间保留内置编辑器。
3. 基于锁定的 SDK 构建独立原生工具，分离会话、工作区、编辑、设计器、构建和扩展边界；保持模板、存储键和项目格式不变。
4. 在临时项目和离线发行包中对照旧程序，运行 Node 和浏览器测试及独立 NetbaUI 构建。
5. 验证完成后才停用旧实现、切换旧入口，移除测试和发布流程对相邻检出的依赖，再于合并前重新运行两套测试。

切换前的程序和 Git 提交是回退点。在同一目录启动另一个编辑器前先停止当前编辑器；不要删除项目元数据或浏览器存储。

## 提取后的职责

原路径历史经筛选后作为独立 Git 历史接入 `cdd12f0`，原提交号见 [source-history.txt](source-history.txt)。移动文件前已将最终导入树与原子树比较，测试、样例和手册另有快照。初始公开 SDK 提交为 `6e76973`，旧实现在独立验证后于 `f163d5a` 停用。每个构建使用的精确 SDK 记录在 Cargo.toml、Cargo.lock 和归档清单中。该阶段 Studio 使用 netbaui-compiler 的 project feature；编译器和生成的应用构建时不依赖 Studio。

| 边界 | 实现与职责 |
| --- | --- |
| Studio Core | `src/main.rs`、`src/core` 和 `web/core.js` 管理启动、回环端点、会话生命周期、诊断和页面激活。 |
| Workspace | `src/workspace` 管理项目、受管写入、草稿、审阅、冲突、历史、恢复和升级；SDK 解析项目配置。 |
| UI Designer | `src/designer`、`web/workbench.js`、`web/studio.js` 及其模块管理画布、页面生成、表单和 OpenAPI。 |
| Editor | `src/editor` 和网页源码工具管理源码范围、代码与文件变更、搜索和引用更新。 |
| Build | `src/runtime.rs` 验证 SDK 资源，`src/build` 负责发布和验证；Core 使用 Project、Preview 和 dev_support 串行构建、刷新并报告日志和诊断。调试使用浏览器工具。 |
| Extension | `web/extension.js` 按 ID 注册可信内置模块；激活接收 AbortSignal，并可返回清理函数。当前页面使用文档生命周期。 |

这些模块位于同一程序中。Core 协调会话；Build 可请求编辑器审阅；Editor 在页面变更时查询设计器的路由归属；Designer 向 Workspace 暂存编辑。Workspace 拥有序列化模型、经过验证的源码访问和历史，不导入这些调用方。离线升级时启动器向 Workspace 传入已保存页面的迁移函数。浏览器通过 ranges.js 共享 UTF-8 编辑逻辑。[边界测试](../tests/boundaries.test.mjs)检查导入方向和 ES 模块循环。

## 未来集成

NetbaDB、NetbaServer 和 NetbaIoT 可以通过此接口注册独立视图；API 和绑定工具可复用设计器模型与审阅操作。部署应通过明确的 Build 操作触发。此次迁移未提供外部插件加载器、凭据存储、数据库客户端、服务器管理、设备集成或新部署服务。

## 验证证据

| 检查 | 证据 |
| --- | --- |
| SDK | NetbaUI project feature 的 Rust 测试覆盖独立消费者；Studio 工具包构建时运行公开运行库导出器。 |
| 数据 | Node 测试覆盖冲突、历史和恢复；旧程序与新程序使用同一 UI 发行包进行对照。 |
| 已安装编辑器 | 将归档解压到临时目录，在空 PATH 下调用程序；测试用编译器不随包发布。 |
| 应用 | [浏览器测试](../tests/distribution.spec.mjs)编译 OpenAPI 生成页面，移除临时工作区，仅使用保存的静态产物和示例 API 响应提供服务。 |
| 编辑器 | Playwright 覆盖工作台、源码、项目、实时刷新、数据、库存、采购审批和 Fleetdesk；Chromium 基准检查性能。 |

## 兼容与回退

- 在同一目录启动历史命令 `netbastudio dev` 前先停止旧编辑器，并保留浏览器配置。浏览器存储与来源相关，应先释放原端口。将 netbaui.config.json、源码树和 .netbaui 一起保留，不删除草稿或改写生成标记；旧生成器标记属于现有文件摘要的一部分。
- 历史切换中，`netbaui-rs studio DIR` 改为 `netbastudio projects DIR`，studio 别名仍可用；终端标签改为 Netba Studio 和 Netba Studio Projects。依赖旧标签的解析器需要调整。
- 旧脚本可将 `NETBASTUDIO_BIN` 设为已安装程序的绝对路径，或将工具包程序和匹配资源放在 netbaui-rs 旁。NetbaUI CLI 随后可转发 dev、studio、openapi、upgrade、content 和 publish；没有配套程序时 dev 仅提供预览，`dev --no-studio` 可明确禁用转发。可选的进程启动不属于 SDK。
- 在 `pnpm build` 后，对归档基线运行 `node scripts/check-compat.mjs /absolute/path/to/old/netbaui-rs`。可追加新 netbaui-rs 的绝对路径作为第二个参数，验证转发和纯编译器构建。脚本比较生成源码、元数据和发行产物字节，检查旧草稿、编辑、预览和审阅应用，再用原程序重新打开历史并构建；它只修改临时副本。切换前保留基线和备份。
- 回退时停止 Studio，一起恢复旧 CLI 和对应 UI 工具包，然后在原位置打开项目。恢复任何旧文件前先检查历史。如需撤销仓库切换，可在 NetbaUI 中回退清理提交，并保留 Studio SDK 锁定，直到旧工作流验证完成。

## 独立 CLI 的准备

从 `c122bf3` 开始，共享文件变更从编辑器移至 `src/build/changes.rs`，字面量引用移至 `src/workspace/links.rs`。五个生成的客户端模块原样移至 `templates/`，发布名称和预览 URL 不变。类型化工具与参数契约、验证步骤和回退条件见 [CLI 指南](netbacli.zh-CN.md)。该步骤不涉及用户数据转换或独立仓库。
