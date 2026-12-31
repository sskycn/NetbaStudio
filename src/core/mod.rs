pub(crate) mod projects;
pub(crate) mod server;
use netbaui_compiler::{
    Project,
    dev_support::{self, Event, Preview},
};
use std::sync::mpsc::{self, Sender};
pub(crate) type Message = dev_support::Message<server::Call>;

pub fn run(
    project: Project,
    serve: bool,
    reload: bool,
    editor: Option<netbaui_compiler::ProjectOptions>,
) -> Result<(), String> {
    let (tx, rx) = mpsc::channel();
    let stop = tx.clone();
    ctrlc::set_handler(move || {
        let _ = stop.send(Message::Stop);
    })
    .map_err(|e| e.to_string())?;
    let config = project.config();
    let preview = serve.then(|| Preview::start(&config, reload)).transpose()?;
    let studio = editor
        .map(|options| server::Studio::start(options, &project, tx.clone(), None))
        .transpose()?;
    worker(project, preview, studio, tx, rx, None)
}

pub(crate) fn worker(
    project: Project,
    preview: Option<Preview>,
    mut studio: Option<server::Studio>,
    tx: Sender<Message>,
    rx: mpsc::Receiver<Message>,
    ready: Option<Sender<Result<String, String>>>,
) -> Result<(), String> {
    dev_support::run(project, preview.as_ref(), tx, rx, |event, project| {
        match event {
            Event::Ready => {
                if let (Some(ready), Some(editor)) = (&ready, &studio) {
                    ready
                        .send(Ok(editor.url()))
                        .map_err(|_| "Project manager closed")?;
                }
            }
            Event::Built(result) => {
                if let Ok(report) = result {
                    crate::report(report);
                }
                if let Some(editor) = &mut studio {
                    match result {
                        Ok(report) => editor.published(&report.manifest),
                        Err(e) => editor.diagnostic = Some(e.clone()),
                    }
                }
            }
            Event::Request(call) => {
                if let (Some(editor), Some(preview)) = (&mut studio, &preview) {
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
