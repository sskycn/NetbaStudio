//! In-process Netba development tools. Disable the default `studio` feature
//! for a headless consumer. Only the launcher owns process output and exit.
mod build;
#[cfg(feature = "studio")]
pub mod core;
mod designer;
#[cfg(feature = "studio")]
mod editor;
mod runtime;
mod tools;
mod workspace;

#[cfg(feature = "studio")]
use netbaui_compiler::init;
pub use netbaui_compiler::{
    ProjectOptions,
    dev_support::{Event, Message},
    diagnostic,
};
pub use tools::{Command, Development, Status, ToolReport, execute};
pub use workspace::store::upgrade::Options as Upgrade;
type StudioResult<T> = Result<T, String>;

pub(crate) fn nonce() -> StudioResult<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
