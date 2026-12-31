# NetbaStudio contributor guide

**Simple to use. Native by default. Preserve projects and user data. No unnecessary runtime or abstraction.**

This guide applies to all contributors and coding agents across the repository. **MUST** marks a requirement, **SHOULD** a recommendation that warrants justification for exceptions, and **MAY** an option.

The repository currently contains a migration proposal, not an implementation or established build and test commands. `docs/studio-migration.md` describes the intended migration from NetbaUI Studio; its interfaces, paths, and release plans are proposals, not claims about existing functionality. Check the actual repository and the relevant NetbaUI revision before implementing or documenting them.

## Purpose and boundaries

NetbaStudio is intended to be an independent local development tool for editing NetbaUI projects. It owns the editor experience, project editing and writes, drafts, history, recovery, and Studio-specific code generation and commands. NetbaUI owns its UI library, compiler, project configuration and build behavior, and general-purpose development and preview services.

- Preserve the ability to open existing NetbaUI projects without converting or silently rewriting them. Keep Studio-specific logic out of the NetbaUI compiler and avoid maintaining a second implementation of compiler behavior.
- Prefer a Rust executable, a local HTTP service, and native HTML, CSS, and JavaScript ES modules, consistent with the migration proposal. Node.js and browser testing tools MAY be used for development and testing; they MUST NOT become a production runtime requirement without an explicit decision.
- Keep the tool usable offline. Do not add remote services, background downloads, mandatory accounts, or external CDN dependencies without an explicit product decision.
- Preserve existing user workflows and generated output during migration. Do not redesign the interface or change generated templates as an incidental part of moving the implementation.

## Decide before implementing

Every feature MUST solve a concrete user problem and justify its complexity. Prefer readable code, explicit control, predictable behavior, composition, and stable solutions. Avoid speculative abstractions, unnecessary layers, and premature optimization.

Before writing code, consider what native HTML and CSS can handle, whether a small JavaScript function is sufficient, whether existing NetbaUI functionality can be reused, and what concrete need justifies a dependency or abstraction. Choose the simplest solution that meets correctness, accessibility, security, maintainability, and performance requirements.

## Migration and compatibility

- Treat the migration proposal as a design baseline and verify assumptions against the relevant NetbaUI source and tests. Record the source revision when importing code, assets, or tests. Keep the initial import easy to compare with its source, and separate substantive changes where practical.
- Preserve project configuration, source paths, generated-file ownership, command arguments, output formats, exit codes, and documented behavior unless a deliberate change is agreed and documented. Opening a project alone MUST NOT rewrite its configuration or managed source files.
- Preserve existing draft, history, recovery, and upgrade data and their compatibility with the original tool. Never clear or overwrite user data as a shortcut. Check for external modifications and stale reviews before applying changes; retain recoverable history and report conflicts or failures clearly.
- Reuse NetbaUI's project and build APIs rather than duplicating configuration parsing or compiler logic. Keep cross-repository interfaces explicit and tested. Avoid circular dependencies between the compiler and Studio.
- Pin and record compatible compiler and UI asset versions for reproducible releases. A release MUST NOT depend on a sibling checkout. Detect missing or mismatched assets before writing to a project and provide an actionable error.
- Do not remove the original Studio implementation or claim migration compatibility until the agreed cross-repository and release checks pass.

## UI and accessibility

- Prefer semantic HTML and native browser behavior. Use CSS for presentation and JavaScript only for behavior that HTML and CSS cannot reasonably provide. Keep the DOM and public interfaces simple.
- Accessibility is mandatory. Target WCAG 2.2 AA where applicable. Preserve keyboard operation, visible focus, accessible names, appropriate focus management, sufficient contrast, reduced motion preferences, and accessible validation and error feedback. Use ARIA only when necessary.
- Keep layouts responsive, interactions consistent, and visual hierarchy clear. Avoid unnecessary frameworks, runtime CSS-in-JS, heavy effects, and gratuitous motion. Integrate with NetbaUI through its public assets and interfaces.
- Make initialization and cleanup explicit for interactive modules. Prevent duplicate initialization and release listeners, timers, observers, and other resources when no longer needed.

## Security and data integrity

- Treat project files, generated content, browser input, and external data as untrusted. Use safe DOM APIs such as `textContent` for text. Do not inject untrusted HTML, execute data as code, or use `eval()`.
- Keep editor and management interfaces local. Preserve the existing isolation between management, editor, draft preview, and application preview, including applicable Host, Origin, request marker, CSP, request-size, and path checks. Preview endpoints MUST NOT expose editing operations.
- Validate paths and inputs before reading or writing. Make writes and recovery robust against failures and concurrent changes. Do not overwrite unexpected changes or remove user files without explicit authorization.
- Do not log or persist credentials, tokens, or sensitive project data unnecessarily. Surface errors rather than silently ignoring them.

## Dependencies and performance

Prefer native APIs and existing dependencies. Assess each new dependency for necessity, maintenance, license compatibility, security, runtime and distribution cost, and replacement cost. Keep optional functionality isolated and avoid requiring a framework runtime or network access in production.

Keep editing responsive and update only affected state and DOM where practical. Measure meaningful regressions rather than guessing. The migration proposal lists baseline performance targets; verify them against actual migrated benchmarks before claiming compliance.

## Change workflow and definition of done

Before editing, inspect relevant source, documentation, configuration, tests, and repository conventions. Reuse existing implementations where appropriate. Keep changes focused, preserve unrelated work and backward compatibility, and document intentional breaking changes. Never assume commands, paths, dependencies, or tools exist.

A feature is complete only when all applicable checks below are satisfied.

- **Behavior and data** — Verify the requested behavior and edge cases, including failed writes, conflicts, recovery, and preservation of existing projects where relevant.
- **Tests** — Add or update meaningful tests for changed behavior. For migration work, compare against the original implementation and cover project compatibility, generated output, commands, and recovery as applicable.
- **Browsers** — Test browser-dependent behavior in real browsers where practical, including keyboard and accessibility behavior. Cover supported Chromium, WebKit, and Firefox environments as appropriate. Do not run Firefox tests on macOS; use Linux for Firefox coverage. A common Linux test machine is available at `ssh afxcn@192.168.2.101`.
- **Distribution** — When applicable, verify packaged assets, version matching, offline operation, and operation without a sibling NetbaUI checkout. Do not present proposed packaging as already available.
- **Documentation** — Write public documentation and source comments in English. Add Simplified Chinese documentation where appropriate. Update documentation when behavior changes. Keep examples accurate and runnable, and distinguish planned features from implemented ones.
- **Verification** — Run the applicable formatting, linting, type-checking, build, and test commands that actually exist. Report what ran, what passed or failed, and what remains unverified and why. Never claim an unexecuted check passed.
- **Git workflow** — After completing each task, commit the task changes, merge the task branch into its target branch, clean up the task branch, and push the result to the remote. When working directly on the target branch, commit and push without an unnecessary merge. Preserve unrelated changes and branches, and report any step that could not be completed.
