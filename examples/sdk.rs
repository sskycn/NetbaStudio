//! Build-time only. Export the SDK runtime into a fresh staging directory.
use std::{env, fs, path::PathBuf};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = PathBuf::from(env::args_os().nth(1).ok_or("Expected a new directory")?);
    std::fs::write(
        dir.with_file_name("business.js"),
        netba_tools::designer::generate::BUSINESS_JS,
    )?;
    let files = netba_tools::compiler::runtime_assets()?;
    fs::create_dir(&dir)?;
    for (name, data) in files {
        let path = dir.join(name);
        fs::create_dir_all(path.parent().unwrap())?;
        fs::write(path, data)?;
    }
    let mut options = netba_tools::ProjectOptions {
        ui_root: Some(dir),
        ..Default::default()
    };
    netba_tools::check_ui(&mut options)?;
    Ok(())
}
