//! Discover projects without following links outside the workspace.
use std::path::Path;
pub(crate) const CONFIG: &str = "netbaui.config.json";

pub(crate) fn valid(name: &str) -> bool {
    name.len() <= 128
        && name.starts_with(char::is_alphanumeric)
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
}

pub(crate) fn project_dir(dir: &Path) -> bool {
    dir.symlink_metadata().is_ok_and(|m| m.is_dir())
        && dir
            .join(CONFIG)
            .symlink_metadata()
            .is_ok_and(|m| m.is_file())
}
