# NetbaStudio contributor guide

Keep Studio simple, native, offline-capable, and safe for existing projects and user data.

## Project

NetbaStudio is a Rust local IDE for NetbaUI projects, with a local HTTP service and native HTML, CSS, and JavaScript ES modules. The Studio host, editor, project browser, draft recovery and interactive batch tools live in `src/`. The browser UI lives in `web/`. NetbaUI owns the framework assets. NetbaCLI owns the compiler, shared tools, configuration and build behavior. Use the pinned netba-tools SDK and its public compiler API. See `docs/architecture.md` and `docs/migration-log.md` for current boundaries and migration history; `docs/studio-migration.md` is a proposal, not a description of current behavior.

- Inspect relevant code, tests, and documentation before changing behavior. Prefer native APIs, existing dependencies, and the simplest maintainable solution; justify new dependencies or abstractions. Node.js is a development tool, not a production runtime requirement.
- Preserve project formats, paths, generated-file ownership, commands, output, and existing workflows unless a deliberate change is documented. Opening a project must not rewrite it. Record source revisions when importing code, assets, or tests.
- Preserve drafts, history, recovery, and upgrade data. Check for external changes and stale reviews before writes; retain recoverable data and report conflicts and failures. Never remove user files or overwrite unexpected changes without authorization.
- Keep releases reproducible and independent of a sibling checkout. Pin compatible SDK and UI assets, detect mismatches before project writes, and maintain offline operation without mandatory accounts, remote services, or CDN dependencies.

## UI and security

- Use semantic HTML and native behavior. Support keyboard operation, visible focus, accessible names and errors, responsive layouts, sufficient contrast, and reduced motion; target WCAG 2.2 AA. Initialize and clean up interactive resources explicitly.
- Treat project files and external input as untrusted. Use safe DOM APIs, validate paths and inputs, and do not execute data as code. Avoid logging sensitive data.
- Keep management and editor interfaces local, and preserve isolation from draft and application previews, including Host, Origin, request marker, CSP, request-size, and path checks. Preview endpoints must not expose editing operations.

## Verification and workflow

- Add or update meaningful tests for changed behavior, including compatibility, conflicts, failed writes, and recovery where relevant. Test browser changes in real browsers, including keyboard and accessibility behavior. Run Firefox only on Linux; a test machine is available at `ssh afxcn@192.168.2.101`.
- Use the actual commands in `README.md` and the relevant package scripts for formatting, linting, builds, tests, benchmarks, and packaging. Verify standalone assets and offline operation when distribution changes. Report checks performed, failures, and unverified items.
- Write public documentation and source comments in English, adding Simplified Chinese documentation where appropriate. Update docs for behavior changes and distinguish plans from implemented features.
- After each task, commit its changes, merge the task branch into its target branch, clean up the task branch, and push. When working directly on the target branch, commit and push without an unnecessary merge. Preserve unrelated changes and branches; report any incomplete step.
