# Netba Studio

[English](README.md) · [UI Designer](docs/dev-studio.zh-CN.md) · [OpenAPI 命令](docs/openapi-cli.zh-CN.md) · [迁移记录与回滚](docs/migration-log.md) · [架构与 Netba CLI](docs/architecture.zh-CN.md)

Netba Studio 是面向 Netba 生态的本地集成开发环境。首个产品模块 UI Designer 保留可视化设计、源码编辑、API 页面生成、多项目管理、构建和预览。现有 NetbaUI 项目无需转换。

## 安装与使用

安装 [Netba CLI](https://github.com/sskycn/netbacli) 完整包。用同名 .sha256 文件核对压缩包，解压到独立目录，将该目录加入 PATH。保留可执行文件、manifest.json 和 ui/ 的相对位置。Windows 使用 netba.exe。运行安装包无需源码、Node.js 或 Rust。仅打开可信项目。

```sh
netba studio init demo --template shell
cd demo
netba studio dev --reload
```

已有项目在项目目录只运行最后一行。打开终端中 **Netba Studio** 对应的本机地址，另一个地址是应用预览。Ctrl+C 停止。使用 `netba studio projects 目录` 管理多个项目。用 `netba studio build` 和 `netba studio check --deep` 构建并校验，部署时只取应用产物。静态站点可用普通 HTTP 服务，使用业务 API 或 SSR 的项目仍需相应后端。

## 从源码构建

首次构建需要访问依赖仓库和 Cargo.toml 锁定的 NetbaUI Git 提交。使用 Rust 1.100.0、Node.js 24.22.3、pnpm 12.4.1 和 tar。

```sh
rustup toolchain install 1.100.0 --profile minimal --component rustfmt,clippy
export RUSTUP_TOOLCHAIN=1.100.0
npm install --global pnpm@12.4.1
pnpm install --frozen-lockfile
pnpm build
NETBASTUDIO_SOURCE="$PWD" node ../netbacli/scripts/build.mjs
export PATH="$PWD/../netbacli/kit:$PATH"
netba studio --version
cargo test --release --locked
cargo test --release --locked --no-default-features --lib --test tools
node scripts/check-headless.mjs
pnpm test
pnpm exec playwright install chromium webkit
# Linux 另执行 pnpm exec playwright install firefox
pnpm test:browser
pnpm benchmark
```

`pnpm build` 只在 `kit/` 中准备 SDK 测试资源。上述联调步骤假定 netbacli 仓库与本仓库同级。也可将 `NETBA_BIN` 设为已有完整包中 netba 的绝对路径。CI 直接链接本次提交的库源码。Netba CLI 统一负责参数解析与分发。升级 SDK 时更新 Cargo.toml 和 Cargo.lock，再用 `node scripts/build.mjs --update-runtime` 更新并审阅运行库清单。

## 模块与扩展

Core 负责本机服务和项目会话，Workspace 管理文件、配置、草稿与历史。UI Designer 负责页面设计、契约同步和变更计划。Editor 处理代码、源码范围与引用更新，Build 负责交付校验和发布。编译、监听、预览由 NetbaUI 公开 SDK 提供，调试使用浏览器开发工具。

内置扩展在 web/core.js 注册，通过 web/extension.js 管理激活、取消与释放。后续 NetbaDB、NetbaServer 和 NetbaIoT 可按此入口接入独立视图，API 和数据绑定复用审阅流程，部署接在构建验证之后。当前不加载项目中的第三方插件。

## 从内置版迁移

1. 关闭旧编辑器，先备份项目、.netbaui 和浏览器用户配置。保留原目录和浏览器配置，端口被占用会改变浏览器存储来源。
2. 在原项目运行 `netba studio dev`。核对草稿、历史和预览，保存前审阅差异。原有配置、路径、生成标记和历史格式保持不变。
3. 旧脚本改用 `netba studio dev`。仅预览时执行 `netba ui dev`，无需设置外部编辑器路径。
4. 需要回退时关闭新版，用原来的 NetbaUI 361ef0e 版本重新打开。先核对未保存草稿和历史，不要删除元数据或直接覆盖用户修改。详细对照命令见[迁移记录](docs/migration-log.md)。

[NetbaCLI 迁移清单和命令对照](docs/netbacli.md) · [架构及本机浏览器分组验证](docs/architecture.zh-CN.md)
