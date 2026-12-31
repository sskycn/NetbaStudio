# Using Studio from Netba CLI

[Netba CLI](https://github.com/sskycn/netbacli) builds and distributes the only executable, `netba`. Use the full kit for `netba studio dev` and `netba studio projects DIRECTORY`. Both kits run `netba ui build`, `netba ui dev`, `netba ui openapi` and the other non-interactive tools.

## Ownership

The CLI parses options and manages signals, diagnostics, exit codes and packaging. Studio exposes `netba_tools` as a library. The host passes typed `ProjectOptions` and `Command` values to `execute`. OpenAPI uses `OpenApi` and `OpenApiMode`. The library validates runtime files, project ownership, review hashes, draft conflicts and writes. Disable the default `studio` feature to exclude the web editor and multi-project manager. See [architecture](architecture.md).

## Integration and rollback

Build the fixtures and the CLI against this checkout as shown in the [README](../README.md). Set `NETBA_BIN` to the absolute path of the new full kit executable. Run `pnpm test`, then `node scripts/compare-tools.mjs /path/to/archived/netbastudio` with a matching archived Studio release. The comparison uses disposable projects, empty PATH, four templates, output hashes, diagnostics, JSON and exit codes. For an older integrated UI release use `node scripts/check-compat.mjs /path/to/archived/netba`.

Upgrade the CLI pins after validating the SDK revision and `runtime.json`. To roll back, close the active session and restore the previous complete kit. Keep the original project, browser profile and journal. Changing executables does not undo file edits.
