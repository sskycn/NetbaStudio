//! Exercise the same host API with and without Studio linked.
use netba_tools::{Command, Development, Event, Message, ProjectOptions, Status, Upgrade, execute};
use std::fs;

fn fixture() -> (tempfile::TempDir, ProjectOptions) {
    let dir = tempfile::tempdir().unwrap();
    let ui = dir.path().join("ui");
    for (file, data) in netbaui_compiler::runtime_assets().unwrap() {
        let path = ui.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, data).unwrap();
    }
    let mut options = ProjectOptions {
        cwd: dir.path().to_owned(),
        ui_root: Some(ui),
        ..Default::default()
    };
    let created = execute(
        options.clone(),
        Command::Init {
            directory: "project".into(),
            template: "minimal".into(),
        },
    )
    .unwrap();
    assert_eq!(created.status, Status::Success);
    options.cwd.push("project");
    (dir, options)
}

#[test]
fn commands_share_configuration_but_do_not_change_process_state() {
    let cwd = std::env::current_dir().unwrap();
    let (_fixture, options) = fixture();
    let old = fs::read(options.cwd.join("src/pages/index.html")).unwrap();
    for command in [Command::Build, Command::Check { deep: true }, Command::Test] {
        let report = execute(options.clone(), command).unwrap();
        assert_eq!(report.status, Status::Success, "{:?}", report.diagnostics);
        assert_eq!(
            report.data["manifest"]["pages"].as_array().unwrap().len(),
            1
        );
        assert!(report.output[0].starts_with("Verified 1 pages"));
    }
    let report = execute(
        options.clone(),
        Command::Upgrade {
            options: Upgrade::default(),
            check: true,
        },
    )
    .unwrap();
    assert_eq!(report.data["status"], "clean");
    assert_eq!(
        fs::read(options.cwd.join("src/pages/index.html")).unwrap(),
        old
    );
    assert_eq!(std::env::current_dir().unwrap(), cwd);
}

#[test]
fn headless_watch_stops_on_the_host_channel() {
    let (_fixture, mut options) = fixture();
    let worker = Development::<()>::open(&mut options, false, false).unwrap();
    let tx = worker.sender();
    let mut ready = false;
    worker
        .run(|event, _, preview| {
            assert!(preview.is_none());
            if matches!(event, Event::Ready) {
                ready = true;
                tx.send(Message::Stop).unwrap();
            }
            Ok(())
        })
        .unwrap();
    assert!(ready);
}

#[test]
fn compiler_failures_and_openapi_diagnostics_keep_their_public_shapes() {
    let (_fixture, mut options) = fixture();
    let blocked = execute(options.clone(), Command::OpenApi(vec!["--invalid".into()])).unwrap();
    assert_eq!(blocked.status, Status::Failure);
    assert_eq!(blocked.data["status"], "blocked");
    assert!(
        blocked.data["diagnostics"][0]["code"]
            .as_str()
            .unwrap()
            .starts_with("NB")
    );
    options.config = Some("missing.json".into());
    let failure = execute(options, Command::Build).unwrap();
    assert_eq!(failure.status, Status::Failure);
    assert!(
        failure.data["error"]["code"]
            .as_str()
            .unwrap()
            .starts_with("NB")
    );
}
