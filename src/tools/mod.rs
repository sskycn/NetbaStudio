//! Shared operations do not parse process arguments or start an editor.
use crate::{
    ProjectOptions, Upgrade,
    build::publish,
    designer::{openapi, review},
    runtime,
    workspace::store::upgrade,
};
use netbaui_compiler::{BuildReport, BuildRequest, Project, init};
use serde_json::{Value, json};
use std::path::PathBuf;

mod development;
pub use development::Development;

pub enum Command {
    Init {
        directory: PathBuf,
        template: String,
    },
    Build,
    Check {
        deep: bool,
    },
    Test,
    OpenApi(Vec<String>),
    Upgrade {
        options: Upgrade,
        check: bool,
    },
    Content {
        write: bool,
    },
    Publish,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u8)]
pub enum Status {
    #[default]
    Success = 0,
    Failure = 1,
    Pending = 2,
}

/// The host chooses either the original JSON payload or the human messages.
/// Separate channels keep diagnostics out of structured stdout.
#[derive(Default)]
pub struct ToolReport {
    pub data: Value,
    pub output: Vec<String>,
    pub diagnostics: Vec<String>,
    pub status: Status,
}

pub(crate) fn build_lines(report: &BuildReport) -> (String, Vec<String>) {
    (
        format!(
            "Verified {} pages, compiled {}",
            report.manifest.pages.len(),
            report.rebuilt.len()
        ),
        report.warnings.iter().map(ToString::to_string).collect(),
    )
}

/// Run one operation against SDK project options. Construction and validation
/// failures are returned to the host. A completed check can report pending
/// changes or diagnostics even when no files were written.
pub fn execute(mut options: ProjectOptions, command: Command) -> Result<ToolReport, String> {
    if let Command::OpenApi(args) = command {
        // Discovery and help do not require an installed runtime.
        return openapi::run(args, options);
    }
    runtime::check_ui(&mut options)?;
    let result = match command {
        Command::Init {
            directory,
            template,
        } => {
            init::run(&options.cwd.join(directory), &template)?;
            return Ok(ToolReport::default());
        }
        Command::Content { write } => return publish::run(options, write, false),
        Command::Publish => return publish::run(options, true, true),
        Command::Upgrade {
            options: args,
            check,
        } => return upgrade::run(options, args, check, review::migrate),
        Command::OpenApi(_) => unreachable!(),
        Command::Build | Command::Check { .. } | Command::Test => Project::production(options)
            .and_then(|project| match command {
                Command::Test => project.test(),
                Command::Check { deep: true } => project.verify(),
                Command::Check { deep: false } => project.build_once(BuildRequest::Check),
                _ => project.build_once(BuildRequest::Full),
            }),
    };
    match result {
        Ok(report) => {
            let status = if matches!(command, Command::Test)
                && report.warnings.iter().any(|w| w.code.starts_with("NB7"))
            {
                Status::Failure
            } else {
                Status::Success
            };
            let (line, diagnostics) = build_lines(&report);
            Ok(ToolReport {
                data: serde_json::to_value(report).map_err(|e| e.to_string())?,
                output: vec![line],
                diagnostics,
                status,
            })
        }
        Err(error) => Ok(ToolReport {
            data: json!({"error":error}),
            diagnostics: vec![error.to_string()],
            status: Status::Failure,
            ..Default::default()
        }),
    }
}
