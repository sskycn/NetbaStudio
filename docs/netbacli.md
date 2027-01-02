# Using Studio from Netba CLI

[简体中文](netbacli.zh-CN.md) · [Build and install](../README.md) · [Architecture](architecture.md)

[Netba CLI](https://github.com/sskycn/netbacli) supplies the netba command. Install the matching netba-studio-host alongside it, set NETBA_STUDIO_BIN to an absolute path, or register the host as studio. Use `netba studio` for visual editing and `netba studio projects DIRECTORY` for project management. Build, check, watch, OpenAPI, upgrade and publish can run with the CLI alone. `netba studio dev` normally launches the editor host; use `netba ui dev` for application preview without it.

## Ownership

Studio pins netba-tools from NetbaCLI in Cargo.toml. Its editor-api feature exposes project metadata, code generation, publishing transactions, review and recovery checks. The compiler is available through netba_tools::compiler. Studio retains interactive batch selection, draft writes, editor sessions, project browser and visual tools. Its host accepts a versioned EditorSession from the CLI. Both processes validate the runtime before project writes. See [architecture](architecture.md).

## Integration and rollback

Build the host and install a compatible CLI as shown in the [README](../README.md). Set NETBA_BIN to the absolute CLI path if needed. Run `pnpm test`, then `node scripts/compare-tools.mjs /path/to/archived/netbastudio`. The archived argument must be a CLI executable supporting the legacy `netbastudio` grammar, not the editor host. A copy of a compatible netba executable named netbastudio beside its original ui/ directory also selects that grammar. The comparison checks four templates, output digests, diagnostics, JSON and exit codes with an empty PATH. The older `scripts/check-compat.mjs` targets the pre-split command grammar and has not been adapted to the current `netba studio` CLI; it is not a current compatibility check.

Close sessions before switching versions. Keep original project files, browser storage, drafts, history and ownership ledgers. To revert to Studio 9bd9085 and CLI 9c7f876 use the previous complete kit with its matching runtime. Switching programs cannot undo application edits.
