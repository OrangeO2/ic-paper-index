use ic_search_core::{INDEX_FORMAT, IndexFile, PackIndex, Paper};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum BuildError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("manifest or shard is missing required data: {0}")]
    Data(String),
}

pub fn build_from_repo(root: &Path, rules_path: &Path) -> Result<IndexFile, BuildError> {
    let manifest_path = root.join("data/manifest.js");
    let manifest_source = fs::read_to_string(&manifest_path)?;
    let manifest_json = assignment_json(&manifest_source, "window.PAPERS_MANIFEST=")?;
    let manifest: Value = serde_json::from_str(manifest_json)?;
    let rules: Value = serde_json::from_slice(&fs::read(rules_path)?)?;
    let digest = Sha256::digest(manifest_source.as_bytes());
    let manifest_hash = hex(&digest);
    let venues = strings(&manifest, "venues");
    let sections = strings(&manifest, "sections");
    let vol_types = strings(&manifest, "volTypes");
    let doc_types = strings(&manifest, "docTypes");
    let topics = strings(&manifest, "topics");
    let subtags = strings(&manifest, "subtags");
    let processes = strings(&manifest, "procs");
    let non_technical = manifest
        .pointer("/meta/nonTechnicalDocTypes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect::<HashSet<_>>();

    let mut shard_metas = manifest
        .get("shards")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let venue_ranks = venues
        .iter()
        .enumerate()
        .map(|(i, venue)| (venue.as_str(), i))
        .collect::<HashMap<_, _>>();
    shard_metas.sort_by_key(|shard| {
        let venue = shard.get("venue").and_then(Value::as_str).unwrap_or("");
        let high = shard
            .pointer("/yearRange/1")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        (
            venue_ranks.get(venue).copied().unwrap_or(usize::MAX),
            std::cmp::Reverse(high),
        )
    });

    let mut packs: BTreeMap<String, Vec<Paper>> = BTreeMap::new();
    let mut row_id = 0_u32;
    for shard_meta in shard_metas {
        let id = shard_meta
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| BuildError::Data("shard id".into()))?;
        let pack = shard_meta
            .get("pack")
            .and_then(Value::as_str)
            .unwrap_or("ic")
            .to_owned();
        let file = shard_meta
            .get("file")
            .and_then(Value::as_str)
            .ok_or_else(|| BuildError::Data(format!("shard {id} file")))?;
        let source = fs::read_to_string(root.join(file))?;
        let shard = shard_payload(&source)?;
        let raw_affs = array_strings(&shard, "rawAffs");
        let norm_affs = array_strings(&shard, "normAffs");
        let doi_prefixes = array_strings(&shard, "doiPrefixes");
        let authors = array_strings(&shard, "authorPool");
        let publication_pool = shard
            .get("publicationPool")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let rows = shard
            .get("rows")
            .and_then(Value::as_array)
            .ok_or_else(|| BuildError::Data(format!("shard {id} rows")))?;
        let output = packs.entry(pack.clone()).or_default();
        for row in rows {
            let cells = row
                .as_array()
                .ok_or_else(|| BuildError::Data(format!("shard {id} row")))?;
            let venue = get_string(&venues, cell(cells, 0).as_u64());
            let year = 2000 + cell(cells, 1).as_u64().unwrap_or(0) as u16;
            let section = get_string(&sections, cell(cells, 2).as_u64());
            let vol_type = get_string(&vol_types, cell(cells, 3).as_u64());
            let doc_type = get_string(&doc_types, cell(cells, 4).as_u64());
            let pages = cell(cells, 5).as_str().unwrap_or("").to_owned();
            let early_access = cell(cells, 6).as_u64().unwrap_or(0) == 1;
            let title = cell(cells, 7).as_str().unwrap_or("").to_owned();
            let authors = author_values(&cell(cells, 8), &authors);
            let affiliation = get_string(&raw_affs, cell(cells, 9).as_u64());
            let norm_affiliation = get_string(&norm_affs, cell(cells, 10).as_u64());
            let topic = get_string(&topics, cell(cells, 11).as_u64());
            let tags = string_indices(&cell(cells, 12), &subtags);
            let procs = string_indices(&cell(cells, 13), &processes);
            let doi_prefix = get_string(&doi_prefixes, cell(cells, 14).as_u64());
            let doi = format!("{}{}", doi_prefix, cell(cells, 15).as_str().unwrap_or(""));
            let arnumber = cell(cells, 16).as_str().unwrap_or("").to_owned();
            let publication = cell(cells, 17)
                .as_u64()
                .and_then(|index| publication_pool.get(index as usize))
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let publication_field = |index: usize| {
                publication
                    .get(index)
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned()
            };
            let volume = publication_field(0);
            let issue = publication_field(1);
            let publication_number = publication_field(2);
            let is_number = publication_field(3);
            let publication_date = publication_field(4);
            let publication_id = publication_number.clone();
            let is_technical = section != "agenda" && !non_technical.contains(doc_type.as_str());
            output.push(Paper {
                id: row_id,
                doi: doi.clone(),
                venue_id: cell(cells, 0).as_u64().unwrap_or(0) as u16,
                topic_id: cell(cells, 11).as_u64().unwrap_or(0) as u16,
                section_id: cell(cells, 2).as_u64().unwrap_or(0) as u16,
                venue,
                pack: pack.clone(),
                year,
                section,
                vol_type,
                doc_type,
                page_count: parse_page_count(&pages),
                pages,
                early_access,
                volume,
                issue,
                publication_number,
                is_number,
                publication_date,
                title,
                authors,
                affiliation,
                norm_affiliation,
                topic,
                subtags: tags,
                processes: procs,
                arnumber,
                publication_id,
                related_alias: manifest
                    .pointer(&format!("/related/{}/alias", pointer_escape(&doi)))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned(),
                is_technical,
                related: manifest
                    .pointer(&format!("/related/{}", pointer_escape(&doi)))
                    .cloned()
                    .unwrap_or(Value::Null),
                agenda_slot: manifest
                    .pointer(&format!("/agendaSlots/{}", pointer_escape(&doi)))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned(),
            });
            row_id = row_id.saturating_add(1);
        }
    }

    let packs = packs
        .into_iter()
        .map(|(id, papers)| PackIndex::new(id, papers))
        .collect();
    Ok(IndexFile {
        format: INDEX_FORMAT,
        manifest_hash,
        rules,
        packs,
        venue_meta: manifest
            .get("venueMeta")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default(),
        manifest_meta: manifest.get("meta").cloned().unwrap_or_default(),
        related: manifest.get("related").cloned().unwrap_or(Value::Null),
        catalog: serde_json::json!({ "topics": topics, "venues": venues, "subtags": subtags,
            "procs": processes, "packs": manifest["packs"], "externalRecords": manifest["externalRecords"],
            "candidateAffiliations": manifest["candidateAffiliations"] }),
    })
}

pub fn manifest_cache_key(root: &Path) -> Result<(String, BTreeMap<String, u32>), BuildError> {
    let source = fs::read_to_string(root.join("data/manifest.js"))?;
    let manifest: Value =
        serde_json::from_str(assignment_json(&source, "window.PAPERS_MANIFEST=")?)?;
    let mut counts = BTreeMap::new();
    for shard in manifest["shards"].as_array().into_iter().flatten() {
        let id = shard["pack"]
            .as_str()
            .ok_or_else(|| BuildError::Data("shard pack".into()))?;
        let count = shard["count"]
            .as_u64()
            .ok_or_else(|| BuildError::Data("shard count".into()))?;
        *counts.entry(id.to_owned()).or_default() += count as u32;
    }
    Ok((hex(&Sha256::digest(source.as_bytes())), counts))
}

pub fn write_indexes(
    index: &IndexFile,
    output_dir: &Path,
) -> Result<Vec<(String, usize, usize)>, BuildError> {
    fs::create_dir_all(output_dir)?;
    std::thread::scope(|scope| {
        let jobs = index
            .packs
            .iter()
            .map(|pack| scope.spawn(move || write_pack(index, pack, output_dir)))
            .collect::<Vec<_>>();
        jobs.into_iter().map(|job| job.join().unwrap()).collect()
    })
}

fn write_pack(
    index: &IndexFile,
    pack: &PackIndex,
    output_dir: &Path,
) -> Result<(String, usize, usize), BuildError> {
    let bytes = index
        .encode_pack(pack)
        .map_err(|error| BuildError::Data(error.to_string()))?;
    let digest = Sha256::digest(&bytes);
    let name = format!("{}.{}.icidx", pack.id, &hex(&digest)[..8]);
    let destination = output_dir.join(&name);
    if !destination.exists() {
        let temporary = destination.with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&temporary, &bytes)?;
        if let Err(error) = fs::rename(&temporary, &destination) {
            let _ = fs::remove_file(temporary);
            if !destination.exists() {
                return Err(error.into());
            }
        }
    }
    Ok((name, bytes.len(), pack.papers.len()))
}

pub fn simulate_380k(mut source: IndexFile) -> IndexFile {
    let original_papers = source
        .packs
        .iter()
        .flat_map(|pack| pack.papers.iter().cloned())
        .collect::<Vec<_>>();
    let targets = [
        ("ic", 190_000_usize),
        ("rf", 90_000),
        ("optics_core", 50_000),
        ("optics_broad", 50_000),
    ];
    source.packs.clear();
    let mut next_id = 0_u32;
    for (pack_name, target) in targets {
        let base = original_papers
            .iter()
            .filter(|p| {
                if pack_name == "ic" {
                    p.pack == "ic"
                } else if pack_name == "rf" {
                    p.pack == "rf"
                } else {
                    true
                }
            })
            .collect::<Vec<_>>();
        let mut papers = Vec::with_capacity(target);
        for index in 0..target {
            let mut paper = base[index % base.len()].clone();
            paper.id = next_id;
            next_id += 1;
            paper.pack = pack_name.into();
            let original = paper.doi.clone();
            paper.doi = format!("{}-sim-{}-{:06}", original, pack_name, index);
            papers.push(paper);
        }
        source.packs.push(PackIndex::new(pack_name.into(), papers));
    }
    source
}

fn assignment_json<'a>(source: &'a str, prefix: &str) -> Result<&'a str, BuildError> {
    let start = source
        .find(prefix)
        .ok_or_else(|| BuildError::Data(format!("missing assignment {prefix}")))?
        + prefix.len();
    let end = source[start..]
        .rfind(';')
        .map(|offset| start + offset)
        .ok_or_else(|| BuildError::Data("manifest terminator".into()))?;
    Ok(source[start..end].trim())
}

fn shard_payload(source: &str) -> Result<Value, BuildError> {
    let payload = if source.trim_start().starts_with('{') {
        source
    } else {
        source
            .split_once("]=")
            .map(|(_, json)| json)
            .ok_or_else(|| BuildError::Data("shard assignment".into()))?
    };
    serde_json::Deserializer::from_str(payload)
        .into_iter()
        .next()
        .ok_or_else(|| BuildError::Data("empty shard payload".into()))?
        .map_err(BuildError::Json)
}

fn strings(value: &Value, key: &str) -> Vec<String> {
    array_strings(value, key)
}
fn array_strings(value: &Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|v| v.as_str().unwrap_or("").to_owned())
        .collect()
}
fn cell(row: &[Value], index: usize) -> Value {
    row.get(index).cloned().unwrap_or(Value::Null)
}
fn get_string(values: &[String], index: Option<u64>) -> String {
    index
        .and_then(|i| values.get(i as usize))
        .cloned()
        .unwrap_or_default()
}
fn author_values(value: &Value, pool: &[String]) -> Vec<String> {
    match value {
        Value::Array(ids) => ids
            .iter()
            .filter_map(Value::as_u64)
            .filter_map(|i| pool.get(i as usize).cloned())
            .collect(),
        Value::String(s) => s
            .split(';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect(),
        _ => Vec::new(),
    }
}
fn string_indices(value: &Value, source: &[String]) -> Vec<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_u64)
        .filter_map(|i| source.get(i as usize).cloned())
        .collect()
}
fn parse_page_count(value: &str) -> u16 {
    use regex::Regex;
    static COUNT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^([0-9]+) pp\.").unwrap());
    static PREFIX: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^([CT])([0-9]+)(?:-([CT])([0-9]+))?$").unwrap());
    static SEPARATE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^([0-9]+)-([0-9]+),\s*[0-9]+[a-z]?$").unwrap());
    static LETTERS: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^([0-9]+)([A-Z])-([0-9]+)([A-Z])$").unwrap());
    static ROMAN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^[ivxlcdm]+(?:-[ivxlcdm]+)?$").unwrap());
    static RANGE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"([0-9]+)\s*[-–—]\s*([0-9]+)").unwrap());
    static NUMBER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?-u:\b)[0-9]+(?-u:\b)").unwrap());
    let number = |value: &str| value.parse::<u16>().unwrap_or_default();
    if let Some(parts) = COUNT.captures(value) {
        return number(&parts[1]);
    }
    if let Some(parts) = PREFIX.captures(value) {
        if parts.get(3).is_none() {
            return 1;
        }
        if parts[1] == parts[3] {
            return number(&parts[4]).saturating_sub(number(&parts[2])) + 1;
        }
    }
    if let Some(parts) = SEPARATE.captures(value) {
        return number(&parts[2]).saturating_sub(number(&parts[1])) + 2;
    }
    if let Some(parts) = LETTERS.captures(value).filter(|parts| parts[1] == parts[3]) {
        return u16::from(parts[4].as_bytes()[0].saturating_sub(parts[2].as_bytes()[0])) + 1;
    }
    if ROMAN.is_match(value) {
        return if value.contains('-') { 2 } else { 1 };
    }
    if let Some(parts) = RANGE.captures(value) {
        let first = number(&parts[1]);
        let last = number(&parts[2]);
        if last >= first && last - first < 500 {
            return last - first + 1;
        }
    }
    u16::from(NUMBER.is_match(value))
}
fn pointer_escape(value: &str) -> String {
    value.replace('~', "~0").replace('/', "~1")
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn repo_paths(root: &Path) -> (PathBuf, PathBuf) {
    (
        root.join("data/manifest.js"),
        root.join("src_app/src/lib/searchRules.json"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use ic_search_core::{QueryOptions, SearchEngine};

    #[test]
    fn index_contains_all_public_records_and_pack_counts() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(3)
            .unwrap()
            .to_path_buf();
        let index = build_from_repo(&root, &root.join("src_app/src/lib/searchRules.json")).unwrap();
        assert_eq!(
            index.packs.iter().map(|pack| pack.count as usize).sum::<usize>(),
            344_864
        );
        assert_eq!(
            index
                .packs
                .iter()
                .map(|pack| (pack.id.as_str(), pack.count as usize))
                .collect::<HashMap<_, _>>(),
            HashMap::from([
                ("ic", 48_278),
                ("rf", 24_806),
                ("optics_core", 96_599),
                ("optics_broad", 175_181),
            ])
        );
    }

    #[test]
    fn parity_case_totals_and_ordered_dois_match_reference() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .nth(3)
            .unwrap()
            .to_path_buf();
        let index = build_from_repo(&root, &root.join("src_app/src/lib/searchRules.json")).unwrap();
        let engine = SearchEngine::new(IndexFile::decode(&index.encode().unwrap()).unwrap());
        let cases: Value =
            serde_json::from_slice(&fs::read(root.join("scripts/parity_cases.json")).unwrap())
                .unwrap();
        let mut order_failures = Vec::new();
        for (number, case) in cases["search"].as_array().unwrap().iter().enumerate() {
            let input = &case["input"];
            let expected = &case["expected"];
            let sort = input["sort"]
                .as_str()
                .unwrap_or("relevance:desc")
                .split(':')
                .collect::<Vec<_>>();
            let year_range = input["yearRange"].as_array();
            let options = QueryOptions {
                query: input["query"].as_str().unwrap_or("").to_owned(),
                regex: input["isRegex"].as_bool().unwrap_or(false),
                scope: input["scope"].as_str().unwrap_or("all").to_owned(),
                sort_by: sort[0].to_owned(),
                sort_dir: sort.get(1).copied().unwrap_or("desc").to_owned(),
                packs: Some(
                    input["packs"]
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect()
                        })
                        .unwrap_or_else(|| vec!["ic".into(), "rf".into()]),
                ),
                venues: input["venues"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(Value::as_str)
                            .map(str::to_owned)
                            .collect()
                    })
                    .unwrap_or_default(),
                year_min: year_range
                    .and_then(|a| a.first())
                    .and_then(Value::as_u64)
                    .map(|y| y as u16),
                year_max: year_range
                    .and_then(|a| a.get(1))
                    .and_then(Value::as_u64)
                    .map(|y| y as u16),
                subtags: input["subtags"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(Value::as_str)
                            .map(str::to_owned)
                            .collect()
                    })
                    .unwrap_or_default(),
                limit: cases["defaults"]["limit"]
                    .as_u64()
                    .map(|limit| limit as usize),
                include_non_technical: false,
                ..QueryOptions::default()
            };
            let result = engine.query(&options);
            if result.total != expected["total"].as_u64().unwrap() as usize {
                eprintln!(
                    "case {number} actual IDs: {:?}; expected IDs: {:?}",
                    result.dois, expected["orderedIds"]
                );
            }
            assert_eq!(
                result.total,
                expected["total"].as_u64().unwrap() as usize,
                "case {number}: {}",
                options.query
            );
            let expected_ids = expected["orderedIds"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>();
            assert_eq!(
                result.dois.len(),
                expected_ids.len(),
                "case {number}: {}",
                options.query
            );
            if let Some((position, (actual, expected))) = result
                .dois
                .iter()
                .zip(&expected_ids)
                .enumerate()
                .find(|(_, (actual, expected))| actual.as_str() != **expected)
            {
                order_failures.push(format!(
                    "case {number} {:?} at {position}: {actual} instead of {expected}",
                    options.query
                ));
            }
            assert_eq!(
                serde_json::to_value(&result.facets).unwrap(),
                expected["facets"],
                "facets case {number}: {}",
                options.query
            );
            for (mode, order) in expected["orders"].as_object().unwrap() {
                let (by, dir) = mode.split_once(':').unwrap();
                let result = engine.query(&QueryOptions {
                    sort_by: by.into(),
                    sort_dir: dir.into(),
                    ..options.clone()
                });
                let ordered = order
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|index| expected_ids[index.as_u64().unwrap() as usize]);
                if !result.dois.iter().map(String::as_str).eq(ordered) {
                    order_failures.push(format!("case {number} {:?}, sort {mode}", options.query));
                }
            }
        }
        assert!(order_failures.is_empty(), "{}", order_failures.join("\n"));
        for (number, case) in cases["related"].as_array().unwrap().iter().enumerate() {
            let input = &case["input"];
            let expected = case["expected"]["orderedIds"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>();
            let actual = engine
                .related(input["paper"].as_str().unwrap(), 4, None)
                .iter()
                .map(|item| item.paper.doi.clone())
                .collect::<Vec<_>>();
            let expected = expected.into_iter().map(str::to_owned).collect::<Vec<_>>();
            assert_eq!(actual, expected, "related case {number}");
        }
    }
}
