# Netba Studio migration record

[简体中文](migration-log.zh-CN.md) · [Current architecture](architecture.md) · [CLI integration and rollback](netbacli.md)

This record describes historical stages. For current ownership, commands and workspace behavior, see [current architecture](architecture.md) and the [integration guide](netbacli.md).

## Standalone host and shared development tools

At Studio 9bd9085 the SDK and command operations still lived in separate upstream repositories. NetbaCLI b906412 now owns the compiler and netba-tools. Studio pins that revision, builds its own editor host and validates the shared runtime. See [current integration and rollback](netbacli.md). The following sections document earlier revisions.

## Source audit and rollout plan

The baseline is NetbaUI 0.13.0, commit `361ef0e9f8a1c1a932df3ca80062ab8ca6a24972`.
This includes the purchasing controls and pending-panel fixes after the earlier proposal.
The original Studio subtree has 79 files. The only supported host was the compiler
binary. Its private watch loop handled editor calls, served previews and started
project sessions. The CLI also owned the templates and diagnostic adapter.
The web server embedded three modules from the UI source tree. Tests selected
a private Node bridge and read files relative to that checkout. The native
packager used editor commands to prepare Fleetdesk.

1. Preserve the original subtree history and snapshot tests, fixtures and docs.
2. Make the build loop, template initialization, diagnostics, link spans, settings
   and runtime distribution available through the NetbaUI Rust SDK. Keep the
   built-in editor working during extraction.
3. Build an independent native tool against the pinned SDK. Separate session
   lifecycle, workspace, editing, designer, build and extension boundaries.
   Keep generated templates, storage keys and project file formats unchanged.
4. Compare disposable projects and offline distributions with the old binary.
   Exercise the Node and browser suites and standalone NetbaUI builds.
5. Only after verification, retire the original implementation, switch legacy
   entry points, remove checkout coupling from the tests and release pipeline,
   then re-run both suites before merging.

The pre-cutover binary and Git revision are rollback points. Stop one editor
before starting the other. Do not delete project metadata or browser storage.

## Ownership after extraction

The original path history was filtered into a separate Git ancestry and joined at
`cdd12f0`. See [original commit IDs](source-history.txt). The final import tree was
compared to the original subtree before moving files. Tests, fixtures and manuals
were snapshotted separately. The initial public SDK commit is `6e76973`.
The old implementation was retired at `f163d5a` after standalone checks.
The exact SDK used by each build is recorded in Cargo.toml, Cargo.lock and the
archive manifest at that stage. The current host-only archive does not contain a manifest; its SDK pin is in Cargo.toml and Cargo.lock. Studio then used the project feature of netbaui-compiler. The
compiler and generated applications have no build dependency on Studio.

| Boundary | Implementation and responsibilities |
| --- | --- |
| Studio Core | src/main.rs, src/core and web/core.js own startup, loopback endpoints, session lifetime, diagnostics and page activation. |
| Workspace | src/workspace owns projects, managed writes, drafts, review, conflicts, history, recovery and upgrades. The SDK resolves project configuration. |
| UI Designer | src/designer and web/workbench.js, web/studio.js and their ES modules own canvas tools, page generation, forms and OpenAPI. |
| Editor | src/editor and the source tools in web own source ranges, code and file changes, search and reference updates. |
| Build | src/runtime.rs verifies the SDK assets. src/build owns publication and verification. Core uses Project, Preview and dev_support for serialized builds, reload, logs and diagnostics. Debugging uses browser tools. |
| Extension | web/extension.js registers trusted bundled modules by ID. Activation receives an AbortSignal and may return a cleanup function. Current pages use document lifetimes. |

These are modules in one executable. Core coordinates sessions. Build can request
an editor review. Editor consults designer route ownership on page changes.
Designer stages edits against the workspace. Workspace owns the serialized
model, validated source access and history without importing any of those
callers. For offline upgrades, the launcher passes the saved-page migration
function to the workspace. The browser uses shared UTF-8 edits from ranges.js.
[Boundary tests](../tests/boundaries.test.mjs) check import directions and
ES module cycles.

## Future integrations

NetbaDB, NetbaServer and NetbaIoT can register separate
views behind this interface. API and binding tools can reuse the designer's
model and review operations. Deployment belongs behind an explicit Build action.
No external plugin loader, credentials store, database client, server management,
device integration or new deployment service ships with this migration.

## What to verify

| Check | Evidence |
| --- | --- |
| SDK | NetbaUI project-feature Rust tests exercise a standalone consumer. The public runtime exporter runs while building the Studio kit. |
| Data | Node tests exercise conflicts, history and recovery. The old and new executables are compared using the same UI distribution. |
| Installed editor | The archive is unpacked into a temporary directory and the binary is invoked with an empty PATH. The fixture compiler is never shipped. |
| Application | [The browser test](../tests/distribution.spec.mjs) compiles generated OpenAPI pages, removes the temporary workspace and serves only the saved static output with a sample API response. |
| Editor | Playwright covers workbench, source, projects, live reload, data, inventory, purchase approvals and Fleetdesk. Performance is checked with the Chromium benchmark. |

## Compatibility and reversal

* Stop the old editor before launching `netbastudio dev` in the same directory.
  Keep the same browser profile. Origin-specific browser storage depends on
  reusing the port, so release it first. Keep netbaui.config.json, the source
  tree and .netbaui together. Do not delete drafts or rewrite generated headers.
  Legacy generator attribution is part of the existing file digests.
* Use `netbastudio projects DIR` for `netbaui-rs studio DIR`. The studio alias
  remains available. The new terminal labels are Netba Studio and Netba Studio
  Projects. Adapt parsers that depend on the previous labels.
* For older scripts set NETBASTUDIO_BIN to the absolute path of the installed
  executable, or place the kit executable next to netbaui-rs with matching assets.
  The NetbaUI CLI can then forward dev, studio, openapi, upgrade, content and
  publish. Without a companion dev is preview-only. Use dev --no-studio to
  explicitly avoid forwarding. The optional process launch is outside the SDK.
* The historical `scripts/check-compat.mjs` compared generated source, metadata, output, drafts and history using temporary copies. It expects the old unprefixed command grammar and is not adapted to the current `netba studio` CLI. Keep the baseline and a backup before switching versions; use the current [integration guide](netbacli.md) for available checks.
* To roll back, stop Studio, restore the earlier CLI and corresponding UI kit
  together, and reopen the project in place. Review history before restoring any
  earlier file. To reverse the repository cutover revert the cleanup commit in
  NetbaUI and keep the Studio SDK pin until the prior workflow is verified.

## Preparation for a standalone CLI

Starting from `c122bf3`, shared file changes moved from the editor to
`src/build/changes.rs`, and literal references moved to `src/workspace/links.rs`.
The five generated client modules moved unchanged to `templates/`. Their published
names and preview URLs are unchanged. The typed tool and argument contracts,
verification steps and rollback conditions are in the [migration checklist](netbacli.md).
No user data conversion or standalone repository is part of this step.
