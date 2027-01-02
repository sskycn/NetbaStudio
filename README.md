# Netba Studio

[简体中文](README.zh-CN.md) · [UI Designer](docs/dev-studio.md) · [OpenAPI](docs/openapi-cli.md) · [Migration and rollback](docs/migration-log.md) · [Architecture and NetbaCLI](docs/architecture.md)

Netba Studio is a local IDE for the Netba ecosystem. UI Designer is its first product module. It includes a visual workbench, source editor, API page generation, project manager and local build and preview services. Projects remain standard NetbaUI projects.

## Install and open a project

Install [Netba CLI](https://github.com/sskycn/netbacli) and the matching Studio host. Verify each archive against its SHA-256 file. Extract into a new directory with netba, ui/, manifest.json and netba-studio-host side by side. Add that directory to PATH. Windows programs use the .exe suffix. Alternatively set NETBA_STUDIO_BIN to the absolute host path. The Studio archive contains the host only; the CLI archive supplies `netba`, `ui/` and `manifest.json`. No checkout, Node.js, Rust installation or online service is needed to run the editor. Open trusted projects only.

```sh
netba studio init demo --template shell
cd demo
netba studio dev --reload
```

For an existing project, run only the last command from its directory. Open the printed **Netba Studio** URL. The other URL serves the application. Stop with Ctrl+C. Use `netba studio projects DIRECTORY` to manage multiple projects. Use `netba studio build` and `netba studio check --deep` to generate and verify a site. Deploy only the application output. Its static pages can be served by any ordinary static server. Applications that call APIs still need their own backend.

## Build and release

Use Rust 1.100.0, Node.js 24.22.3, pnpm 12.4.1 and tar. The first build needs registry and Git access to the pinned NetbaCLI SDK. In a private organization configure read access for Cargo and the CI secret `NETBA_READ_TOKEN` if needed.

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
# On Linux also install Firefox
pnpm test:browser
pnpm benchmark
```

`pnpm build` prepares the native host and fixtures in kit/. The packaging command puts the host archive and checksum in artifacts/. The CLI supplies the runtime. The integration example above assumes a sibling CLI checkout. For tests, set `NETBA_BIN` to an installed CLI executable instead of adding the sibling kit to `PATH`. Commands typed as `netba` still require the CLI on `PATH` or an explicit executable path. On Windows use the .exe suffix. Run Firefox only on Linux.

To upgrade the SDK, update the NetbaCLI revision in Cargo.toml and refresh Cargo.lock. Rebuild and compare against an archived kit before shipping. The SDK verifies the version, package exports and JS/CSS hashes before project writes.

[NetbaCLI migration checklist and compatibility checks](docs/netbacli.md)
