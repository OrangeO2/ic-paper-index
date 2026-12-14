use ic_search_core::{IndexFile, QueryOptions, SearchEngine};
use serde::Serialize;
use serde::de::DeserializeOwned;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct WasmSearchEngine {
    engine: Option<SearchEngine>,
}

#[wasm_bindgen]
impl WasmSearchEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self { engine: None }
    }

    pub fn init(&mut self, index_bytes: Vec<u8>) -> Result<(), JsValue> {
        let index = IndexFile::decode_owned(index_bytes).map_err(js_error)?;
        self.engine = Some(SearchEngine::new(index));
        Ok(())
    }

    #[wasm_bindgen(js_name = addShard)]
    pub fn add_shard(&mut self, index_bytes: Vec<u8>) -> Result<(), JsValue> {
        let addition = IndexFile::decode_owned(index_bytes).map_err(js_error)?;
        let engine = self
            .engine
            .as_mut()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?;
        for pack in addition.packs {
            engine.add_shard(pack);
        }
        Ok(())
    }

    pub fn query(&self, options_json: &str) -> Result<String, JsValue> {
        let options: QueryOptions = parse(options_json)?;
        let result = self
            .engine
            .as_ref()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?
            .query(&options);
        stringify(&result)
    }

    #[wasm_bindgen(js_name = getRows)]
    pub fn get_rows(&self, ids_json: &str) -> Result<String, JsValue> {
        let ids: Vec<u32> = parse(ids_json)?;
        let rows = self
            .engine
            .as_ref()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?
            .get_rows(&ids);
        stringify(&rows)
    }

    #[wasm_bindgen(js_name = allIds)]
    pub fn all_ids(&self, packs_json: &str) -> Result<String, JsValue> {
        let packs: Vec<String> = parse(packs_json)?;
        let engine = self
            .engine
            .as_ref()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?;
        stringify(&engine.all_ids(&packs))
    }

    #[wasm_bindgen(js_name = getPaper)]
    pub fn get_paper(&self, key: &str) -> Result<String, JsValue> {
        let paper = self
            .engine
            .as_ref()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?
            .get_paper(key);
        stringify(&paper)
    }

    pub fn related(
        &self,
        key: &str,
        limit: usize,
        packs_json: Option<String>,
    ) -> Result<String, JsValue> {
        let packs: Option<Vec<String>> = packs_json.as_deref().map(parse).transpose()?;
        let rows = self
            .engine
            .as_ref()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?
            .related(key, limit, packs.as_deref());
        stringify(&rows)
    }

    pub fn stats(&self) -> Result<String, JsValue> {
        let engine = self
            .engine
            .as_ref()
            .ok_or_else(|| JsValue::from_str("engine is not initialized"))?;
        stringify(
            &serde_json::json!({ "rows": engine.loaded_rows(), "tokens": engine.postings_tokens() }),
        )
    }
}

fn parse<T: DeserializeOwned>(value: &str) -> Result<T, JsValue> {
    serde_json::from_str(value).map_err(js_error)
}
fn stringify<T: Serialize>(value: &T) -> Result<String, JsValue> {
    serde_json::to_string(value).map_err(js_error)
}
fn js_error(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}
