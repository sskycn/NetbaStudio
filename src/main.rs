//! Netba Studio native launcher.
mod build;
mod core;
mod designer;
mod editor;
mod runtime;
mod workspace;

type StudioResult<T> = Result<T, String>;

pub(crate) fn nonce() -> StudioResult<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

use crate::{build::publish, core::projects, designer::openapi, workspace::store};
use netbaui_compiler::{
    BuildReport, BuildRequest, Project, ProjectOptions, dev_support::Preview, diagnostic, init,
};
use serde_json::Value;
use std::{collections::HashSet, env, path::Path, process::ExitCode};

const HELP: &str = "Netba Studio · local development environment
  netbastudio dev [--config FILE] [--reload] [--no-studio] [--host HOST] [--port NUMBER] [--base /path/]
  netbastudio watch [--config FILE]
  netbastudio projects DIRECTORY
  netbastudio init [directory] [--template minimal|shell|admin|workshop]
  netbastudio build | check [--deep] | test [--json]
  netbastudio openapi --help
  netbastudio upgrade [--rollback ID] [--check | --write --expect HASH] [--json]
  netbastudio content [--write] [--json]
  netbastudio publish [--json]
  --ui-root DIR   Select matching NetbaUI runtime assets
  --help  --version";

fn report(result: &BuildReport) {
    for warning in &result.warnings {
        eprintln!("{warning}");
    }
    println!(
        "Verified {} pages, compiled {}",
        result.manifest.pages.len(),
        result.rebuilt.len()
    );
}

fn run() -> Result<ExitCode, String> {
    let mut args = env::args().skip(1).peekable();
    let mut options = ProjectOptions::default();
    let mut positional = vec![];
    let mut template = None;
    let mut no_studio = false;
    let mut reload = false;
    let mut check = false;
    let mut deep = false;
    let mut upgrade = store::upgrade::Options::default();
    let mut json = false;
    let mut seen = HashSet::new();
    let mut duplicate = None;
    let mut insert = |name: &str, value: Value| {
        options.overrides.insert(name.into(), value);
    };
    while let Some(arg) = args.next() {
        if arg == "--" {
            positional.extend(args);
            break;
        }
        if arg == "openapi" && positional.is_empty() {
            if json || reload || no_studio || template.is_some() || check {
                return Err("NB5002 Invalid openapi options".into());
            }
            return Ok(openapi::run(args.collect(), options));
        }
        if !arg.starts_with('-') {
            positional.push(arg);
            continue;
        }
        let (key, inline) = arg
            .split_once('=')
            .map_or((arg.as_str(), None), |(key, v)| (key, Some(v.to_string())));
        if !seen.insert(key.to_owned()) {
            duplicate = Some(key.to_owned());
        }
        let mut value = || {
            inline
                .clone()
                .or_else(|| args.next_if(|v| !v.starts_with('-')))
                .ok_or_else(|| format!("NB5002 Missing value for {key}"))
        };
        match key {
            "-h" | "--help" => {
                println!("{HELP}");
                return Ok(ExitCode::SUCCESS);
            }
            "-v" | "--version" => {
                println!("{}", env!("CARGO_PKG_VERSION"));
                return Ok(ExitCode::SUCCESS);
            }
            "--reload" if inline.is_none() && !reload => reload = true,
            "--no-studio" if inline.is_none() && !no_studio => no_studio = true,
            "--json" if inline.is_none() && !json => json = true,
            "--write"
                if inline.is_none()
                    && positional
                        .first()
                        .is_some_and(|v| v == "upgrade" || v == "content") =>
            {
                upgrade.write = true
            }
            "--expect" if positional.first().is_some_and(|v| v == "upgrade") => {
                upgrade.expect = Some(value()?)
            }
            "--rollback" if positional.first().is_some_and(|v| v == "upgrade") => {
                upgrade.rollback = Some(value()?)
            }
            "--deep"
                if inline.is_none()
                    && !deep
                    && positional.first().is_some_and(|v| v == "check") =>
            {
                deep = true
            }
            "--check" if inline.is_none() => check = true,
            "--template" => {
                if template.is_some() {
                    return Err("NB5002 Duplicate --template".into());
                }
                template = Some(value()?);
            }
            "--config" => options.config = Some(value()?.into()),
            "--ui-root" => options.ui_root = Some(value()?.into()),
            "-o" | "--output" => options.output = Some(value()?.into()),
            "--src" | "--pages" | "--base" | "--host" => insert(&key[2..], value()?.into()),
            "--port" => insert(
                "port",
                value()?
                    .parse::<u16>()
                    .map_err(|_| "NB5002 Invalid port")?
                    .into(),
            ),
            "--out-dir" => insert("outDir", value()?.into()),
            "--asset-mode" => insert("assetMode", value()?.into()),
            "--html-mode" => insert("htmlMode", value()?.into()),
            "--css-mode" => insert("cssMode", value()?.into()),
            "--js-mode" => insert("jsMode", value()?.into()),
            _ => {
                let flag = key.strip_prefix("--").unwrap_or("");
                let name = flag.strip_prefix("no-").unwrap_or(flag);
                if inline.is_some()
                    || !matches!(
                        name,
                        "manifest"
                            | "manual"
                            | "strict"
                            | "minify"
                            | "optimize"
                            | "max-compress"
                            | "precompress"
                    )
                {
                    return Err(format!("NB5002 Unknown option {arg}\n{HELP}"));
                }
                let enabled = name == flag;
                insert(
                    if name == "max-compress" {
                        "maxCompress"
                    } else {
                        name
                    },
                    Value::Bool(enabled),
                );
            }
        }
    }
    if no_studio && positional.first().map(String::as_str) != Some("dev") {
        return Err("NB5002 --no-studio is only valid with dev".into());
    }
    let mode = positional.first().map(String::as_str);
    if reload && mode != Some("dev") {
        return Err("NB5002 --reload is only valid with dev".into());
    }
    if mode.is_some() {
        runtime::check_ui(&mut options)?;
    }
    if matches!(mode, Some("content" | "publish")) {
        if duplicate.is_some()
            || positional.len() != 1
            || template.is_some()
            || check
            || deep
            || options.output.is_some()
            || !options.overrides.is_empty()
        {
            return Err("NB5002 Invalid content options".into());
        }
        return publish::run(options, upgrade.write, json, mode == Some("publish"));
    }
    if mode == Some("upgrade") {
        if duplicate.is_some()
            || positional.len() != 1
            || template.is_some()
            || options.output.is_some()
            || !options.overrides.is_empty()
        {
            return Err("NB5002 Invalid upgrade options".into());
        }
        return store::upgrade::run(options, upgrade, check, json, designer::review::migrate);
    }
    if check {
        return Err("NB5002 --check requires upgrade or openapi".into());
    }
    if template.is_some() && positional.first().map(String::as_str) != Some("init") {
        return Err("NB5002 --template is only valid with init".into());
    }
    let Some(command) = positional.first().map(String::as_str) else {
        println!("{HELP}");
        return Ok(ExitCode::SUCCESS);
    };
    if json && !matches!(command, "build" | "check" | "test") {
        return Err("NB5002 Invalid --json command".into());
    }
    let request = match command {
        "init"
            if positional.len() <= 2
                && options.output.is_none()
                && options.config.is_none()
                && options.overrides.is_empty() =>
        {
            let dir = positional.get(1).map(String::as_str).unwrap_or(".");
            return init::run(Path::new(dir), template.as_deref().unwrap_or("minimal"))
                .map(|()| ExitCode::SUCCESS);
        }
        "projects" | "studio"
            if positional.len() == 2
                && options.output.is_none()
                && options.config.is_none()
                && options.overrides.is_empty() =>
        {
            return projects::run(Path::new(&positional[1]), options.ui_root)
                .map(|()| ExitCode::SUCCESS);
        }
        "watch" | "dev" if positional.len() == 1 && options.output.is_none() => {
            let project = Project::open(options.clone()).map_err(|e| e.to_string())?;
            return core::run(
                project,
                command == "dev",
                reload,
                (!no_studio && command == "dev").then_some(options),
            )
            .map(|()| ExitCode::SUCCESS);
        }
        "build" if positional.len() == 1 => BuildRequest::Full,
        "check" | "test" if positional.len() == 1 => BuildRequest::Check,
        _ => return Err(format!("NB5002 Unsupported command or arguments\n{HELP}")),
    };
    let result = Project::production(options).and_then(|project| {
        if deep {
            project.verify()
        } else if command == "test" {
            project.test()
        } else {
            project.build_once(request)
        }
    });
    let status = if command == "test"
        && result
            .as_ref()
            .is_ok_and(|report| report.warnings.iter().any(|w| w.code.starts_with("NB7")))
    {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    };
    if json {
        match result {
            Ok(report) => println!(
                "{}",
                serde_json::to_string(&report).map_err(|e| e.to_string())?
            ),
            Err(e) => {
                println!("{}", serde_json::json!({"error":e}));
                return Ok(ExitCode::FAILURE);
            }
        }
    } else {
        report(&result.map_err(|e| e.to_string())?);
    }
    Ok(status)
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => code,
        Err(error) => {
            let flags = || env::args().skip(1).take_while(|s| s != "--");
            if flags().any(|s| s == "--json") {
                let issue = diagnostic::Issue::new(error.clone(), "error", "NB5002");
                println!("{}", serde_json::json!({"error":issue}));
            }
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
