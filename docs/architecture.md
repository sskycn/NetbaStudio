# Studio architecture and NetbaCLI extraction

[简体中文](architecture.zh-CN.md) · [Build and install](../README.md) · [Original migration](migration-log.md)

## Audit and data ownership

The review starts at NetbaStudio `a8b73d9`, with NetbaUI pinned to `f163d5a`.
The original navigation awaited independent reads, refresh returned early when
busy and save read each file again after applying it. Delayed reads, an overlapping
tree request and a failed state fetch reproduced the three problems against that
kit. [Regression cases](../tests/concurrency.spec.mjs) use disposable projects
and controlled responses. No project conversion, database migration or SDK update
is needed.

| Owner | Scope |
| --- | --- |
| `web/core.js`, `extension.js` | Trusted module selection, lifetime and owned contributions |
| `workbench.js` | UI Designer composition, mode and layout, active document, commands and review orchestration |
| `workspace.js`, `tabs.js`, `file-list.js`, `asset-cache.js` | Navigation, consistent refresh, tab identity, file view and bounded resource reads |
| `editor.js`, `search.js`, `ranges.js` | Lazy source editor, folding, substitutions and UTF-8 span conversions |
| `canvas.js`, `handles.js`, `styles.js` | Script-free visual surface, gestures, incremental document and style changes |
| `sessions.js`, `drafts.js`, `draft-versions.js` | Project journal queue, cross-window notification, IndexedDB, undo and recovery |
| `save.js`, `conflicts.js`, `project-operations.js`, `preview-coordinator.js`, `publication.js`, `build.js`, `work-diagnostics.js`, `runtime-preview.js` | Receipts, reviewed operations, builds, diagnostics, preview frames and trace events |
| `studio.js`, `project-browser.js`, `project-review.js`, `review-diff.js`, `batch.js` | Project tools, source selection, OpenAPI synchronization and review UI |

The active text tab and displayed design page can differ in split mode.
Each activation owns its tab map and draft session. Clicking an existing tab
also supersedes pending navigation. Reads share one promise per entry and
cache generation. Success and failure both check the selection and generation.
An obsolete completion can retry only while its selection is current, up to
three total attempts. A current failure is reported once and evicted. A refresh captures tab identity,
digest and ownership, checks the tree and state revisions, and publishes the
pair together. Project revisions describe configuration and ownership. The
watched digest detects source-only edits. Changes during a pass request another
pass. A pending redraw survives modal dialogs and writes, including a
failed load from an earlier write generation. The file index is cached by
snapshot identity. Asset reads share promises in a bounded cache with two
parallel lanes. Three incompatible
snapshot pairs produce an error while keeping the previous view.

The explorer keeps matching rows attached during refresh, including when a
pointer is pressed. OpenAPI document imports have a separate worker with one
pending slot. Editor requests remain ordered in a queue limited to eight
pending requests and 16 MiB of pending bodies per project session. HTTP 429
indicates rejection before dispatch. A source edit can
invalidate an in-flight scan or preview. Only the current render may update
the canvas. The preview uses a separate origin and existing sandbox policy.
A failed temporary build retires stale links and keeps the editor buffers.
The stage, canvas, tree and source editor defer resize-driven layout writes to
the next animation frame. Stopping a module cancels its queued frames.

## Publication and recovery

1. Finish the active gesture, snapshot drafts and check both the project journal
   and other writers. Review the staged build. Before confirmation, verify the
   same tab buffers, digests, owners and journal stamp again.
2. The native worker consumes the review ID once. Writers use the same
   project write lock, then re-open configuration and hold the draft guard.
   Unstamped changes from other tools reject affected active drafts. Each
   replacement checks the previous bytes, synchronizes a staged file and
   uses no-clobber creation for new paths. Build failure rolls back in reverse
   order. Concurrent third-party edits prevent destructive rollback.
3. A confirmed workbench response includes `written`, a map from project-relative
   changed paths to SHA-256 digests of the reviewed content. Removed paths are
   absent. Advance the saved base using the reviewed text. Keep newer input dirty.
   The legacy build fields remain available. Manifest-only saves keep their
   existing acknowledgement.
4. On rejection, retain drafts and review again after reconciliation. On a
   lost response, inspect disk, project history and the draft comparison before
   retrying. Never replay an ambiguous write automatically. Only an explicit
   queue rejection before dispatch can trigger transport retries.
5. Before accepting a disk reload, recheck the reviewed digest, ownership,
   project revision and tab identity. For a peer merge, confirm the same
   active draft version. Keep the local edit when the comparison is stale.
6. If publication succeeded but synchronization failed, refresh the workspace
   or choose **重试同步** in project tools. This reads project state and can
   reconcile the latest draft snapshot. It never resubmits the consumed plan.
   Preserve `.netbaui`, browser storage and unsaved text until reconciliation.
   For an interrupted journal entry inspect the restore diff before applying.

## Bundled module interface

Register only statically chosen loaders in `web/core.js`. A module supplies
either `activate(context)` or `load()` resolving to an ES module with that
export. `start(id)` rejects duplicate starts. Different IDs can coexist.
`stop(id)` immediately aborts the activation signal and withdraws commands,
services, listeners, menus and panels. Await the returned promise for activation,
reverse-order cleanup and pending command and event handlers to settle.
`destroy(id)` also unregisters it. Omitting the ID affects all modules.
Starting the same ID during teardown waits for that generation, including when
it was destroyed and registered again. Listen for abort in any work that
would otherwise wait indefinitely. Never await your own stop from a handler.

UI Designer cancels draft queries on stop. Pending journal writes stay in order and the module waits for them before closing the store.

| Context API | Contract |
| --- | --- |
| `signal`, `own(cleanup)` | Attach cancellable listeners and register cleanup in reverse order. A late activation contributes its returned disposer to the same teardown. |
| `command(id, fn)`, `execute(id, ...args)` | Synchronous or asynchronous handler. The caller handles command errors. |
| `menu(id, descriptor)`, `panel(id, descriptor)` | Register display metadata or an existing element. The host uses `list(kind)` to enumerate contributions. |
| `on(name, fn)`, `emit(name, data)` | Individual listener failures are reported without stopping delivery. |
| `provide(id, value)`, `service(id)` | Resolve a service while its owner is active. Avoid storing references after stop. |

Registrations return a release function. Duplicate keys in a category are
rejected. Failed activation rolls back that owner's resources. Use scoped
names such as `designer.save`. Future NetbaDB, NetbaIoT and NetbaServer views
can use separate IDs. No project script or external plugin is loaded.

## Native interface and CLI migration

The Cargo package remains `netbastudio`. The library target is `netba_tools`.
Use `default-features = false` for a headless consumer. The `studio` feature
includes the editor HTTP host, browser assets, project manager, interactive
source and design helpers, and draft editing endpoints. The headless toolchain
still checks the journal to protect user edits. Shared document generation,
link rewriting, review staging, history and rollback stay in one implementation.

| API | Contract |
| --- | --- |
| `cli::parse(args)` | Returns an Invocation with options, action and output mode. Exclude the executable. Parsing leaves filesystem writes to dispatch. |
| `ToolReport::write_to`, `Status::exit_code` | Use caller-owned streams for JSON or text. Convert to a process status only at the outer boundary. |
| `Development::watch`, `Development::dev`, `preview_port()` | Run without the Studio host. Only dev has a preview port. |
| `execute(ProjectOptions, Command)` | Performs init, build, check, test, OpenAPI, upgrade, content or publish. Pass an explicit working directory and SDK assets when embedding. |
| `ToolReport` | `status` maps to 0 success, 1 failure, 2 pending review. `data` preserves per-command JSON. Human output and diagnostics are separate. |
| `Development::<T>::open(&mut options, serve, reload)` | Uses the public SDK watcher. Disable serving for watch, enable for dev. The host chooses a request type and owns termination. |
| `sender()`, `run(callback)` | Handle ready, built and request events. Send `Message::Stop` on shutdown. The host owns OS signal handling. |

The launcher delegates to `cli::parse` and emits one JSON document for a
structured command. Configuration and argument failures use the SDK issue
adapter with fallback NB5002. Compiler issues retain their codes. Editor
responses keep NB8001 as their fallback. OpenAPI keeps its versioned report,
diagnostics and NB8002 fallback. Consumers must check status as well as the
payload. No credentials or draft contents belong in diagnostic logs.

Next, build a NetbaCLI adapter against the headless target, compare every
command's arguments, text, JSON, exit status, tree and output against the current
binary, then move the library to a shared versioned package and pin both hosts.
The existing Studio command aliases remain until consumers can upgrade. Keep
interactive confirmation and editor sessions in Studio. A separate repository
and a third-party plugin loader are outside this change.

The [migration checklist](netbacli.md) lists files, compatibility cases and rollback gates.

## Verification

```sh
cargo clippy --release --locked --no-default-features --lib -- -D warnings
cargo test --release --locked --no-default-features --lib --test tools
pnpm build
pnpm test
pnpm test:browser tests/concurrency.spec.mjs --project chromium
pnpm benchmark
pnpm pack:studio
node scripts/check-compat.mjs /absolute/path/to/archived/netbaui-rs
```

The regular build and full browser commands are in the README. Linux runs
Chromium, Firefox and WebKit. All jobs run Node tests and an isolated Rust build.
Windows and macOS run Chromium smoke tests. macOS also runs WebKit smoke tests. Test Firefox only on Linux. The benchmark checks retained
resources, incremental editing, warm file switching and generated-page filtering.
Switch latency measures synchronous click handling, separately from frame timing.

On the macOS test host, a long-lived WebKit process stalled when opening its
64th page, even against a static local HTML fixture. To run all cases with
fresh browser processes and preserve each shard's failure evidence, use

```sh
for part in 1 2 3 4; do
  pnpm test:browser --workers 2 --shard="$part/4" --output="test-results/part-$part" || exit 1
done
```
