//! Process boundary for editor sessions. No frontend command grammar lives here.
use netba_tools::EditorSession;
use std::{env, process::ExitCode};

fn run() -> Result<(), String> {
    let mut args = env::args().skip(1);
    if args.next().as_deref() != Some("--netba-session-v1") || args.len() != 1 {
        return Err(
            "Start the editor with netba studio dev or netba studio projects DIRECTORY".into(),
        );
    }
    let request: EditorSession =
        serde_json::from_str(&args.next().unwrap()).map_err(|e| e.to_string())?;
    match request.projects {
        Some(root) => netbastudio::core::projects(&root, request.options),
        None => netbastudio::core::run(request.options, true, request.reload, true),
    }
}
fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
