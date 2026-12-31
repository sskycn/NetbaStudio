//! Interactive Studio host. All project operations use the public Netba SDK.
mod batch;
pub mod core;
mod editor;
mod projects;
mod recovery;
use netba_tools::compiler::init;
use netba_tools::{
    Development, ProjectOptions, StudioResult, build, designer, diagnostic, nonce, runtime, tools,
    workspace,
};
