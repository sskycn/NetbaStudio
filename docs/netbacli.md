# NetbaCLI extraction checklist

[Architecture](architecture.md) · [中文架构与执行指南](architecture.zh-CN.md)

The current delivery stays inside NetbaStudio. The package is `netbastudio`,
the library is `netba_tools`, and a headless host disables default features.
The compatibility launcher and its existing commands remain available.

## Source boundaries

| Shared with a future CLI | Ownership |
| --- | --- |
| `src/tools`, `src/report.rs` | Argument grammar, operation dispatch, development loop, output streams and status |
| `src/runtime.rs`, `runtime.json`, Cargo lock | Public SDK revision, UI version, export map and file digests |
| `src/workspace` | Project settings, ownership, path checks, reference updates, staged files, history, recovery guards and upgrades |
| `src/designer`, `templates/` | OpenAPI, content, contracts and code generation. Generated JS also serves the preview under the previous URLs. |
| `src/build` | Typed source changes, dependency checks, staged validation and publication |

Keep `src/main.rs`, `src/core`, `src/editor`, `web/`, the project manager,
the OpenAPI editor adapter and browser draft endpoints in Studio. The last
three are feature gated within otherwise shared directories. Retain the
read-side draft guards, locks, backup and restoration code in shared tools.
The CLI must reject changes to affected active drafts. Only the interactive
host owns confirmations, tabs, browser storage and the editor HTTP listener.

## Host interface

* Call `cli::parse` with argument strings excluding the program name. Select
  an `Action` and set the returned project options' working directory and
  matching UI root. The host supplies a local executable name, help, version
  and project-manager policy. The parser starts no services.
* `Action::Tool` carries a `Command` for `execute(options, command)`. Use
  `ToolReport::write_to(json, stdout, stderr)` and `Status::exit_code()`.
  A completed operation can return a failure report. Convert a top-level
  setup or validation error with `ToolReport::failure`. The existing launcher
  also prints the setup error on stderr for compatibility.
* Use `Development::watch` for file watching and `Development::dev` for an SDK
  preview. Check `preview_port()`, retain `sender()`, consume `run` events and
  send `Message::Stop` from the host. Studio uses `Development<T>::open`
  to provide an editor request type. Keep signal handlers in the host.
  After watch or dev, run a production `build` before `check --deep`.
  Development assets can have different names. A missing production file
  can trigger `NB2001` when checking a development build.
* Exit 0 means success, 1 means a failure and 2 means changes pending in
  check mode. Keep the original SDK issue codes, NB5002 for argument errors,
  NB8001 for editor fallback and NB8002 for OpenAPI fallback. OpenAPI uses
  its versioned blocked report. Keep the existing JSON schemas and avoid
  adding banners or progress logging to structured stdout.
* Reject repeated options, alias collisions, opposing boolean flags,
  incompatible output options, missing values and invalid ports before
  writes. Upgrade requires a reviewed hash for writes. Keep `--` as the
  option terminator. Distinguish an invalid request from changes waiting
  for review.

## Verification and cutover

1. Run `cargo fetch --locked` and `pnpm build`. Run
   `node scripts/check-headless.mjs` to compile and exercise the library
   offline from an isolated copy without the Studio launcher, host, editor
   and browser UI. The test consumer uses the public Rust API.
2. Extract an archived Studio kit of the matching product and SDK version in
   a separate directory. Run `node scripts/compare-tools.mjs OLD_BINARY`
   against the current kit. Pass a candidate as an optional second executable.
   The runner empties PATH, uses disposable projects, compares parsed JSON,
   text, stderr, exit codes and SHA-256 file trees for four templates. It
   normalizes temporary paths. Run the negative cases in `tests/cli.test.mjs`
   separately because obsolete flags previously accepted by mistake must fail.
3. Use `scripts/check-compat.mjs` with the archived framework CLI for the
   draft, history and project round trip. Run `pnpm test`, browser tests,
   `pnpm benchmark` and `pnpm pack:studio`. Check all platform jobs.
4. Before a later repository split, assign a shared package version, publish
   its exact SDK and asset requirements, exercise both adapters against the
   same fixtures and pin both consumers. Keep Studio's compatibility commands
   until downstream scripts have migrated. No extraction is performed here.
5. Roll back by restoring the prior executable and matching UI kit together.
   Keep project sources, `.netbaui`, IndexedDB, backups and user settings in
   place. Review history before applying any project rollback.

## CI operations

A cancelled macOS job with no runner or steps can reflect hosted ARM64
capacity. Inspect that job's check annotations. If the job was never acquired,
rerun only the affected job on the same SHA. A failure after setup needs its
test logs and artifacts inspected before retrying. Keep browser assertions
enabled. The macOS WebKit process isolation procedure is in the architecture
guide. Firefox runs on Linux.
