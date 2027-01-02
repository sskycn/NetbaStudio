# Using Studio from Netba CLI

[简体中文](netbacli.zh-CN.md) · [Build and install](../README.md) · [Architecture](architecture.md)

[Netba CLI](https://github.com/sskycn/netbacli) supplies the netba command. Install the matching netba-studio-host alongside it, set NETBA_STUDIO_BIN to an absolute path, or register the host as studio. Use `netba studio` for visual editing and `netba studio projects DIRECTORY` for project management. Project commands such as build, check, dev, openapi, upgrade and publish can run with the CLI alone.

## Ownership

Studio pins netba-tools from NetbaCLI in Cargo.toml. Its editor-api feature exposes project metadata, code generation, publishing transactions, review and recovery checks. The compiler is available through netba_tools::compiler. Studio retains interactive batch selection, draft writes, editor sessions, project browser and visual tools. Its host accepts a versioned EditorSession from the CLI. Both processes validate the runtime before project writes. See [architecture](architecture.md).

## Integration and rollback

Build the host and install a compatible CLI as shown in the [README](../README.md). Set NETBA_BIN to the absolute CLI path if needed. Run `pnpm test`, then `node scripts/compare-tools.mjs /path/to/archived/netbastudio`. A copy of the previous netba executable named netbastudio beside its original ui/ directory also selects the legacy grammar. The comparison checks four templates, output digests, diagnostics, JSON and exit codes with an empty PATH. For a pre-split integrated UI release use `node scripts/check-compat.mjs /path/to/archived/netbaui-rs`.

Close sessions before switching versions. Keep original project files, browser storage, drafts, history and ownership ledgers. To revert to Studio 9bd9085 and CLI 9c7f876 use the previous complete kit with its matching runtime. Switching programs cannot undo application edits.
