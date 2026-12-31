//! Exercise component snippets against the public SDK in one process.
use std::io::{self, Read};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    for source in serde_json::from_str::<Vec<String>>(&input)? {
        let page = netba_tools::compiler::compile_html(&source, &Default::default())?;
        assert!(!page.html.is_empty());
    }
    Ok(())
}
