pub(crate) mod projects;
pub(crate) mod server;
use crate::{Development, ProjectOptions};
use netba_tools::compiler::{
    BuildReport,
    dev_support::{self, Event, Preview},
};
use std::sync::mpsc::Sender;
pub(crate) type Message = dev_support::Message<server::Call>;

fn report(result: &BuildReport) {
    let (summary, warnings) = crate::tools::build_lines(result);
    for warning in warnings {
        eprintln!("{warning}");
    }
    println!("{summary}");
}
pub fn projects(root: &std::path::Path, mut options: ProjectOptions) -> Result<(), String> {
    crate::runtime::check_ui(&mut options)?;
    projects::run(root, options.ui_root)
}
pub fn run(
    mut options: ProjectOptions,
    serve: bool,
    reload: bool,
    editor: bool,
) -> Result<(), String> {
    let development = Development::open(&mut options, serve, reload)?;
    let stop = development.sender();
    on_shutdown(move || {
        let _ = stop.send(Message::Stop);
    })?;
    let studio = editor
        .then(|| server::Studio::start(options, &development.project, development.sender(), None))
        .transpose()?;
    worker(development, studio, None)
}
pub(crate) fn worker(
    development: Development<server::Call>,
    mut studio: Option<server::Studio>,
    ready: Option<Sender<Result<String, String>>>,
) -> Result<(), String> {
    development.run(|event, project, preview| {
        match event {
            Event::Preview(url) => println!("{url}"),
            Event::Warning(message) => eprintln!("{message}"),
            Event::Ready => {
                if let (Some(ready), Some(editor)) = (&ready, &studio) {
                    ready
                        .send(Ok(editor.url()))
                        .map_err(|_| "Project manager closed")?;
                }
            }
            Event::Built(result) => {
                match result {
                    Ok(report) => self::report(report),
                    Err(e) => eprintln!("{e}"),
                }
                if let Some(editor) = &mut studio {
                    match result {
                        Ok(report) => editor.published(&report.manifest),
                        Err(e) => editor.diagnostic = Some(e.clone()),
                    }
                }
            }
            Event::Request(call) => {
                if let (Some(editor), Some(preview)) = (&mut studio, preview) {
                    editor.handle(call, project, preview);
                }
            }
        }
        Ok(())
    })
}

pub(crate) fn editor_error(error: String) -> serde_json::Value {
    let diagnostic = crate::diagnostic::Issue::new(error, "error", "NB8001");
    serde_json::json!({"error":diagnostic.message,"diagnostic":diagnostic})
}

fn on_shutdown(stop: impl Fn() + Send + Sync + 'static) -> Result<(), String> {
    let stop = std::sync::Arc::new(stop);
    #[cfg(windows)]
    if std::env::var_os("NETBA_STUDIO_PARENT_PIPE").is_some() {
        let stop = stop.clone();
        std::thread::spawn(move || {
            let _ = std::io::copy(&mut std::io::stdin().lock(), &mut std::io::sink());
            stop();
        });
    }
    ctrlc::set_handler(move || stop()).map_err(|e| e.to_string())
}
