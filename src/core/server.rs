//! Separate loopback editor. Only the dev worker owns the project and writes files.
use super::{Message, Preview};
use crate::{
    designer::content, designer::document, designer::generate, designer::openapi, designer::sync,
    editor::impact, editor::source, editor::work, workspace::history, workspace::links,
    workspace::recovery, workspace::store,
};
use netbaui_compiler::{BuildRequest, Manifest, Project, ProjectOptions};
use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
        mpsc::{self, Sender},
    },
    thread,
};
use tiny_http::{Header, Method, Request, Response, Server};

const MAX_BODY: usize = 1024 * 1024;
use crate::{StudioResult as Result, nonce};

fn respond_result(request: Request, error_status: u16, result: Result<Value>) {
    let (status, value) = match result {
        Ok(value) => (200, value),
        Err(error) => (error_status, crate::core::editor_error(error)),
    };
    respond(
        request,
        status,
        "application/json",
        value.to_string().as_bytes(),
    );
}

struct Review {
    plan: store::Plan,
    batch: Option<openapi::editor::Guard>,
}

pub(crate) struct Call {
    build: bool,
    review: Option<Box<Review>>,
    reply: Sender<Result<Value>>,
}

fn dispatch(tx: &Sender<Message>, review: Option<Review>, build: bool) -> Result<Value> {
    let (reply, rx) = mpsc::channel();
    tx.send(Message::Request(Call {
        review: review.map(Box::new),
        build,
        reply,
    }))
    .map_err(|_| "请重新启动开发服务")?;
    rx.recv().map_err(|_| "请重新启动开发服务")?
}

// A single worker owns the latest review for all editor modes. Document
// fetches and staging never block the HTTP listener or the build worker.
fn edit(
    options: &ProjectOptions,
    tx: &Sender<Message>,
    pending: &mut Option<Review>,
    draft: &mut Option<(Preview, tempfile::TempDir)>,
    index: &mut links::Index,
    path: &str,
    body: &[u8],
) -> Result<Value> {
    use openapi::editor;
    if matches!(
        path,
        "/plan" | "/batch/plan" | "/source/plan" | "/work/plan"
    ) {
        *pending = None;
    }
    if matches!(path, "/work/scan" | "/work/css" | "/work/fragment") {
        return work::scan(path, body);
    }
    if path == "/work/content" {
        return content::handle(body);
    }
    let workspace = store::Workspace::open(options)?;
    match path {
        "/source" | "/source/scan" => source::inspect(&workspace, body, path == "/source/scan"),
        "/work/tree" | "/work/read" | "/work/search" => work::inspect(&workspace, path, body),
        "/work/drafts" => recovery::handle(&workspace, body),
        "/work/media" => work::gallery(&workspace, index),
        "/work/wrappers" => Ok(generate::wrappers(&workspace)),
        "/work/deliver" => work::deliver(&workspace, options, body),
        "/work/diagnose" => work::diagnose(&workspace, options, body),
        "/work/impact" => impact::inspect(&workspace, index, body),
        "/work/history" => history::inspect(&workspace, body),
        "/work/rebase" => links::rebase(body),
        "/work/retarget" => links::retarget(&workspace, body),
        "/work/uses" => Ok(json!(index.analyze(&workspace)?)),
        "/work/preview" => work::preview(&workspace, options, body, draft),
        "/work/build" => dispatch(tx, None, true),
        "/source/plan" | "/work/plan" => {
            let plan = if path == "/work/plan" {
                work::review(&workspace, options, body, index)?
            } else {
                source::review(&workspace, options, body)?
            };
            let result = plan.describe();
            *pending = Some(Review { plan, batch: None });
            Ok(result)
        }
        "/batch" => editor::load(&workspace),
        "/batch/source" => editor::discover(&workspace, body),
        "/batch/design" => editor::design(&workspace, body),
        "/batch/validate" => {
            let page: generate::Page =
                serde_json::from_slice(body).map_err(|e| format!("配置格式错误 · {e}"))?;
            page.validate()?;
            Ok(json!({}))
        }
        "/batch/plan" => {
            let (plan, guard, result) = editor::review(workspace, options, body)?;
            *pending = Some(Review {
                plan,
                batch: Some(guard),
            });
            Ok(result)
        }
        "/plan" => {
            let draft = serde_json::from_slice(body).map_err(|e| format!("配置格式错误 · {e}"))?;
            let plan = workspace.plan(draft, options)?;
            let result = plan.describe();
            *pending = Some(Review { plan, batch: None });
            Ok(result)
        }
        "/apply" => {
            let request: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
            if pending
                .as_ref()
                .is_none_or(|p| request["id"].as_str() != Some(&p.plan.id))
            {
                return Err("变更预览已过期，请重新检查".into());
            }
            let review = pending.take().unwrap();
            if let Some(batch) = &review.batch {
                batch.verify(&workspace, request["confirmed"] == true)?;
            }
            dispatch(tx, Some(review), false)
        }
        _ => Err("Unsupported request".into()),
    }
}

pub(crate) struct Studio {
    server: Arc<Server>,
    options: ProjectOptions,
    pub diagnostic: Option<netbaui_compiler::Diagnostic>,
    routes: Vec<Value>,
}

impl Studio {
    pub fn url(&self) -> String {
        format!("http://{}/", self.server.server_addr())
    }

    pub fn start(
        options: ProjectOptions,
        project: &Project,
        tx: Sender<Message>,
        manager: Option<String>,
    ) -> Result<Self> {
        // IndexedDB is origin scoped. Prefer the same loopback port for a
        // reopened project, falling back to a free port on collision.
        let key = store::hash(&project.config().src.to_string_lossy());
        let port = 20000 + u16::from_str_radix(&key[..4], 16).unwrap() % 20000;
        let server = Arc::new(
            Server::http(("127.0.0.1", port))
                .or_else(|_| Server::http(("127.0.0.1", 0)))
                .map_err(|e| e.to_string())?,
        );
        let host = server.server_addr().to_string();
        let origin = format!("http://{host}");
        let csrf = nonce()?;
        let index = include_str!("../../web/index.html").replace("SESSION_TOKEN", &csrf);
        let bench = include_str!("../../web/workbench.html")
            .replace("SESSION_TOKEN", &csrf)
            .replace("MANAGER_URL", manager.as_deref().unwrap_or(""));
        let ui = project.ui_dist().to_owned();
        let listener = server.clone();
        // An OpenAPI download can take seconds. Keep one running and one
        // pending without blocking editor reads, draft flushes or reviews.
        let (imports, documents) = mpsc::sync_channel::<(Request, Vec<u8>, bool)>(1);
        thread::Builder::new()
            .name("netbaui-import".into())
            .spawn(move || {
                for (request, body, remote) in documents {
                    let result = document::editor(body, remote, request.url() == "/models");
                    respond_result(request, 422, result);
                }
            })
            .map_err(|e| e.to_string())?;
        // Preserve review ordering. Bound both the number of pending calls
        // and their total payload to the size of one large source request.
        let (edits, jobs) = mpsc::sync_channel::<(Request, Vec<u8>, bool)>(8);
        let queued = Arc::new(AtomicUsize::new(0));
        let worker_queued = Arc::clone(&queued);
        let worker_options = options.clone();
        let worker_tx = tx.clone();
        thread::Builder::new()
            .name("netba-editor".into())
            .spawn(move || {
                let mut pending = None;
                let mut draft = None;
                let mut index = links::Index::default();
                for (request, body, _) in jobs {
                    worker_queued.fetch_sub(body.len(), Ordering::Relaxed);
                    let (error_status, result) = match request.url() {
                        "/reconcile" => (422, sync::compare(&body)),
                        path => (
                            409,
                            edit(
                                &worker_options,
                                &worker_tx,
                                &mut pending,
                                &mut draft,
                                &mut index,
                                path,
                                &body,
                            ),
                        ),
                    };
                    respond_result(request, error_status, result);
                }
            })
            .map_err(|e| e.to_string())?;
        println!("Netba Studio: {origin}/");
        thread::Builder::new()
            .name("netbaui-studio".into())
            .spawn(move || {
                for mut req in listener.incoming_requests() {
                    let matches = |name, val: &str| header_is(&req, name, val);
                    let path = req.url().to_owned();
                    let file = (path == "/document" || path == "/models")
                        && matches("Content-Type", "application/octet-stream");
                    if !matches("Host", &host) {
                        respond(req, 403, "text/plain", b"Forbidden");
                    } else if req.method() == &Method::Get {
                        let (mime, data): (&str, &[u8]) = match path.as_str() {
                            "/" => ("text/html", index.as_bytes()),
                            "/workbench" => ("text/html", bench.as_bytes()),
                            "/workbench.css" => {
                                ("text/css", include_bytes!("../../web/workbench.css"))
                            }
                            "/workbench.js" => {
                                ("text/javascript", include_bytes!("../../web/workbench.js"))
                            }
                            "/sessions.js" => {
                                ("text/javascript", include_bytes!("../../web/sessions.js"))
                            }
                            "/drafts.js" => {
                                ("text/javascript", include_bytes!("../../web/drafts.js"))
                            }
                            "/styles.js" => {
                                ("text/javascript", include_bytes!("../../web/styles.js"))
                            }
                            "/editor.js" => {
                                ("text/javascript", include_bytes!("../../web/editor.js"))
                            }
                            "/layout.js" => {
                                ("text/javascript", include_bytes!("../../web/layout.js"))
                            }
                            "/handles.js" => {
                                ("text/javascript", include_bytes!("../../web/handles.js"))
                            }
                            "/images.js" => {
                                ("text/javascript", include_bytes!("../../web/images.js"))
                            }
                            "/diagnostics.js" => (
                                "text/javascript",
                                include_bytes!("../../web/diagnostics.js"),
                            ),
                            "/media.js" => {
                                ("text/javascript", include_bytes!("../../web/media.js"))
                            }
                            "/canvas.js" => {
                                ("text/javascript", include_bytes!("../../web/canvas.js"))
                            }
                            "/library.js" => {
                                ("text/javascript", include_bytes!("../../web/library.js"))
                            }
                            "/components.js" => {
                                ("text/javascript", include_bytes!("../../web/components.js"))
                            }
                            "/inspector.js" => {
                                ("text/javascript", include_bytes!("../../web/inspector.js"))
                            }
                            "/ranges.js" => {
                                ("text/javascript", include_bytes!("../../web/ranges.js"))
                            }
                            "/studio.css" => ("text/css", include_bytes!("../../web/studio.css")),
                            "/studio.js" => {
                                ("text/javascript", include_bytes!("../../web/studio.js"))
                            }
                            "/source.js" => {
                                ("text/javascript", include_bytes!("../../web/source.js"))
                            }
                            "/pages.js" => {
                                ("text/javascript", include_bytes!("../../web/pages.js"))
                            }
                            "/batch.js" => {
                                ("text/javascript", include_bytes!("../../web/batch.js"))
                            }
                            "/controls.js" => {
                                ("text/javascript", include_bytes!("../../web/controls.js"))
                            }
                            "/designer.js" => {
                                ("text/javascript", include_bytes!("../../web/designer.js"))
                            }
                            "/dictionaries.js" => (
                                "text/javascript",
                                include_bytes!("../../web/dictionaries.js"),
                            ),
                            "/lookups.js" => (
                                "text/javascript",
                                include_bytes!("../../templates/lookups.js"),
                            ),
                            "/designer.css" => {
                                ("text/css", include_bytes!("../../web/designer.css"))
                            }
                            "/batch.css" => ("text/css", include_bytes!("../../web/batch.css")),
                            "/component-versions.js" => (
                                "text/javascript",
                                include_bytes!("../../web/component-versions.js"),
                            ),
                            "/application.js" => (
                                "text/javascript",
                                include_bytes!("../../web/application.js"),
                            ),
                            "/application-source.js" => (
                                "text/javascript",
                                include_bytes!("../../web/application-source.js"),
                            ),
                            "/line-source.js" => (
                                "text/javascript",
                                include_bytes!("../../web/line-source.js"),
                            ),
                            "/route-plan.js" => {
                                ("text/javascript", include_bytes!("../../web/route-plan.js"))
                            }
                            "/inventory.js" => {
                                ("text/javascript", include_bytes!("../../web/inventory.js"))
                            }
                            "/content.js" => {
                                ("text/javascript", include_bytes!("../../web/content.js"))
                            }
                            "/data.js" => ("text/javascript", include_bytes!("../../web/data.js")),
                            "/modules.js" => {
                                ("text/javascript", include_bytes!("../../web/modules.js"))
                            }
                            "/module-model.js" => (
                                "text/javascript",
                                include_bytes!("../../web/module-model.js"),
                            ),
                            "/module-templates.js" => (
                                "text/javascript",
                                include_bytes!("../../web/module-templates.js"),
                            ),
                            "/transfer.js" => {
                                ("text/javascript", include_bytes!("../../web/transfer.js"))
                            }
                            "/data-ui.js" => {
                                ("text/javascript", include_bytes!("../../web/data-ui.js"))
                            }
                            "/flow.js" => ("text/javascript", include_bytes!("../../web/flow.js")),
                            "/data-code.js" => {
                                ("text/javascript", include_bytes!("../../web/data-code.js"))
                            }
                            "/data-v1.js" => {
                                ("text/javascript", include_bytes!("../../web/data-v1.js"))
                            }
                            "/catalog.js" => {
                                ("text/javascript", include_bytes!("../../web/catalog.js"))
                            }
                            "/data-source.js" => (
                                "text/javascript",
                                include_bytes!("../../web/data-source.js"),
                            ),
                            "/business.js" => (
                                "text/javascript",
                                include_bytes!("../../templates/business.js"),
                            ),
                            "/preview.js" => {
                                ("text/javascript", include_bytes!("../../web/preview.js"))
                            }
                            "/theme.js" => {
                                ("text/javascript", include_bytes!("../../web/theme.js"))
                            }
                            "/contract.js" => {
                                ("text/javascript", include_bytes!("../../web/contract.js"))
                            }
                            "/paging.js" => (
                                "text/javascript",
                                include_bytes!("../../templates/paging.js"),
                            ),
                            "/resource.js" => (
                                "text/javascript",
                                include_bytes!("../../templates/resource.js"),
                            ),
                            "/example.json" => {
                                ("application/json", include_bytes!("../../web/example.json"))
                            }
                            "/publication.js" => (
                                "text/javascript",
                                include_bytes!("../../web/publication.js"),
                            ),
                            "/workspace.js" => {
                                ("text/javascript", include_bytes!("../../web/workspace.js"))
                            }
                            "/asset-cache.js" => (
                                "text/javascript",
                                include_bytes!("../../web/asset-cache.js"),
                            ),
                            "/draft-versions.js" => (
                                "text/javascript",
                                include_bytes!("../../web/draft-versions.js"),
                            ),
                            "/project-browser.js" => (
                                "text/javascript",
                                include_bytes!("../../web/project-browser.js"),
                            ),
                            "/review-diff.js" => (
                                "text/javascript",
                                include_bytes!("../../web/review-diff.js"),
                            ),
                            "/runtime-preview.js" => (
                                "text/javascript",
                                include_bytes!("../../web/runtime-preview.js"),
                            ),
                            "/search.js" => {
                                ("text/javascript", include_bytes!("../../web/search.js"))
                            }
                            "/tabs.js" => ("text/javascript", include_bytes!("../../web/tabs.js")),
                            "/work-diagnostics.js" => (
                                "text/javascript",
                                include_bytes!("../../web/work-diagnostics.js"),
                            ),
                            "/workbench-ui.js" => (
                                "text/javascript",
                                include_bytes!("../../web/workbench-ui.js"),
                            ),
                            "/build.js" => {
                                ("text/javascript", include_bytes!("../../web/build.js"))
                            }
                            "/file-list.js" => {
                                ("text/javascript", include_bytes!("../../web/file-list.js"))
                            }
                            "/save.js" => ("text/javascript", include_bytes!("../../web/save.js")),
                            "/project-operations.js" => (
                                "text/javascript",
                                include_bytes!("../../web/project-operations.js"),
                            ),
                            "/conflicts.js" => {
                                ("text/javascript", include_bytes!("../../web/conflicts.js"))
                            }
                            "/project-review.js" => (
                                "text/javascript",
                                include_bytes!("../../web/project-review.js"),
                            ),
                            "/preview-coordinator.js" => (
                                "text/javascript",
                                include_bytes!("../../web/preview-coordinator.js"),
                            ),
                            "/core.js" => ("text/javascript", include_bytes!("../../web/core.js")),
                            "/extension.js" => {
                                ("text/javascript", include_bytes!("../../web/extension.js"))
                            }
                            "/values.js"
                            | "/query.js"
                            | "/response.js"
                            | "/netbaui.css"
                            | "/netbaui-data.min.js" => {
                                let mime = if path.ends_with(".css") {
                                    "text/css"
                                } else {
                                    "text/javascript"
                                };
                                let dir = match path.as_str() {
                                    "/values.js" | "/query.js" | "/response.js" => ui.join("data"),
                                    _ => ui.clone(),
                                };
                                match fs::read(dir.join(&path[1..])) {
                                    Ok(data) => respond(req, 200, mime, &data),
                                    Err(_) => respond(
                                        req,
                                        404,
                                        "text/plain",
                                        b"Missing NetbaUI distribution",
                                    ),
                                }
                                continue;
                            }
                            _ => ("text/plain", b"Not found"),
                        };
                        respond(
                            req,
                            if mime == "text/plain" { 404 } else { 200 },
                            mime,
                            data,
                        );
                    } else if req.method() != &Method::Post
                        || !matches!(
                            path.as_str(),
                            "/state"
                                | "/work/tree"
                                | "/work/read"
                                | "/work/search"
                                | "/work/css"
                                | "/work/scan"
                                | "/work/fragment"
                                | "/work/build"
                                | "/work/preview"
                                | "/work/drafts"
                                | "/work/impact"
                                | "/work/content"
                                | "/work/history"
                                | "/work/rebase"
                                | "/work/retarget"
                                | "/work/uses"
                                | "/work/media"
                                | "/work/wrappers"
                                | "/work/deliver"
                                | "/work/diagnose"
                                | "/work/plan"
                                | "/source"
                                | "/source/scan"
                                | "/source/plan"
                                | "/plan"
                                | "/apply"
                                | "/document"
                                | "/models"
                                | "/reconcile"
                                | "/batch"
                                | "/batch/source"
                                | "/batch/design"
                                | "/batch/validate"
                                | "/batch/plan"
                        )
                    {
                        respond(req, 405, "text/plain", b"Unsupported request");
                    } else if !matches("Origin", &origin)
                        || !matches("X-Netba-Studio", &csrf)
                        || !(file || matches("Content-Type", "application/json"))
                    {
                        respond(req, 403, "text/plain", b"Forbidden");
                    } else {
                        let mut body = Vec::new();
                        let limit = if file || path.starts_with("/batch/") {
                            document::LIMIT
                        } else if path == "/reconcile"
                            || path.starts_with("/source/")
                            || path.starts_with("/work/")
                        {
                            16 * MAX_BODY
                        } else {
                            MAX_BODY
                        };
                        if req.body_length().is_some_and(|n| n > limit)
                            || req
                                .as_reader()
                                .take(limit as u64 + 1)
                                .read_to_end(&mut body)
                                .is_err()
                            || body.len() > limit
                        {
                            respond(req, 413, "text/plain", b"Request too large");
                            continue;
                        }
                        if path != "/state" {
                            let import = matches!(path.as_str(), "/document" | "/models");
                            let size = if import { 0 } else { body.len() };
                            let job = (req, body, !file);
                            let sent = if import {
                                imports.try_send(job)
                            } else if queued.fetch_add(size, Ordering::Relaxed) + size
                                > 16 * MAX_BODY
                            {
                                Err(mpsc::TrySendError::Full(job))
                            } else {
                                edits.try_send(job)
                            };
                            if sent.is_err() {
                                queued.fetch_sub(size, Ordering::Relaxed);
                            }
                            match sent {
                                Ok(()) => {}
                                Err(mpsc::TrySendError::Full((request, _, _))) => respond(
                                    request,
                                    429,
                                    "application/json",
                                    if import {
                                        r#"{"error":"文档读取中，请稍后重试"}"#
                                    } else {
                                        r#"{"error":"编辑请求繁忙，请稍后重试"}"#
                                    }
                                    .as_bytes(),
                                ),
                                Err(mpsc::TrySendError::Disconnected((request, _, _))) => respond(
                                    request,
                                    503,
                                    "application/json",
                                    r#"{"error":"请重新启动开发服务"}"#.as_bytes(),
                                ),
                            }
                            continue;
                        }
                        respond_result(req, 409, dispatch(&tx, None, false));
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            server,
            options,
            diagnostic: None,
            routes: vec![],
        })
    }

    // Keep only public page metadata from the last successful publication.
    // Reuse the build's page discovery without reading user source or SSR data.
    pub fn published(&mut self, manifest: &Manifest) {
        self.routes = manifest
            .pages
            .iter()
            .map(|page| {
                json!({
                    "entry":page.entry, "html":page.html, "render":page.render,
                    "scriptFree":page.script_free,"dependencies":page.dependencies
                })
            })
            .collect();
        self.diagnostic = None;
    }

    pub fn handle(&mut self, call: Call, project: &mut Project, preview: &Preview) {
        let options = self.options.clone();
        let result = store::Workspace::open(&options).and_then(|workspace| {
            let mut publish = |request| {
                let start = std::time::Instant::now();
                let report = project.build(request).map_err(|e| e.to_string())?;
                preview.published(&project.config(), &report.manifest);
                self.published(&report.manifest);
                super::report(&report);
                Ok(json!({
                    "ok":true, "ms":start.elapsed().as_millis(),
                    "totals":report.manifest.totals, "rebuilt":report.rebuilt,
                    "warnings":report.warnings
                }))
            };
            if call.build {
                return publish(BuildRequest::Full);
            }
            let Some(review) = call.review else {
                let mut state =
                    workspace.describe(self.diagnostic.as_ref().map(|e| e.message.as_str()));
                state["diagnostic"] = json!(self.diagnostic);
                state["routes"] = json!(self.routes);
                state["src"] = json!(workspace.src);
                return Ok(state);
            };
            // Serialize the final digest checks and publication across dev processes.
            let _lock = workspace.lock_writes()?;
            // Another process may have published a new configuration or
            // ownership map while this request was waiting for the lock.
            let workspace = store::Workspace::open(&options)?;
            let _draft_guard = review
                .plan
                .draft_stamp
                .as_deref()
                .map(|stamp| recovery::verify(&workspace, stamp))
                .transpose()?;
            if let Some(batch) = &review.batch {
                batch.check(&workspace.root)?;
                if batch.config_only {
                    review.plan.apply(&workspace, || Ok(()))?;
                    return Ok(json!({"ok":true}));
                }
            }
            let changes = &review.plan.changes;
            // Return the exact committed baselines. Reading the files after
            // publication can fail or observe another process's later edits.
            let written: std::collections::BTreeMap<_, _> = changes
                .iter()
                .filter(|change| change.kind != "remove")
                .map(|change| (change.file.clone(), store::hash(&change.after)))
                .collect();
            let request =
                if review.plan.folders.is_empty() && changes.iter().all(|c| c.kind == "patch") {
                    let paths = changes.iter().map(|c| workspace.root.join(&c.file));
                    BuildRequest::Changed(paths.collect())
                } else {
                    BuildRequest::Full
                };
            let mut result = Value::Null;
            review.plan.apply(&workspace, || {
                result = publish(request)?;
                Ok(())
            })?;
            result["written"] = json!(written);
            Ok(result)
        });
        let _ = call.reply.send(result);
    }
}

impl Drop for Studio {
    fn drop(&mut self) {
        self.server.unblock();
    }
}

pub(crate) fn header_is(request: &Request, name: &'static str, value: &str) -> bool {
    let mut headers = request.headers().iter().filter(|h| h.field.equiv(name));
    headers.next().is_some_and(|h| h.value.as_str() == value) && headers.next().is_none()
}

pub(crate) fn respond(request: Request, status: u16, mime: &str, body: &[u8]) {
    let client = if request.url() == "/workbench" {
        "connect-src 'self' https: http://127.0.0.1:* http://localhost:*; "
    } else {
        ""
    };
    let mut response = Response::from_data(body).with_status_code(status);
    for (key, value) in [
        ("Content-Type", format!("{mime}; charset=utf-8")),
        ("Cache-Control", "no-store".into()),
        ("Referrer-Policy", "no-referrer".into()),
        ("X-Content-Type-Options", "nosniff".into()),
        ("Cross-Origin-Resource-Policy", "same-origin".into()),
        (
            "Content-Security-Policy",
            format!(
                "{client}default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-src 'self' http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'"
            ),
        ),
    ] {
        response.add_header(Header::from_bytes(key, value).unwrap());
    }
    let _ = request.respond(response);
}
