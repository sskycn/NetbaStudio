//! In-process Netba development tools. Disable the default `studio` feature
//! for a headless consumer. Only the launcher owns process output and exit.
mod build;
#[cfg(feature = "studio")]
pub mod core;
mod designer;
#[cfg(feature = "studio")]
mod editor;
mod report;
mod runtime;
mod tools;
mod workspace;

pub use designer::openapi::{Args as OpenApi, Mode as OpenApiMode, failure as openapi_failure};
#[cfg(feature = "studio")]
use netbaui_compiler::init;
pub use netbaui_compiler::{
    Project, ProjectOptions,
    dev_support::{Event, Message, Preview},
    diagnostic,
};
pub use report::{Status, ToolReport};
pub use runtime::check_ui;
pub use tools::{Command, Development, execute};
pub use workspace::store::upgrade::Options as Upgrade;
type StudioResult<T> = Result<T, String>;

pub(crate) fn nonce() -> StudioResult<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
