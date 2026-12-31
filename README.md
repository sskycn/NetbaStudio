# Netba Studio

[简体中文](README.zh-CN.md) · [UI Designer](docs/dev-studio.md) · [OpenAPI](docs/openapi-cli.md) · [Migration and rollback](docs/migration-log.md) · [Architecture and NetbaCLI](docs/architecture.md)

Netba Studio is a local IDE for the Netba ecosystem. UI Designer is its first product module. It includes a visual workbench, source editor, API page generation, project manager and local build and preview services. Projects remain standard NetbaUI projects.

## Install and open a project

Install the full [Netba CLI](https://github.com/sskycn/netbacli) kit. Verify the archive against its adjacent SHA-256 file. Extract it into a new directory and put that directory on PATH. Keep the executable, manifest and `ui/` together. On Windows the executable is `netba.exe`. No Node.js, Rust toolchain, checkout or online service is needed to run the installed editor. Use trusted local projects.

```sh
netba studio init demo --template shell
cd demo
netba studio dev --reload
```

For an existing project, run only the last command from its directory. Open the printed **Netba Studio** URL. The other URL serves the application. Stop with Ctrl+C. Use `netba studio projects DIRECTORY` to manage multiple projects. Use `netba studio build` and `netba studio check --deep` to generate and verify a site. Deploy only the application output. Its static pages can be served by any ordinary static server. Applications that call APIs still need their own backend.

## Build and release

Use Rust 1.100.0, Node.js 24.22.3, pnpm 12.4.1 and tar. The first build needs registry and Git access to the pinned NetbaUI SDK. In a private organization configure read access for Cargo and the CI secret `NETBA_READ_TOKEN` if needed.

```sh
rustup toolchain install 1.100.0 --profile minimal --component rustfmt,clippy
export RUSTUP_TOOLCHAIN=1.100.0
npm install --global pnpm@12.4.1
pnpm install --frozen-lockfile
pnpm build
NETBASTUDIO_SOURCE="$PWD" node ../netbacli/scripts/build.mjs
export PATH="$PWD/../netbacli/kit:$PATH"
netba studio --version
cargo fmt --all --check
cargo clippy --release --locked --all-targets -- -D warnings
cargo test --release --locked
cargo test --release --locked --no-default-features --lib --test tools
node scripts/check-headless.mjs
pnpm test
pnpm exec playwright install chromium webkit
# On Linux also install Firefox
pnpm test:browser
pnpm benchmark
```

`pnpm build` prepares only SDK fixtures in `kit/`. The integration commands above assume a sibling netbacli checkout. Set `NETBA_BIN` to an absolute path to test an existing full kit instead. CI uses the current library sources. Netba CLI owns both distributions and all command-line parsing. Firefox runs only on Linux.

To update the SDK, change its Git revision in Cargo.toml, refresh Cargo.lock, run `node scripts/build.mjs --update-runtime` and review runtime.json. Validate against an archived CLI before shipping. A normal build rejects a different runtime. A custom `--ui-root` must provide the same version, package exports and JS/CSS bytes.

[NetbaCLI migration checklist and compatibility checks](docs/netbacli.md)
