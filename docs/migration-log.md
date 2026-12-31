# Netba Studio migration record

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
