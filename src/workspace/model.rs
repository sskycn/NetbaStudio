//! Serialized version 1 project data. Keep field names, defaults and ordering stable.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Theme {
    pub(crate) mode: String,
    pub(crate) density: String,
    pub(crate) font: String,
    pub(crate) radius: u8,
    pub(crate) padding: u8,
    pub(crate) sidebar: u16,
    pub(crate) size: u8,
    pub(crate) colors: BTreeMap<String, [String; 2]>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Page {
    pub slug: String,
    #[serde(default)]
    pub(crate) theme: Option<Theme>,
    pub(crate) title: String,
    pub(crate) source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(crate) originals: BTreeMap<String, String>,
    pub digest: String,
    pub(crate) base: String,
    pub(crate) row_key: String,
    pub(crate) rows: String,
    pub(crate) total: String,
    pub(crate) page_key: String,
    pub(crate) size_key: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) paging: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) next_cursor: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) has_more: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) previous_cursor: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) interactions: Option<Interactions>,
    pub(crate) columns: Vec<Field>,
    pub(crate) operations: Vec<Operation>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) dictionaries: Vec<Dictionary>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Field {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) fields: Vec<Field>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) items: Option<Box<Field>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) min_items: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) max_items: Option<u32>,
    pub(crate) name: String,
    pub(crate) label: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) custom_label: bool,
    pub(crate) kind: String,
    pub(crate) place: String,
    pub(crate) required: bool,
    pub(crate) nullable: bool,
    pub(crate) write_only: bool,
    pub(crate) visible: bool,
    pub(crate) options: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) page_sizes: Option<Vec<u64>>,
    pub(crate) min: Option<f64>,
    pub(crate) max: Option<f64>,
    pub(crate) min_length: Option<u32>,
    pub(crate) max_length: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) width: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) align: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) format: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) placeholder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) help: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) dictionary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) depends_on: Option<String>,
}
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Operation {
    pub(crate) id: String,
    pub(crate) kind: String,
    pub(crate) method: String,
    pub(crate) path: String,
    pub(crate) label: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) custom_label: bool,
    pub(crate) confirm: String,
    pub(crate) after: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) success_event: Option<String>,
    pub(crate) result: String,
    pub(crate) fields: Vec<Field>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) variant: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) submit_label: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) hidden: bool,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Interactions {
    pub(crate) sort: String,
    pub(crate) direction: String,
    pub(crate) bulk: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(crate) bulk_path: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(crate) workers: String,
    pub(crate) upload: String,
    pub(crate) field: String,
    pub(crate) name: String,
    pub(crate) result: String,
    pub(crate) detail: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(crate) detail_history: String,
}

// The editor renders and parses only these text blocks. Never take tag names,
// attributes or arbitrary source from the browser.
#[cfg(feature = "studio")]
pub(crate) const PALETTE: &[(&str, &str, &str)] = &[
    ("heading", "h2", "nb-heading"),
    ("text", "p", ""),
    ("card", "article", "nb-card nb-card-body"),
    ("note", "p", "nb-alert nb-alert-info"),
    ("badge", "span", "nb-badge nb-badge-primary"),
    ("subheading", "h3", "nb-heading"),
    ("quote", "blockquote", ""),
    ("code", "code", ""),
];

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Block {
    pub(crate) kind: String,
    pub(crate) text: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    pub slug: String,
    pub(crate) title: String,
    pub(crate) grid: bool,
    pub(crate) blocks: Vec<Block>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Dictionary {
    pub id: String,
    pub(crate) name: String,
    pub(crate) kind: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) items: Vec<Item>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) remote: Option<Remote>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Item {
    pub(crate) value: Value,
    pub(crate) label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) parent: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Remote {
    // Only an explicitly selected list follows a document operation ID.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) operation: Option<String>,
    pub(crate) path: String,
    pub(crate) rows: String,
    pub(crate) value_key: String,
    pub(crate) label_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) parameter: Option<String>,
}
