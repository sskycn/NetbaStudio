//! Netba Studio owns the process and the interactive host.
use netba_tools::{
    Status, ToolReport,
    cli::{self, Action},
    core, execute,
};
use std::{env, io, process::ExitCode};

fn run(args: Vec<String>) -> Result<Status, String> {
    let request = cli::parse(args)?;
    let options = request.options;
    match request.action {
        Action::Help => println!("{}", cli::HELP),
        Action::Version => println!("{}", env!("CARGO_PKG_VERSION")),
        Action::Projects(path) => core::projects(&path, options)?,
        Action::Develop {
            serve,
            reload,
            editor,
        } => core::run(options, serve, reload, editor)?,
        Action::Tool(command) => {
            let report = execute(options, command)?;
            report
                .write_to(request.json, io::stdout().lock(), io::stderr().lock())
                .map_err(|e| e.to_string())?;
            return Ok(report.status);
        }
    }
    Ok(Status::Success)
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    let structured = cli::structured(&args);
    let status = run(args).unwrap_or_else(|message| {
        let error = ToolReport::failure(message);
        if structured {
            println!("{}", error.data);
        }
        for line in error.diagnostics {
            eprintln!("{line}");
        }
        error.status
    });
    ExitCode::from(status.exit_code())
}
