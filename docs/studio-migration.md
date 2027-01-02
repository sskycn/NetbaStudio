# 将 NetbaUI Studio 迁入 netbastudio

[English overview](studio-migration.en.md)

**历史提案**　实际版本、命令和验证步骤见[迁移记录](migration-log.zh-CN.md)和[独立版指南](../README.zh-CN.md)。

本文以 `netbaui` 提交 `69b79b8a377548a0cad962b0872a12663cf4f35d`、UI 版本 `0.13.0` 为基线。`netbastudio` 从空仓库起步，下文的新入口和接口均为拟议设计。

## 1. 建议与范围

将 Studio 作为独立的本地开发工具发布。**本仓库维护编辑体验、项目写入和代码生成，NetbaUI 维护组件库、编译器和通用开发服务。** 保留 Rust、本机 HTTP 服务和原生 HTML/CSS/ES 模块。用户打开原项目即可工作，无需转换文件或安装新的应用运行时。

首个可用版本要能与旧工具先后打开同一个项目。等新工具通过兼容测试、原有安装包能继续支持旧命令，再从 `netbaui` 删除编辑器实现。迁移期间不重做界面、不改生成模板、不引入远程服务。

**需要两个仓库配合。** 最先要解决的是 `netbaui` 的监听循环直接接收 `studio::Call`，同时 Studio 又调用该循环启动项目。把这一处双向引用解开后，本仓库就能按版本使用编译器，独立开发和发布编辑器。

### 为什么这样拆

源目录 `compiler/rust/src/dev/studio/` 有 79 个跟踪文件，含 22 个 Rust 文件、49 个 JS 文件、3 个 HTML 文件、4 个 CSS 文件和 1 个 JSON 示例。单独搬走网页会让审阅、写入、草稿恢复和多项目管理继续依赖原 CLI。复制整个编译器则要长期维护两套构建行为。

建议直接链接 `netbaui-compiler` 的 Rust 库。编辑器需要在同一个项目实例上执行增量构建、读取依赖关系、定位源码并发布预览。现有 Node `__bridge` 没有覆盖这些操作。每次保存都启动一个 `netbaui-rs build` 子进程还会丢失内存里的增量状态。

| 能力 | 最终归属 | 源码与处理方式 |
| --- | --- | --- |
| 工具页、工作台、多项目管理器 | 本仓库 | 从 `dev/studio/` 迁入三个页面及其 JS、CSS、示例和 HTTP 路由。保留 `/`、`/workbench` 和管理器独立入口 |
| 源码、画布、数据绑定、业务模块、素材、诊断 | 本仓库 | 连同 `canvas.rs`、`sheet.rs`、`links.rs`、`impact.rs` 等解析和编辑逻辑迁移，保留 UTF-8 字节位置语义 |
| 变更审阅、草稿、历史、恢复 | 本仓库 | `store.rs`、`work.rs`、`recovery.rs`、`history.rs` 和相应浏览器模块一起迁移 |
| OpenAPI、主题与内容生成、升级、发布 | 本仓库 | `openapi.rs`、`openapi/editor.rs`、`store/upgrade.rs`、`content.rs`、`publish.rs` 与生成器一起迁移。界面和离线命令共用一份规则 |
| 项目配置、构建图、转换、压缩、验证 | NetbaUI | 继续使用 `project/` 和 `lib.rs` 的类型与方法 |
| 监听、应用预览、热刷新、初始化模板 | NetbaUI | 将 `dev/mod.rs` 的通用部分、`dev/preview.rs`、`dev/reload.js`、`init.rs` 整理为可选的库接口，分别供两个 CLI 使用 |
| 组件、数据运行时、正式站点服务与部署 | NetbaUI | `src/`、`dist/`、`serve/`、`embed`、`release`、`deploy`、`rollback` 保持原归属。生成页面继续导入 `@netba/ui` |

表内 Rust 相对路径以 `netbaui/compiler/rust/src/` 为根，UI 的 `src/` 和 `dist/` 以 `netbaui/` 为根。`publish` 包含内容刷新、路由检查与构建验证，和编译器的 `release` 分开维护。

## 2. 两个仓库之间的接口

### 编译器与开发服务

先在 NetbaUI 中完成向后兼容的提取，让内置 Studio 先使用新接口，再让独立 Studio 使用相同接口。

| 接口 | 处理方式 |
| --- | --- |
| `ProjectOptions`、`read_settings()`、`Project::open/production`、`config()`、`ui_dist()` | 沿用现有配置解析，包含自定义目录、`base` 和命令行覆盖。Studio 不另写一套配置解析器 |
| `build`、`build_once`、`build_analyzed`、`test`、`verify`、`BuildRequest`、`Manifest`、`Diagnostic` | 沿用现有 API。实时预览持有长期项目实例，草稿检查和正式交付使用独立实例及目录 |
| `Project::editor_links`、`editor_settings` | 当前为 `pub` 且标记了 `#[doc(hidden)]`。明确为受测试的跨仓库接口，锁定字节偏移、解析结果和原始配置快照 |
| `project` feature 下拟新增 `dev_support` 模块 | 提供通用监听循环、预览句柄、模板初始化和默认首页识别。预览所需的 `media`、`negotiation`、`page_outputs` 留在库内部。现有 CLI 构建参数不变 |
| 报告与诊断 | 保持现有错误码和 JSON 字段。抽出 `diagnostic::Issue` 的通用转换，编辑器的 HTTP 错误组装及启动日志归本仓库 |

**每个已打开的项目只保留一条实时构建队列。** 将原有 `Message::Studio(Call)` 换成由调用方定义载荷的消息，保留文件变更和停止消息。开发循环负责监听、合并文件变更和调用构建。它向 Studio 通知构建结果，处理编辑消息时在同一线程借出 `&mut Project` 和预览句柄。Studio 自己管理会话、审阅、保存和多项目启动。纯预览模式不注册编辑处理逻辑。

这样，`netbaui-compiler` 的源码和 Cargo 依赖都不需要引用 `netbastudio`。避免让编译器持有浏览器会话、处理 Studio 路由或解析业务模块清单。

### 编译期与运行期资源

1. **编译期**　使用带完整提交号的 Git 依赖，选择 `netbaui-compiler` 并启用 `project`，提交本仓库的 `Cargo.lock`。所锁提交应包含新增接口。当前 crate 为 `publish = false`，其 `build.rs` 还读取仓库根的 `package.json`、样式和控制器，构建需要完整的 NetbaUI 源码树。联调可使用本地 Cargo 覆盖，正式构建不依赖同级目录。Studio 直接使用的 SWC 解析器和访问器版本与编译器对齐。
2. **编辑器资源**　将自有 HTML、CSS、JS、示例继续编入 Studio 可执行文件。保留 `generate.rs` 内嵌的 `api.js`、`resource.js`、`paging.js`、`business.js` 和 `lookups.js`，这些文件会作为应用源码写入项目，改动会影响受管文件摘要。
3. **UI 资源**　沿用 `--ui-root` 或可执行文件旁的 `ui/`，该目录包含带 `version`、`exports` 的 `package.json` 及完整运行时 `dist/`。让 `/values.js`、`/query.js`、`/response.js` 通过固定映射读取 `dist/data/`，消除原来的跨目录 `include_bytes!`。保留 `/netbaui.css` 和 `/netbaui-data.min.js`，不开放任意文件读取。
4. **版本**　Studio 自身独立编号。发布清单记录 Studio 版本、NetbaUI 提交号、`UI_VERSION`、目标平台和资源摘要。用同一提交构建编译器库与 UI 包，按 `dist --manifest` 收集文件，沿用编译器的版本检查。版本相同也要核对发布清单，避免混用同版本的不同构建。缺少必要资源时在项目写入前给出修复提示。

### 建议目录

```text
netbastudio/
├── Cargo.toml             # 一个二进制 crate，随仓库提交 Cargo.lock
├── src/
│   ├── main.rs            # CLI 分派、进程退出和信号
│   ├── dev/               # 单项目与多项目会话，接入通用开发循环
│   │   └── studio/        # 原 Studio Rust 模块，首轮保留模块关系
│   └── diagnostic.rs      # Studio 输出适配
├── web/                   # 页面、模块、样式、示例及生成器所用 JS
├── tests/                 # Node、Playwright、样例项目和兼容性测试
├── scripts/               # 组装工具包、版本核对、性能基准
├── package.json           # 仅开发、测试与打包使用
└── docs/
```

先按原相对位置导入 79 个文件，单独提交来源记录。第二次提交再移动网页资源到 `web/`，统一修正嵌入路径、JS 测试导入和生成模板引用，方便逐步核对差异。

## 3. 使用方式与旧命令

独立版提供两个启动入口。在现有应用目录执行 `netbastudio dev`，或用 `netbastudio projects <目录>` 管理本地项目。工具包可以脱离源码仓库运行。Node 和 Playwright 只用于开发测试。

| 现有入口，含 `netbaui-rs` 等价命令 | 切换后的行为 |
| --- | --- |
| `netbaui dev [--reload] [--config FILE]` | 完整工具包转交 `netbastudio dev`，由 Studio 同时启动编辑器和应用预览 |
| `netbaui studio DIRECTORY` | 转交 `netbastudio projects DIRECTORY`，保留创建、打开、停止和最多四个并行项目 |
| `netbaui openapi`、`upgrade`、`content`、`publish` | 转交同名 Studio 子命令，保持参数、标准流、退出码、JSON 报告和变更摘要。命令行操作无需启动 HTTP 服务 |
| `netbaui dev --no-studio`、`watch` | 仍由 NetbaUI 独立执行，不查找 Studio |
| `init`、`check`、`build`、`test`、`analyze`、`serve`、`release` 等 | 继续由 NetbaUI 执行。Studio 的项目管理器通过库接口使用同一套初始化模板 |

兼容转发放在 Rust CLI，覆盖原生入口和 Node 包装器。识别命令后、打开项目和绑定端口前转交，保留工作目录、参数边界、`--ui-root`、终止信号及退出状态。兼容期保留 `NetbaUI Studio` 和 `NetbaUI Projects` 启动行，已有测试和脚本会解析它们。保留 `NETBAUI_RS` 和 `__node_api` 原有含义。

**发布顺序**　NetbaUI 先产出可独立验证的编译器与 UI 资源，Studio 按同一提交构建，再组装兼容工具包。独立 Studio 包只需 `netbastudio` 和 `ui/`。原生完整工具包让两个可执行文件共用一份 `ui/`，npm 完整包将两个文件放在对应平台目录，由现有包装器传入 UI 根目录。只从配套位置或显式指定的开发路径加载 Studio。缺失或版本不匹配时，依赖 Studio 的命令明确报错并提示安装匹配版本。普通构建仍然可用。

代价是完整工具包带两个链接了编译器的程序。切换前按平台记录包体积、启动时间和峰值内存。若包体积不可接受，先保留原工具包和独立试用版，另行评估分发方式。避免在用户第一次运行时联网下载。

## 4. 现有项目如何无损切换

| 需要保持的行为 | 具体要求 |
| --- | --- |
| 项目识别 | 继续读取 `netbaui.config.json`、`netbaui.openapi.json`、`.netbaui/studio.json` v1。保留自定义源码目录、生成文件归属、`modules.json`、`application*.json` 和配套控制器。仅打开项目不重写配置或受管源码 |
| 草稿与恢复 | 沿用 `.netbaui/drafts/`、`.netbaui/history/`、`.netbaui/upgrades/` 的路径、摘要和格式。保留根据源码绝对路径选择端口的算法、根据项目根目录生成的键、IndexedDB 库名 `netbaui-workbench` 和现有存储键。端口被占用时从磁盘恢复，不能保证读到仅存于旧浏览器来源的内容 |
| 保存与冲突 | 保留临时目录检查、每会话最后一次审阅、`/apply` 校验、`.netbaui/drafts/write.lock`、草稿版本与磁盘摘要复查。应用变更前记录历史，失败时只回退仍符合预期的写入，保留上次成功产物 |
| 本机隔离 | 管理器、各项目编辑器和草稿预览独立监听回环地址。应用预览遵守原配置。保留 Host、Origin、`X-Netba-Studio`、CSP、请求大小和路径检查。应用、草稿预览端口均不得提供编辑接口 |
| 部署产物 | 保持应用运行时导入路径和模板字节。站点产物不含工作台、会话标记、草稿或项目历史。关闭 Studio 后仍能用 NetbaUI 独立构建和验证 |

**切换演练**　在同一项目路径依次运行两个版本。先用旧版留下未保存的磁盘草稿、一次历史和一份升级备份，确认草稿写完，并导出仅保存在浏览器中的重要草稿。停止旧版后用新版恢复、编辑、审阅并保存。再停止新版，用旧版重新打开并检查。另用干净副本比较生成结果，避免同时运行两个写入者。

## 5. 实施顺序与验收条件

| 顺序 | 修改位置与工作 | 进入下一步的条件 |
| --- | --- | --- |
| ① 固定基线 | 本仓库记录来源提交，准备最小页、App Shell、OpenAPI、进销存、采购和含草稿的旧项目样本。测试辅助代码分别指定编译器、Studio 可执行文件和 UI 根目录 | 同一套测试可指向旧工具，得到可重复的基线 |
| ② 提取共用能力 | `netbaui` 增加开发接口，原 CLI 改用同一实现，暂时保留内置 Studio | 旧版的监听、热刷新、预览、模板、Studio 及无 Studio 模式测试通过。独立最小 Rust 程序可调用库完成初始化、首次构建与增量构建 |
| ③ 跑通独立版 | 本仓库锁定步骤②的提交，迁入完整模块，先接通单项目，再验证多项目和四个离线命令 | 在无同级 `netbaui` 目录的环境中可构建。解压版在空 `PATH` 中能打开项目、修改页面、预览草稿、保存、重启恢复、发布 |
| ④ 验证与试发 | 本仓库迁移测试、基准及中英文文档。两个仓库共同验证兼容转发和安装包，原版此时仍可单独使用 | 双向切换演练、生成结果对比、浏览器测试和各平台安装包验证全部通过 |
| ⑤ 切换与清理 | `netbaui` 启用兼容转发，移除内置 Studio、专属依赖和重复测试。保留通用接口、命令兼容测试和指向新文档的入口 | 原有脚本在完整包中无需修改，纯编译器可独立构建。后续 Studio 修复只在本仓库维护 |

**回退**　正式切换前继续使用原发行版即可。切换后若发现生成差异、草稿丢失、写入冲突或平台包缺件，暂停发布，停掉新版并恢复上一套匹配的二进制和 UI 资源。首版不升级元数据格式。若已有项目写入，先核对历史或切换前备份，按文件恢复，保留用户后续修改。不要清空 `.netbaui/`。升级命令的回滚仅适用于该次升级生成的备份。

## 6. 验证清单

### 已测的迁移前基线

在 macOS arm64 上使用 `netbaui` 已有的 `0.13.0` 原生程序运行，未重新编译 Rust。

| 检查 | 结果 |
| --- | --- |
| `node --test tests/studio*.test.mjs` | 53 项通过，覆盖工作台、模型、模块、批处理和接口映射 |
| `compiler/rust/tests/openapi.test.mjs` 指向同一个原生程序 | 11 项通过，含生成、同步、冲突、类型与升级回滚 |
| 临时目录生成 `dist --manifest` 并按清单组装 `ui/` | 111 个运行时文件摘要均匹配。三个数据模块均与原内嵌源码逐字节相同 |
| 空 `PATH` 下执行 `init`、`build --json`、`check --deep` | `minimal`、`shell`、`admin`、`workshop` 分别构建 1、1、9、3 页，全部通过深度检查 |

### 切换前仍须验证

- **测试归属**　迁入 Studio 的 Rust 单测、5 个 Node 测试文件中的编辑器用例、14 个 Playwright 测试文件、`studio-workspace.mjs`、`purchasing-workspace.mjs` 和所需测试数据。纯 UI 运行时测试留在 NetbaUI。拆分 `project.test.mjs`、`dev-reload.spec.mjs`、`fleetdesk.spec.mjs` 和 `openapi.test.mjs` 的跨仓库用例。组件目录测试继续与编译器定义逐项比对。
- **结果对比**　同一输入逐文件比较生成源码、项目配置和站点清单。固定或排除时间、临时路径、会话标识等非确定值。验证 `openapi --check` 的退出码 0、1、2，连续生成无重复写入，旧审阅和外部改动被拒绝，构建失败可恢复。
- **浏览器与性能**　覆盖 Chromium、WebKit 和 Linux Firefox。迁移 `scripts/benchmark-studio.mjs`，保留原阈值。常用编辑中位数和连续编辑 P95 均不超过 100 ms，拖动至少 30 fps，连续编辑无额外整页扫描。堆、DOM 节点和监听器增量上限分别为 8 MiB、1,200 和 120。
- **分发**　同步调整 `scripts/pack-compiler.mjs`、`pack-npm.mjs`、`compare-releases.mjs`、`scripts/review/inventory.mjs` 和 CI。当前脚本会直接调用旧命令、读取旧源码路径或断言单个可执行文件。验证 macOS 和 Linux 的 arm64、x64 及 Windows x64，覆盖原生包、npm 包、缺失配套文件、版本不匹配和进程退出后端口释放。
