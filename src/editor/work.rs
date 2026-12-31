//! Source tree and transactions for the workbench. No arbitrary filesystem API.
use crate::build::changes::{self, CONFLICT};
use crate::editor::canvas;
use crate::{
    StudioResult as Result,
    workspace::store::{Plan, Workspace, hash},
    workspace::{
        files::{source, source_file, walk},
        media,
    },
};
use netba_tools::compiler::ProjectOptions;
use netba_tools::compiler::{BuildRequest, Project, dev_support::Preview};
use serde_json::{Value, json};

const LIMIT: usize = 4 * 1024 * 1024;

// Draft parsing does not need to reopen the project or read its metadata.
pub(crate) fn scan(endpoint: &str, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if endpoint == "/work/css" {
        return crate::editor::sheet::inspect(req["text"].as_str().ok_or("缺少样式")?);
    }
    if endpoint == "/work/fragment" {
        return crate::editor::source::fragment(req["text"].as_str().ok_or("缺少片段")?);
    }
    let entry = req["entry"].as_str().ok_or("请选择文件")?;
    let text = req["text"]
        .as_str()
        .filter(|s| s.len() <= LIMIT)
        .ok_or("页面超过 4 MiB")?;
    canvas::scan(text, entry.to_ascii_lowercase().ends_with(".nbhtml"))
}

pub(crate) fn inspect(ws: &Workspace, endpoint: &str, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if endpoint == "/work/search" {
        let needle = req["text"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 4096)
            .ok_or("请输入搜索内容")?;
        let mut matches = vec![];
        let mut budget = 128 * 1024 * 1024usize;
        for (entry, dir) in walk(ws, "", false)? {
            if dir || !source_file(&entry) {
                continue;
            }
            let Some(text) = source(ws, &entry)? else {
                continue;
            };
            budget = budget.checked_sub(text.len()).ok_or("源码超过 128 MiB")?;
            if let Some(i) = text.find(needle) {
                matches.push(json!({
                    "entry": entry, "count": text.matches(needle).count(),
                    "line": 1 + text[..i].matches('\n').count(),
                    "digest":hash(&text), "managed":ws.managed(&entry)
                }));
            }
        }
        return Ok(json!(matches));
    }
    if endpoint == "/work/tree" {
        let mut files = vec![];
        let watch = req["watch"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        if watch.len() > 64 {
            return Err("请先关闭部分标签页".into());
        }
        for (entry, dir) in walk(ws, "", false)? {
            let digest = if !dir && watch.iter().any(|v| v == &entry) {
                source(ws, &entry).ok().flatten().map(|s| hash(&s))
            } else {
                None
            };
            let mime = if dir { None } else { media::mime(&entry) };
            let size = mime
                .and_then(|_| ws.root.join(&ws.src).join(&entry).metadata().ok())
                .map(|m| m.len());
            files.push(json!({
                "entry":entry, "dir":dir, "editable":!dir && source_file(&entry),
                "mime":mime, "size":size, "managed":ws.managed(&entry), "digest":digest
            }));
        }
        return Ok(
            json!({"files":files,"pages":ws.pages,"layouts":ws.layouts,"assets":ws.assets,"revision":ws.revision,"key":hash(&ws.root.to_string_lossy())}),
        );
    }
    let entry = req["entry"].as_str().ok_or("请选择文件")?;
    if let Some(mime) = media::mime(entry) {
        let data = source(ws, entry)?.ok_or("找不到资源")?;
        return Ok(json!({"image":format!("data:{mime};base64,{data}"),"digest":hash(&data)}));
    }
    let text = source(ws, entry)?.ok_or("文件不存在")?;
    Ok(
        json!({"digest":hash(&text),"text":text,"starter":text==crate::init::INDEX,"managed":ws.managed(entry)}),
    )
}

fn request(body: &[u8]) -> Result<changes::Request> {
    serde_json::from_slice(body).map_err(|e| e.to_string())
}

pub(crate) fn review(
    ws: &Workspace,
    options: &ProjectOptions,
    body: &[u8],
    index: &mut crate::workspace::links::Index,
) -> Result<Plan> {
    changes::review(ws, options, request(body)?, index)
}

pub(crate) fn preview(
    ws: &Workspace,
    options: &ProjectOptions,
    body: &[u8],
    slot: &mut Option<(Preview, tempfile::TempDir)>,
) -> Result<Value> {
    let plan = changes::candidate(ws, request(body)?, None)?;
    let (dir, mut options) = ws.staged(&plan, options)?;
    options.overrides.insert("host".into(), json!("127.0.0.1"));
    let mut project = Project::open(options).map_err(|e| e.to_string())?;
    let report = project
        .build(BuildRequest::Full)
        .map_err(|e| e.to_string())?;
    let mut cfg = project.config();
    cfg.port = 0;
    let server = Preview::start(&cfg, false)?;
    server.published(&cfg, &report.manifest);
    let url = format!(
        "http://127.0.0.1:{}{}/",
        server.port(),
        cfg.base.trim_end_matches('/')
    );
    *slot = Some((server, dir));
    Ok(json!({"url":url,"pages":report.manifest.pages,"warnings":report.warnings}))
}

pub(crate) fn gallery(ws: &Workspace, index: &mut crate::workspace::links::Index) -> Result<Value> {
    let uses = index.analyze(ws)?;
    let mut hashes = std::collections::HashMap::new();
    let mut left = 128 * 1024 * 1024usize;
    for (entry, dir) in walk(ws, "", false)? {
        if dir || media::mime(&entry).is_none() {
            continue;
        }
        if let Ok(Some(data)) = source(ws, &entry) {
            let Some(next) = left.checked_sub(data.len()) else {
                break;
            };
            left = next;
            hashes.insert(entry, hash(&data));
        }
    }
    Ok(json!({"uses":uses,"hashes":hashes}))
}

// Both passes operate on the exact same snapshot, including unsaved tabs.
// Nothing here may update the dev graph, served preview or last review.
pub(crate) fn diagnose(ws: &Workspace, options: &ProjectOptions, body: &[u8]) -> Result<Value> {
    let plan = changes::candidate(ws, request(body)?, None)?;
    let (_stage, options) = ws.staged(&plan, options)?;
    let report = match Project::production(options.clone()).and_then(Project::test) {
        Ok(v) => v,
        Err(e) => return Ok(json!({"error":e})),
    };
    match Project::production(options).and_then(Project::build_analyzed) {
        Ok((build, analysis)) => Ok(
            json!({"warnings":report.warnings,"totals":build.manifest.totals,
            "files":build.manifest.files,"pages":build.manifest.pages,"decisions":analysis["decisions"]}),
        ),
        Err(e) => Ok(json!({"error":e,"warnings":report.warnings})),
    }
}

/// Use the publisher's ownership checks and verify against a fresh full build.
/// Never use the live preview's output directory or its temporary base URL.
pub(crate) fn deliver(ws: &Workspace, options: &ProjectOptions, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if req["revision"] != ws.revision {
        return Err(CONFLICT.into());
    }
    let start = std::time::Instant::now();
    crate::designer::site::ensure_current(ws)?;
    let server = req["server"] == true;
    let folder = if server {
        "release-server"
    } else {
        "release-site"
    };
    let preview = Project::open(options.clone()).map_err(|e| e.to_string())?;
    let mut options = options.clone();
    options.output = None;
    let flags = &mut options.overrides;
    flags.remove("base");
    flags.insert("outDir".into(), json!(folder));
    flags.insert("manifest".into(), json!(server));
    flags.insert("maxCompress".into(), json!(req["maximum"] == true));
    let (_, mut settings) = options.read_settings().map_err(|e| e.to_string())?;
    if server
        && settings
            .get("base")
            .and_then(Value::as_str)
            .is_none_or(str::is_empty)
    {
        options.overrides.insert("base".into(), json!("/"));
    }
    let mut extra = settings
        .get("extra")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for (name, enabled) in [
        ("feed.xml", req["feeds"] == true),
        ("sitemap.xml", req["feeds"] == true),
        ("application.routes.json", server && req["routes"] == true),
    ] {
        if enabled && !extra.iter().any(|v| v == name) {
            source(ws, name)?.ok_or_else(|| format!("缺少 {name}"))?;
            extra.push(json!(name));
        }
    }
    options.overrides.insert("extra".into(), json!(extra));
    let run = || Project::production(options.clone());
    let project = run().map_err(|e| e.to_string())?;
    if project.config().out_dir == preview.config().out_dir {
        return Err("导出与预览目录冲突".into());
    }
    let (build, analysis) = project.build_analyzed().map_err(|e| e.to_string())?;
    run().and_then(Project::verify).map_err(|e| e.to_string())?;
    // Preserve the release options separately from the preview project and its listener.
    settings.extend(options.overrides);
    settings.remove("host");
    settings.remove("port");
    Ok(
        json!({"buildConfig":settings,"folder":folder,"ms":start.elapsed().as_millis(),"analysis":analysis,
        "warnings":build.warnings,"totals":build.manifest.totals,"pages":build.manifest.pages,"files":build.manifest.files}),
    )
}
