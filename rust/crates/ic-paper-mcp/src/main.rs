mod export;

use ic_idx_builder::{build_from_repo, manifest_cache_key, write_indexes};
use ic_search_core::{AnalyticsOptions, IndexFile, Paper, QueryOptions, SearchEngine};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, BufRead, Read, Write};
use std::path::{Path, PathBuf};

fn main() {
    if let Err(error) = serve() {
        eprintln!("ic-paper-mcp: {error}");
        std::process::exit(1);
    }
}

fn serve() -> Result<(), Box<dyn std::error::Error>> {
    let root = index_root()?;
    let rules = root.join("src_app/src/lib/searchRules.json");
    let cache = cache_dir();
    check_cache_location(&cache, &root)?;
    fs::create_dir_all(&cache)?;
    let index = load_or_build(&root, &rules, &cache)?;
    let engine = SearchEngine::new(index);
    let tools = tool_definitions(&engine.index);
    let stdin = io::stdin();
    let mut stdout = io::BufWriter::new(io::stdout().lock());
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(error) => {
                eprintln!("invalid JSON-RPC request: {error}");
                continue;
            }
        };
        if request
            .get("method")
            .and_then(Value::as_str)
            .is_some_and(|method| method.starts_with("notifications/"))
        {
            continue;
        }
        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let method = request.get("method").and_then(Value::as_str).unwrap_or("");
        let params = request.get("params").cloned().unwrap_or(Value::Null);
        let result = match method {
            "initialize" => {
                json!({"protocolVersion":"2025-03-26","capabilities":{"tools":{}},"serverInfo":{"name":"ic-paper-index","version":"1.0.0"}})
            }
            "ping" => json!({}),
            "tools/list" => json!({"tools": tools}),
            "tools/call" => call_tool(&engine, &cache, &params, &tools),
            _ => {
                let response = json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":format!("Method not found: {method}")}});
                serde_json::to_writer(&mut stdout, &response)?;
                stdout.write_all(b"\n")?;
                stdout.flush()?;
                continue;
            }
        };
        let response = json!({"jsonrpc":"2.0","id":id,"result":result});
        serde_json::to_writer(&mut stdout, &response)?;
        stdout.write_all(b"\n")?;
        stdout.flush()?;
    }
    Ok(())
}

fn index_root() -> io::Result<PathBuf> {
    if let Some(path) = std::env::var_os("IC_PAPER_INDEX_ROOT") {
        return Ok(PathBuf::from(path));
    }
    let exe = std::env::current_exe()?;
    for path in exe
        .ancestors()
        .chain(Path::new(env!("CARGO_MANIFEST_DIR")).ancestors())
    {
        if path.join("data/manifest.js").is_file() {
            return Ok(path.to_path_buf());
        }
    }
    Err(io::Error::new(
        io::ErrorKind::NotFound,
        "set IC_PAPER_INDEX_ROOT to the directory containing data/manifest.js",
    ))
}

fn cache_dir() -> PathBuf {
    if let Some(path) = std::env::var_os("IC_PAPER_INDEX_CACHE_DIR") {
        return PathBuf::from(path);
    }
    if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("ic-paper-index-mcp")
    } else {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join(".cache/ic-paper-index-mcp")
    }
}

fn load_or_build(
    root: &Path,
    rules: &Path,
    cache: &Path,
) -> Result<IndexFile, Box<dyn std::error::Error>> {
    let (hash, counts) = manifest_cache_key(root)?;
    let rule_values: Value = serde_json::from_slice(&fs::read(rules)?)?;
    if let Some(index) = read_cache(cache, &hash, &counts, &rule_values)? {
        return Ok(index);
    }
    let index = build_from_repo(root, rules)?;
    for (name, _, _) in write_indexes(&index, cache)? {
        eprintln!("cached index {name}");
    }
    read_cache(cache, &hash, &counts, &rule_values)?
        .ok_or_else(|| "could not load the compiled index".into())
}

fn check_cache_location(cache: &Path, root: &Path) -> io::Result<()> {
    let absolute = std::env::current_dir()?.join(cache);
    let root = root.canonicalize()?;
    let existing = absolute
        .ancestors()
        .find(|ancestor| ancestor.exists())
        .unwrap_or(&absolute);
    if existing.canonicalize()?.starts_with(root) {
        return Err(io::Error::other(
            "IC_PAPER_INDEX_CACHE_DIR must be outside the repository",
        ));
    }
    Ok(())
}

fn read_cache(
    cache: &Path,
    hash: &str,
    counts: &BTreeMap<String, u32>,
    rules: &Value,
) -> Result<Option<IndexFile>, io::Error> {
    let mut combined: Option<IndexFile> = None;
    let mut loaded = BTreeMap::new();
    for entry in fs::read_dir(cache)? {
        let path = entry?.path();
        if path.extension().and_then(|s| s.to_str()) != Some("icidx") {
            continue;
        }
        let file = fs::File::open(&path)?;
        // The builder publishes immutable content-addressed files. A mapping
        // keeps the cache out of the Rust heap and pages in columns as needed.
        let Ok(bytes) = (unsafe { memmap2::Mmap::map(&file) }) else {
            continue;
        };
        if let Ok(index) = IndexFile::decode_owned(bytes) {
            if index.manifest_hash == hash && &index.rules == rules && index.packs.len() == 1 {
                let pack = &index.packs[0];
                if counts.get(&pack.id) != Some(&pack.count) || loaded.contains_key(&pack.id) {
                    continue;
                }
                loaded.insert(pack.id.clone(), pack.count);
                if let Some(current) = &mut combined {
                    current.packs.extend(index.packs);
                } else {
                    combined = Some(index);
                }
            }
        }
        if loaded == *counts {
            return Ok(combined);
        }
    }
    Ok(None)
}

fn call_tool(engine: &SearchEngine, cache: &Path, params: &Value, tools: &Value) -> Value {
    let name = params.get("name").and_then(Value::as_str).unwrap_or("");
    let args = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let schema = tools
        .as_array()
        .unwrap()
        .iter()
        .find(|tool| tool["name"] == name)
        .map(|tool| &tool["inputSchema"]);
    let result = schema
        .ok_or_else(|| format!("Unknown tool {name}"))
        .and_then(|schema| validate(&args, schema))
        .and_then(|()| match name {
            "search_papers" => search(engine, &args),
            "get_paper" => get_paper(engine, &args),
            "related_papers" => related(engine, &args),
            "analyze_trends" => trends(engine, &args),
            "enrich_openalex" => enrich(cache, &args),
            "export_reading_list" => export(engine, &args),
            _ => unreachable!(),
        });
    match result {
        Ok(data) => {
            json!({"content":[{"type":"text","text":data.to_string()}],"structuredContent":data})
        }
        Err(message) => json!({"isError":true,"content":[{"type":"text","text":message}]}),
    }
}

fn validate(value: &Value, schema: &Value) -> Result<(), String> {
    let invalid = || "Invalid tool arguments".to_owned();
    if let Some(choices) = schema["enum"].as_array() {
        return if choices.contains(value) {
            Ok(())
        } else {
            Err(invalid())
        };
    }
    if let Some(choices) = schema["anyOf"].as_array() {
        return if choices.iter().any(|choice| validate(value, choice).is_ok()) {
            Ok(())
        } else {
            Err(invalid())
        };
    }
    let valid = match schema["type"].as_str() {
        Some("object") => {
            let fields = value.as_object().ok_or_else(invalid)?;
            for (key, value) in fields {
                let schema = schema["properties"].get(key).ok_or_else(invalid)?;
                validate(value, schema)?;
            }
            schema["required"]
                .as_array()
                .into_iter()
                .flatten()
                .all(|key| fields.contains_key(key.as_str().unwrap()))
        }
        Some("array") => {
            let items = value.as_array().ok_or_else(invalid)?;
            for item in items {
                validate(item, &schema["items"])?;
            }
            schema["minItems"]
                .as_u64()
                .is_none_or(|min| items.len() as u64 >= min)
                && schema["maxItems"]
                    .as_u64()
                    .is_none_or(|max| items.len() as u64 <= max)
        }
        Some("integer") => value.as_i64().is_some_and(|number| {
            schema["minimum"].as_i64().is_none_or(|min| number >= min)
                && schema["maximum"].as_i64().is_none_or(|max| number <= max)
        }),
        Some("boolean") => value.is_boolean(),
        Some("string") => value.as_str().is_some_and(|text| {
            schema["minLength"]
                .as_u64()
                .is_none_or(|min| text.trim().chars().count() as u64 >= min)
        }),
        _ => false,
    };
    if valid { Ok(()) } else { Err(invalid()) }
}

fn query_options(args: &Value, default_limit: Option<usize>) -> QueryOptions {
    let query = string_arg(args, "query");
    let sort_by = args
        .get("sort_by")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or_else(|| {
            if query.trim().is_empty() || args.get("sort_dir").is_some() {
                "year".into()
            } else {
                "relevance".into()
            }
        });
    QueryOptions {
        query,
        regex: false,
        scope: "all".into(),
        sort_by: sort_by.clone(),
        sort_dir: args["sort_dir"]
            .as_str()
            .unwrap_or(match sort_by.as_str() {
                "year" | "pages" | "relevance" => "desc",
                _ => "asc",
            })
            .to_owned(),
        packs: args
            .get("packs")
            .and_then(Value::as_array)
            .map(|_| list_arg(args, "packs")),
        venues: list_arg(args, "venues"),
        year_min: args
            .get("year_min")
            .and_then(Value::as_u64)
            .map(|y| y as u16),
        year_max: args
            .get("year_max")
            .and_then(Value::as_u64)
            .map(|y| y as u16),
        topics: list_arg(args, "topics"),
        subtags: list_arg(args, "subtags"),
        processes: list_arg(args, "procs"),
        doc_types: list_arg(args, "doc_types"),
        vol_types: list_arg(args, "vol_types"),
        norm_affs: list_arg(args, "norm_affs"),
        papers: Vec::new(),
        author: None,
        record_scope: args
            .get("record_scope")
            .and_then(Value::as_str)
            .unwrap_or("all")
            .to_owned(),
        tutorial_only: args
            .get("tutorial_only")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        ea_only: args
            .get("ea_only")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        subtag_and: args.get("subtag_mode").and_then(Value::as_str) == Some("and"),
        proc_and: args.get("proc_mode").and_then(Value::as_str) == Some("and"),
        include_non_technical: args
            .get("include_non_tech")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        limit: args
            .get("limit")
            .and_then(Value::as_u64)
            .map(|n| n as usize)
            .or(default_limit),
        offset: args.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize,
        ..QueryOptions::default()
    }
}

fn search(engine: &SearchEngine, args: &Value) -> Result<Value, String> {
    let options = query_options(args, Some(20));
    if options
        .year_min
        .zip(options.year_max)
        .is_some_and(|(lo, hi)| lo > hi)
    {
        return Err("year_min 不能大于 year_max".into());
    }
    if options.limit.is_some_and(|n| n == 0 || n > 100) {
        return Err("limit must be between 1 and 100".into());
    }
    if options.sort_by == "relevance" && options.sort_dir == "asc" {
        return Err("相关度只支持降序".into());
    }
    if options
        .year_min
        .is_some_and(|year| !(2000..=2026).contains(&year))
        || options
            .year_max
            .is_some_and(|year| !(2000..=2026).contains(&year))
    {
        return Err("year must be between 2000 and 2026".into());
    }
    let result = engine.query(&options);
    let papers = result
        .dois
        .iter()
        .filter_map(|doi| engine.get_paper(doi))
        .map(summary)
        .collect::<Vec<_>>();
    Ok(
        json!({"total":result.total,"limit":options.limit.unwrap_or(20),"offset":options.offset,"papers":papers}),
    )
}

fn summary(paper: Paper) -> Value {
    json!({"recordId":paper.doi,"doi":if paper.doi.starts_with("10."){Some(paper.doi.clone())}else{None},
        "arnumber":paper.arnumber,"title":paper.title,"year":paper.year,"venue":paper.venue,"authors":paper.authors,
        "affiliation":paper.norm_affiliation,"doc_type":paper.doc_type,"section":paper.section,"topic":paper.topic,
        "subtags":paper.subtags,"process":paper.processes,
        "publicLink":format!("https://orangeo2.github.io/ic-paper-index/#paper={}",url_encode(&paper.doi))})
}

fn get_paper(engine: &SearchEngine, args: &Value) -> Result<Value, String> {
    let key = args
        .get("id")
        .map(|v| {
            v.as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| v.to_string())
        })
        .unwrap_or_default();
    let paper = engine
        .get_paper(&key)
        .ok_or_else(|| format!("Paper not found: {key}"))?;
    let mut entry = export::paper_json(&paper, &engine.index);
    entry["titlePlain"] = json!(paper.title);
    entry["arnumber"] = json!(paper.arnumber);
    entry["pageCount"] = json!(paper.page_count);
    entry["is_tech"] = json!(paper.is_technical);
    entry["related"] = paper.related.clone();
    entry["ieeeCitation"] = json!(export::citation(&paper, &engine.index));
    entry["bibtex"] = json!(export::bibtex(
        &paper,
        &engine.index,
        &mut Default::default()
    ));
    entry["publicLink"] = json!(export::public_link(&paper));
    Ok(entry)
}

fn related(engine: &SearchEngine, args: &Value) -> Result<Value, String> {
    let value = &args["id"];
    let key = value
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| value.to_string());
    let source = engine
        .get_paper(&key)
        .ok_or_else(|| format!("Paper not found: {key}"))?;
    let papers = engine
        .related(&key, 4, None)
        .into_iter()
        .map(|item| {
            let mut record = summary(item.paper);
            record["shared"] = json!(item.shared);
            record["overlap"] = json!(item.overlap);
            record["cross"] = json!(item.cross);
            record
        })
        .collect::<Vec<_>>();
    Ok(json!({"recordId":source.doi,"papers":papers}))
}

fn trends(engine: &SearchEngine, args: &Value) -> Result<Value, String> {
    let mut options = query_options(args, None);
    options.analytics = Some(AnalyticsOptions::default());
    options.count_only = true;
    Ok(engine.query(&options).analytics.unwrap_or_default())
}

fn enrich(cache: &Path, args: &Value) -> Result<Value, String> {
    use time::{Duration, OffsetDateTime, format_description::well_known::Rfc3339};

    let mut keys = std::collections::HashSet::new();
    let mut entries = Vec::new();
    let now = OffsetDateTime::now_utc();
    for value in list_arg(args, "dois") {
        let key = normalize_doi(&value);
        if !valid_doi(&key) {
            return Err("Each value must be a DOI".into());
        }
        if !keys.insert(key.clone()) {
            continue;
        }
        let file = cache.join(format!("{}.json", url_encode(&key)));
        let cached: Option<Value> = fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok());
        let cached = cached.filter(|value| {
            value["doi"] == key
                && value["fetchedAt"]
                    .as_str()
                    .is_some_and(|date| OffsetDateTime::parse(date, &Rfc3339).is_ok())
        });
        let fresh = cached
            .as_ref()
            .and_then(|value| value["fetchedAt"].as_str())
            .and_then(|date| OffsetDateTime::parse(date, &Rfc3339).ok())
            .is_some_and(|date| now - date < Duration::days(30));
        entries.push((key, file, cached, fresh));
    }
    let pending = entries
        .iter()
        .filter(|(_, _, _, fresh)| !*fresh)
        .map(|(key, ..)| key.as_str())
        .collect::<Vec<_>>();
    let mut works = if pending.is_empty() {
        Ok(BTreeMap::new())
    } else {
        fetch_works(&pending)
    };
    let fetched_at = now.format(&Rfc3339).map_err(|error| error.to_string())?;
    let mut results = Vec::new();
    for (key, file, cached, fresh) in entries {
        if fresh {
            let mut item = cached.unwrap();
            item["source"] = json!("cache");
            results.push(item);
            continue;
        }
        match &mut works {
            Err(error) => results.push(stale_or_error(cached, key, error.clone())),
            Ok(works) => {
                let Some(record) = works.remove(&key) else {
                    results.push(
                        json!({"doi":key,"source":"not-found","error":"OpenAlex 未返回该 DOI"}),
                    );
                    continue;
                };
                let mut item = json!({
                    "doi":key,"fetchedAt":fetched_at,"abstract":abstract_text(record.get("abstract_inverted_index")),
                    "cited_by_count":record["cited_by_count"],"primary_topic":record["primary_topic"],
                    "referenced_works_count":record["referenced_works_count"],
                    "oa_url":record.pointer("/open_access/oa_url").filter(|url| url.as_str().is_some_and(|s| !s.is_empty()))
                        .or_else(|| record.pointer("/best_oa_location/landing_page_url")),
                    "pdf_url":record.pointer("/best_oa_location/pdf_url"),
                });
                if let Some(id) = record.get("id") {
                    item["id"] = id.clone();
                }
                let temp = file.with_extension(format!("{}.tmp", std::process::id()));
                if let Err(error) =
                    fs::write(&temp, item.to_string()).and_then(|()| fs::rename(&temp, &file))
                {
                    let _ = fs::remove_file(temp);
                    eprintln!("无法写入 OpenAlex 缓存 {key}: {error}");
                }
                item["source"] = json!("openalex");
                results.push(item);
            }
        }
    }
    Ok(json!({"results":results}))
}

fn fetch_works(dois: &[&str]) -> Result<BTreeMap<String, Value>, String> {
    let endpoint = std::env::var("IC_PAPER_INDEX_OPENALEX_API")
        .unwrap_or_else(|_| "https://api.openalex.org/works".into());
    let agent = ureq::AgentBuilder::new()
        .timeout(std::time::Duration::from_secs(12))
        .build();
    let mut request = agent.get(&endpoint)
        .query("filter", &format!("doi:{}", dois.join("|")))
        .query("per_page", &dois.len().to_string())
        .query("select", "id,doi,abstract_inverted_index,cited_by_count,primary_topic,referenced_works_count,open_access,best_oa_location");
    if let Ok(key) = std::env::var("OPENALEX_API_KEY") {
        request = request.set("Authorization", &format!("Bearer {key}"));
    }
    let result = request.call();
    let response: Value = match result {
        Ok(response) => {
            serde_json::from_reader(response.into_reader()).map_err(|error| error.to_string())?
        }
        Err(ureq::Error::Status(status, response)) => {
            let mut body = String::new();
            let _ = response.into_reader().take(1024).read_to_string(&mut body);
            return Err(format!("OpenAlex HTTP {status} {body}")
                .trim_end()
                .to_owned());
        }
        Err(error) => return Err(format!("OpenAlex 请求失败，{error}")),
    };
    let records = response["results"]
        .as_array()
        .ok_or("OpenAlex 返回格式异常")?;
    Ok(records
        .iter()
        .filter_map(|record| {
            record["doi"]
                .as_str()
                .map(|doi| (normalize_doi(doi), record.clone()))
        })
        .collect())
}

fn export(engine: &SearchEngine, args: &Value) -> Result<Value, String> {
    let ids = args
        .get("ids")
        .and_then(Value::as_array)
        .ok_or("ids must be an array")?;
    if ids.is_empty() {
        return Err("ids must contain at least one value".into());
    }
    let format = args
        .get("format")
        .and_then(Value::as_str)
        .unwrap_or("markdown");
    let mut papers = Vec::new();
    for id in ids {
        let key = id
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| id.to_string());
        let paper = engine
            .get_paper(&key)
            .ok_or_else(|| format!("Paper not found: {key}"))?;
        if !papers.iter().any(|p: &Paper| p.doi == paper.doi) {
            papers.push(paper);
        }
    }
    let content = match format {
        "json" => export::json_list(&papers, &engine.index),
        "csv" => export::csv(&papers, &engine.index),
        "bibtex" => {
            let mut used = Default::default();
            papers
                .iter()
                .map(|paper| export::bibtex(paper, &engine.index, &mut used))
                .collect::<Vec<_>>()
                .join("\n\n")
                + "\n"
        }
        _ => papers
            .iter()
            .enumerate()
            .map(|(i, paper)| {
                format!(
                    "{}. {} [本站题录]({})",
                    i + 1,
                    export::citation(paper, &engine.index),
                    export::public_link(paper)
                )
            })
            .collect::<Vec<_>>()
            .join("\n"),
    };
    let paper_params = papers
        .iter()
        .map(|p| format!("papers={}", url_encode(&p.doi)))
        .collect::<Vec<_>>()
        .join("&");
    let visibility = if papers
        .iter()
        .all(|paper| paper.is_technical || paper.section == "agenda")
    {
        ""
    } else {
        "hideNonTech=0&"
    };
    Ok(
        json!({"format":format,"count":papers.len(),"publicLink":format!("https://orangeo2.github.io/ic-paper-index/#{visibility}{paper_params}"),"content":content}),
    )
}

fn tool_definitions(index: &IndexFile) -> Value {
    let packs = index.catalog["packs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|pack| pack["id"].as_str())
        .collect::<Vec<_>>();
    let list = |values: &Value| json!({"type":"array","items":{"type":"string","enum":values}});
    let years = json!({"type":"integer","minimum":2000,"maximum":2026});
    let id = json!({"anyOf":[{"type":"string","minLength":1},{"type":"integer","minimum":1}]});
    let common = json!({"type":"object","additionalProperties":false,"properties":{
        "query":{"type":"string"}, "packs": list(&json!(packs)),
        "venues": list(&index.catalog["venues"]), "topics": list(&index.catalog["topics"]),
        "subtags": list(&index.catalog["subtags"]), "procs": list(&index.catalog["procs"]),
        "year_min": years, "year_max": years, "include_non_tech":{"type":"boolean","default":false},
        "record_scope":{"type":"string","enum":["all","published","agenda"],"default":"all"}
    }});
    let mut search = common.clone();
    let properties = search["properties"].as_object_mut().unwrap();
    properties.insert(
        "limit".into(),
        json!({"type":"integer","minimum":1,"maximum":100,"default":20}),
    );
    properties.insert(
        "offset".into(),
        json!({"type":"integer","minimum":0,"default":0}),
    );
    properties.insert("sort_by".into(), json!({"type":"string","enum":["relevance","year","venue","title","authors","aff","pages","topic"]}));
    properties.insert(
        "sort_dir".into(),
        json!({"type":"string","enum":["asc","desc"]}),
    );
    json!([
        {"name":"search_papers","description":"按网页语法检索本地题录。","inputSchema":search},
        {"name":"get_paper","description":"返回完整公开题录、IEEE 引文、BibTeX 和本站单篇链接。","inputSchema":{"type":"object","additionalProperties":false,"required":["id"],"properties":{"id":id}}},
        {"name":"related_papers","description":"返回关联论文。","inputSchema":{"type":"object","additionalProperties":false,"required":["id"],"properties":{"id":id}}},
        {"name":"analyze_trends","description":"统计出版题录趋势。","inputSchema":common},
        {"name":"enrich_openalex","description":"按 DOI 批量补充 OpenAlex 元数据。","inputSchema":{"type":"object","additionalProperties":false,"required":["dois"],"properties":{"dois":{"type":"array","minItems":1,"maxItems":50,"items":{"type":"string"}}}}},
        {"name":"export_reading_list","description":"导出指定题录。","inputSchema":{"type":"object","additionalProperties":false,"required":["ids"],"properties":{"ids":{"type":"array","minItems":1,"items":id},"format":{"type":"string","enum":["markdown","bibtex","csv","json"],"default":"markdown"}}}}
    ])
}

fn string_arg(args: &Value, name: &str) -> String {
    args.get(name)
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned()
}
fn valid_doi(value: &str) -> bool {
    let key = value
        .trim()
        .strip_prefix("https://doi.org/")
        .unwrap_or(value.trim());
    let Some((prefix, suffix)) = key.split_once('/') else {
        return false;
    };
    let digits = prefix.strip_prefix("10.").unwrap_or("");
    (4..=9).contains(&digits.len())
        && digits.bytes().all(|byte| byte.is_ascii_digit())
        && !suffix.is_empty()
        && !suffix
            .chars()
            .any(|ch| ch.is_whitespace() || ch == '|' || ch == ',')
}
fn normalize_doi(value: &str) -> String {
    let value = value.trim().to_lowercase();
    [
        "https://doi.org/",
        "http://doi.org/",
        "https://dx.doi.org/",
        "http://dx.doi.org/",
    ]
    .iter()
    .find_map(|prefix| value.strip_prefix(prefix))
    .unwrap_or(&value)
    .replace("%2f", "/")
}
fn list_arg(args: &Value, name: &str) -> Vec<String> {
    args.get(name)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}
fn url_encode(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric()
            || matches!(
                byte,
                b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')'
            )
        {
            encoded.push(char::from(byte));
        } else {
            use std::fmt::Write as _;
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}
fn stale_or_error(mut cached: Option<Value>, doi: String, message: String) -> Value {
    if let Some(mut record) = cached.take() {
        record["source"] = json!("stale-cache");
        record["error"] = json!(message);
        record
    } else {
        json!({"doi":doi,"source":"error","error":message})
    }
}
fn abstract_text(index: Option<&Value>) -> Option<String> {
    let Some(values) = index.and_then(Value::as_object) else {
        return None;
    };
    let mut words = Vec::<(usize, &str)>::new();
    for (word, positions) in values {
        if let Some(positions) = positions.as_array() {
            for position in positions.iter().filter_map(Value::as_u64) {
                words.push((position as usize, word));
            }
        }
    }
    words.sort_by_key(|(position, _)| *position);
    (!words.is_empty()).then(|| {
        words
            .into_iter()
            .map(|(_, word)| word)
            .collect::<Vec<_>>()
            .join(" ")
    })
}
