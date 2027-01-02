# 从 Netba CLI 使用 Studio

[English](netbacli.md) · [安装与构建](../README.zh-CN.md) · [架构](architecture.zh-CN.md)

[Netba CLI](https://github.com/sskycn/netbacli) 提供 `netba` 命令。将匹配的 `netba-studio-host` 安装在旁边、将 `NETBA_STUDIO_BIN` 设为宿主的绝对路径，或将宿主注册为 `studio`。用 `netba studio` 进行可视化编辑，用 `netba studio projects DIRECTORY` 管理项目。build、check、watch、OpenAPI、upgrade 和 publish 可以只使用 CLI 运行。`netba studio dev` 通常会启动编辑器宿主；只需应用预览时使用 `netba ui dev`。

## 职责归属

Studio 在 Cargo.toml 中锁定 NetbaCLI 的 netba-tools。其 editor-api feature 提供项目元数据、代码生成、发布事务、审阅和恢复检查；编译器通过 `netba_tools::compiler` 提供。Studio 保留交互式批量选择、草稿写入、编辑会话、项目浏览器和可视化工具。宿主接收 CLI 传入的版本化 EditorSession。两个进程都在项目写入前验证运行库。详见[架构](architecture.zh-CN.md)。

## 集成与回退

按 [README](../README.zh-CN.md) 构建宿主并安装兼容的 CLI。需要时将 `NETBA_BIN` 设为 CLI 的绝对路径。运行 `pnpm test`，然后运行 `node scripts/compare-tools.mjs /path/to/archived/netbastudio`。归档参数必须是支持旧 `netbastudio` 命令语法的 CLI 程序，而非编辑器宿主。也可将兼容的 netba 程序副本命名为 netbastudio，并放在其原有的 ui/ 目录旁，以选择旧语法。对照脚本在空 PATH 下检查四种模板、产物摘要、诊断、JSON 和退出码。旧的 `scripts/check-compat.mjs` 使用拆分前的命令语法，尚未适配当前 `netba studio` CLI，不能作为当前版本的兼容性检查。

切换版本前关闭会话。保留原项目文件、浏览器存储、草稿、历史和文件归属记录。要回退到 Studio 9bd9085 和 CLI 9c7f876，请使用与其运行库匹配的上一套完整工具包。切换程序不会撤销已对应用作出的编辑。
