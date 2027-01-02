# Netba Studio

[English](README.md) · [UI Designer](docs/dev-studio.zh-CN.md) · [OpenAPI 命令](docs/openapi-cli.zh-CN.md) · [迁移记录与回滚](docs/migration-log.zh-CN.md) · [架构与 Netba CLI](docs/architecture.zh-CN.md)

Netba Studio 是面向 Netba 生态的本地集成开发环境。首个产品模块 UI Designer 保留可视化设计、源码编辑、API 页面生成、多项目管理、构建和预览。现有 NetbaUI 项目无需转换。

## 安装与使用

安装 [Netba CLI](https://github.com/sskycn/netbacli) 和匹配的 Studio 宿主。用各自的 .sha256 文件核对安装包。将 netba、ui/、manifest.json 和 netba-studio-host 放在同一个新目录中，把该目录加入 PATH。Windows 程序带 .exe 后缀。也可将 NETBA_STUDIO_BIN 设为宿主的绝对路径。Studio 归档只包含宿主；CLI 归档提供 `netba`、`ui/` 和 `manifest.json`。运行时无需 Node.js、Rust 或网络服务。仅打开可信项目。

```sh
netba studio init demo --template shell
cd demo
netba studio dev --reload
```

已有项目在项目目录只运行最后一行。打开终端中 **Netba Studio** 对应的本机地址，另一个地址是应用预览。Ctrl+C 停止。使用 `netba studio projects 目录` 管理多个项目。用 `netba studio build` 和 `netba studio check --deep` 构建并校验，部署时只取应用产物。静态站点可用普通 HTTP 服务，使用业务 API 或 SSR 的项目仍需相应后端。

## 从源码构建

首次构建需要访问依赖仓库和 Cargo.toml 锁定的 NetbaCLI Git 提交。使用 Rust 1.100.0、Node.js 24.22.3、pnpm 12.4.1 和 tar。

```sh
rustup toolchain install 1.100.0 --profile minimal --component rustfmt,clippy
export RUSTUP_TOOLCHAIN=1.100.0
npm install --global pnpm@12.4.1
pnpm install --frozen-lockfile
pnpm build
node ../netbacli/scripts/build.mjs
export NETBA_STUDIO_BIN="$PWD/kit/netba-studio-host"
export PATH="$PWD/../netbacli/kit:$PATH"
netba studio --version
cargo fmt --all --check
cargo clippy --release --locked --all-targets -- -D warnings
cargo test --release --locked
node scripts/build.mjs --pack
pnpm test
pnpm exec playwright install chromium webkit
# Linux 另执行 pnpm exec playwright install firefox
pnpm test:browser
pnpm benchmark
```

`pnpm build` 在 kit/ 生成宿主与测试资源。加上打包选项的脚本将独立宿主和校验文件放入 artifacts/，运行库由 Netba CLI 提供。上述命令以相邻的 CLI 仓库为例。测试时也可设置 `NETBA_BIN` 指向已安装的 CLI 绝对路径，无需将相邻工具包加入 `PATH`。终端中直接输入 `netba` 仍需要将 CLI 加入 `PATH`，或使用其绝对路径。升级 SDK 时更新 Cargo.toml 的提交和 Cargo.lock，重新构建并对照上一版工具包。宿主和 CLI 在修改项目前验证相同的版本、导出和文件摘要。

## 模块与扩展

Core 负责本机服务和项目会话，Workspace 管理文件、配置、草稿与历史。UI Designer 负责页面设计、契约同步和变更计划。Editor 处理代码、源码范围与引用更新，Build 负责交付校验和发布。编译、监听、预览由 Netba CLI 公开 SDK 提供，调试使用浏览器开发工具。

内置扩展在 web/core.js 注册，通过 web/extension.js 管理激活、取消与释放。后续 NetbaDB、NetbaServer 和 NetbaIoT 可按此入口接入独立视图，API 和数据绑定复用审阅流程，部署接在构建验证之后。当前不加载项目中的第三方插件。

## 从内置版迁移

1. 关闭旧编辑器，先备份项目、.netbaui 和浏览器用户配置。保留原目录和浏览器配置，端口被占用会改变浏览器存储来源。
2. 在原项目运行 `netba studio dev`。核对草稿、历史和预览，保存前审阅差异。原有配置、路径、生成标记和历史格式保持不变。
3. 旧脚本改用 `netba studio dev`。仅预览时执行 `netba ui dev`，无需设置外部编辑器路径。
4. 需要回退时关闭新版，并恢复与所选旧版本匹配的完整工具包。先核对未保存草稿和历史，不要删除元数据或直接覆盖用户修改。版本和对照命令见 [CLI 集成与回退](docs/netbacli.zh-CN.md)及[迁移记录](docs/migration-log.zh-CN.md)。

[NetbaCLI 迁移清单和命令对照](docs/netbacli.zh-CN.md) · [架构及本机浏览器分组验证](docs/architecture.zh-CN.md)
