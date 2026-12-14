use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use thiserror::Error;
mod analytics;
mod query;
mod storage;
mod text;
pub use analytics::AnalyticsOptions;
use query::Parsed;
use storage::{Row, Strings};
pub use text::{fold, normalize};

pub const INDEX_FORMAT: u32 = 4;

#[derive(Debug, Error)]
pub enum IndexError {
    #[error("invalid icidx header")]
    Header,
    #[error("index decode failed: {0}")]
    Decode(#[from] serde_json::Error),
    #[error("invalid index payload")]
    Data,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct Paper {
    pub id: u32,
    pub doi: String,
    pub venue: String,
    pub pack: String,
    pub year: u16,
    pub venue_id: u16,
    pub topic_id: u16,
    pub section_id: u16,
    pub section: String,
    pub vol_type: String,
    pub doc_type: String,
    pub pages: String,
    pub page_count: u16,
    pub early_access: bool,
    pub volume: String,
    pub issue: String,
    pub publication_number: String,
    pub is_number: String,
    pub publication_date: String,
    pub related: Value,
    pub title: String,
    pub authors: Vec<String>,
    pub affiliation: String,
    pub norm_affiliation: String,
    pub topic: String,
    pub subtags: Vec<String>,
    pub processes: Vec<String>,
    pub arnumber: String,
    pub publication_id: String,
    pub related_alias: String,
    pub agenda_slot: String,
    pub is_technical: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct PackIndex {
    pub id: String,
    pub count: u32,
    pub papers: Vec<Paper>,
    #[serde(skip)]
    postings: storage::Postings,
    #[serde(skip)]
    columns: storage::Columns,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct IndexFile {
    pub format: u32,
    pub manifest_hash: String,
    pub rules: Value,
    pub packs: Vec<PackIndex>,
    pub venue_meta: Vec<Value>,
    pub manifest_meta: Value,
    pub related: Value,
    pub catalog: Value,
}

impl IndexFile {
    pub fn encode(&self) -> Result<Vec<u8>, IndexError> {
        storage::encode(self, &self.packs)
    }

    pub fn decode(bytes: &[u8]) -> Result<Self, IndexError> {
        Self::decode_owned(bytes.to_vec())
    }

    pub fn decode_owned(
        bytes: impl AsRef<[u8]> + Send + Sync + 'static,
    ) -> Result<Self, IndexError> {
        storage::decode(bytes)
    }

    pub fn encode_pack(&self, pack: &PackIndex) -> Result<Vec<u8>, IndexError> {
        storage::encode(self, std::slice::from_ref(pack))
    }
}

impl PackIndex {
    pub fn new(id: String, papers: Vec<Paper>) -> Self {
        let count = papers.len() as u32;
        Self {
            id,
            count,
            papers,
            postings: storage::Postings::default(),
            columns: storage::Columns::default(),
        }
    }

    fn prepare(&mut self) {
        if self.papers.is_empty() {
            return;
        }
        (self.columns, self.postings) = storage::compile(&self.papers);
        self.papers = Vec::new();
    }

    fn row(&self, index: usize) -> Row<'_> {
        self.columns.row(&self.id, index)
    }

    fn position(&self, id: u32) -> Option<usize> {
        let mut first = 0;
        let mut last = self.columns.len();
        while first < last {
            let middle = first + (last - first) / 2;
            match self.columns.id(middle).cmp(&id) {
                std::cmp::Ordering::Less => first = middle + 1,
                std::cmp::Ordering::Greater => last = middle,
                std::cmp::Ordering::Equal => return Some(middle),
            }
        }
        None
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct QueryOptions {
    pub query: String,
    pub regex: bool,
    pub scope: String,
    pub sort_by: String,
    pub sort_dir: String,
    pub packs: Option<Vec<String>>,
    pub venues: Vec<String>,
    pub year_min: Option<u16>,
    pub year_max: Option<u16>,
    pub topics: Vec<String>,
    pub subtags: Vec<String>,
    pub processes: Vec<String>,
    pub doc_types: Vec<String>,
    pub vol_types: Vec<String>,
    pub norm_affs: Vec<String>,
    pub papers: Vec<String>,
    pub author: Option<String>,
    pub record_scope: String,
    pub tutorial_only: bool,
    pub ea_only: bool,
    pub subtag_and: bool,
    pub proc_and: bool,
    pub include_non_technical: bool,
    pub ids_only: bool,
    pub count_only: bool,
    pub analytics: Option<AnalyticsOptions>,
    pub limit: Option<usize>,
    pub offset: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Facets {
    pub venues: BTreeMap<String, usize>,
    pub matched_venues: BTreeMap<String, usize>,
    pub topics: BTreeMap<String, usize>,
    pub doc_types: BTreeMap<String, usize>,
    pub subtags: BTreeMap<String, usize>,
    pub procs: BTreeMap<String, usize>,
    pub affiliations: BTreeMap<String, usize>,
    pub vol_types: BTreeMap<String, usize>,
    pub venue_years: BTreeMap<String, BTreeMap<u16, usize>>,
    pub non_tech: usize,
    pub tutorial: usize,
    pub early_access: usize,
    pub agenda: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct SearchResult {
    pub total: usize,
    pub ids: Vec<u32>,
    pub dois: Vec<String>,
    pub facets: Facets,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub analytics: Option<Value>,
}

#[derive(Serialize)]
pub struct RelatedMatch {
    pub paper: Paper,
    pub shared: Vec<String>,
    pub overlap: Vec<String>,
    pub cross: bool,
}

pub struct SearchEngine {
    pub index: IndexFile,
}

impl SearchEngine {
    pub fn new(mut index: IndexFile) -> Self {
        for pack in &mut index.packs {
            pack.prepare();
        }
        Self { index }
    }

    pub fn init(&mut self, index: IndexFile) {
        *self = Self::new(index);
    }

    pub fn add_shard(&mut self, mut pack: PackIndex) {
        if self.index.packs.iter().any(|p| p.id == pack.id) {
            return;
        }
        pack.prepare();
        self.index.packs.push(pack);
    }

    pub fn get_rows(&self, ids: &[u32]) -> Vec<Paper> {
        ids.iter()
            .filter_map(|&id| {
                self.index.packs.iter().find_map(|pack| {
                    pack.position(id)
                        .map(|pos| pack.row(pos).to_paper(&self.index.related))
                })
            })
            .collect()
    }

    pub fn all_ids(&self, packs: &[String]) -> Vec<u32> {
        self.index
            .packs
            .iter()
            .filter(|pack| packs.contains(&pack.id))
            .flat_map(|pack| (0..pack.columns.len()).map(|pos| pack.columns.id(pos)))
            .collect()
    }

    pub fn get_paper(&self, input: &str) -> Option<Paper> {
        let normalized = normalize_identifier(input);
        let is_number =
            !normalized.is_empty() && normalized.bytes().all(|byte| byte.is_ascii_digit());
        let (key, ieee) = query::identifier(&normalized).unwrap_or((normalized, is_number));
        let exact = self.index.packs.iter().find_map(|pack| {
            pack.columns
                .lookup(&key, ieee)
                .map(|index| pack.row(index).to_paper(&self.index.related))
        });
        if exact.is_some() || ieee || !key.starts_with("10.") {
            return exact;
        }
        let legacy = paper_slug(&key);
        self.index.packs.iter().find_map(|pack| {
            (0..pack.count as usize)
                .find(|&index| paper_slug(pack.columns.doi(index)) == legacy)
                .map(|index| pack.row(index).to_paper(&self.index.related))
        })
    }

    pub fn query(&self, options: &QueryOptions) -> SearchResult {
        let parsed = Parsed::new(
            &options.query,
            options.regex,
            &options.scope,
            &self.index.rules,
            &self.index.venue_meta,
        );
        let scoring = parsed.scoring();
        let terms = parsed.candidate_terms();
        let pack_enabled = |id: &str| {
            options
                .packs
                .as_ref()
                .is_none_or(|packs| packs.iter().any(|pack| pack == id))
        };
        let mut matched = Vec::new();
        let mut facets = Facets::default();
        let mut analytics = options
            .analytics
            .as_ref()
            .map(|config| analytics::Analytics::new(&self.index, config));
        let mut count = 0;
        for (pack_index, pack) in self
            .index
            .packs
            .iter()
            .enumerate()
            .filter(|(_, pack)| pack_enabled(&pack.id))
        {
            let candidates = terms.as_ref().map(|terms| candidate_rows(pack, terms));
            let rows: Box<dyn Iterator<Item = usize>> = match candidates.as_ref() {
                Some(ids) => Box::new(ids.iter().map(|&id| id as usize)),
                None => Box::new(0..pack.columns.len()),
            };
            for position in rows {
                let paper = pack.row(position);
                let fields = pack.columns.text(position);
                if !options.papers.is_empty()
                    && !options
                        .papers
                        .iter()
                        .any(|doi| doi.eq_ignore_ascii_case(&paper.doi))
                {
                    continue;
                }
                if options
                    .author
                    .as_ref()
                    .is_some_and(|author| !paper.authors.contains(author))
                {
                    continue;
                }
                if !record_scope(&paper, &options.record_scope) {
                    continue;
                }
                if !parsed.matches(
                    &paper,
                    &fields,
                    &options.scope,
                    &self.index.rules,
                    &self.index.venue_meta,
                ) {
                    continue;
                }
                let year_ok = !options.year_min.is_some_and(|y| paper.year < y)
                    && !options.year_max.is_some_and(|y| paper.year > y);
                let venue_ok = options.venues.is_empty()
                    || options
                        .venues
                        .iter()
                        .any(|v| v.eq_ignore_ascii_case(&paper.venue));
                let doc_ok = options.doc_types.is_empty()
                    || options
                        .doc_types
                        .iter()
                        .any(|value| value == paper.doc_type);
                let tut_ok = !options.tutorial_only || paper.section_id == 1;
                let vol_ok = options.vol_types.is_empty()
                    || (tut_ok
                        && options
                            .vol_types
                            .iter()
                            .any(|value| value == paper.vol_type));
                let ea_ok = !options.ea_only || paper.early_access;
                let tech_ok = options.include_non_technical
                    || paper.is_technical
                    || paper.section == "agenda";
                let topic_ok = options.topics.is_empty()
                    || options.topics.iter().any(|value| value == paper.topic);
                let subtags_ok = match_tags(paper.subtags, &options.subtags, options.subtag_and);
                let procs_ok = match_tags(paper.processes, &options.processes, options.proc_and);
                let aff_ok = options.norm_affs.is_empty()
                    || options
                        .norm_affs
                        .iter()
                        .any(|value| value == paper.norm_affiliation);

                if year_ok
                    && venue_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && topic_ok
                    && subtags_ok
                    && procs_ok
                    && aff_ok
                {
                    count += 1;
                    if let Some(analytics) = analytics.as_mut() {
                        analytics.add(&paper);
                    }
                    if options.count_only {
                        continue;
                    }
                    let score = if options.sort_by.is_empty() || options.sort_by == "relevance" {
                        scoring.score(&paper, &fields, &options.scope)
                    } else {
                        0
                    };
                    matched.push((pack_index, position, score));
                    increment(&mut facets.matched_venues, paper.venue);
                    if paper.section == "agenda" {
                        facets.agenda += 1;
                    }
                }
                if options.count_only {
                    continue;
                }
                if year_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && topic_ok
                    && subtags_ok
                    && procs_ok
                    && aff_ok
                {
                    increment(&mut facets.venues, paper.venue);
                }
                if venue_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && subtags_ok
                    && procs_ok
                    && aff_ok
                    && (2000..=2026).contains(&paper.year)
                {
                    let years = if facets.venue_years.contains_key(paper.venue) {
                        facets.venue_years.get_mut(paper.venue).unwrap()
                    } else {
                        facets.venue_years.entry(paper.venue.into()).or_default()
                    };
                    *years.entry(paper.year).or_default() += 1;
                }
                if year_ok
                    && venue_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && subtags_ok
                    && procs_ok
                    && aff_ok
                {
                    if !paper.topic.is_empty() {
                        increment(&mut facets.topics, paper.topic);
                    }
                }
                if year_ok
                    && venue_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && topic_ok
                    && subtags_ok
                    && procs_ok
                    && aff_ok
                {
                    increment(&mut facets.doc_types, paper.doc_type);
                    if !paper.is_technical && paper.section != "agenda" {
                        facets.non_tech += 1;
                    }
                }
                if year_ok && venue_ok && tech_ok && topic_ok && subtags_ok && procs_ok && aff_ok {
                    if paper.section_id == 1 {
                        facets.tutorial += 1;
                    }
                    if paper.early_access {
                        facets.early_access += 1;
                    }
                    if options.tutorial_only
                        && paper.section_id == 1
                        && !paper.vol_type.is_empty()
                        && (options.vol_types.is_empty()
                            || options
                                .vol_types
                                .iter()
                                .any(|value| value == paper.vol_type))
                    {
                        increment(&mut facets.vol_types, paper.vol_type);
                    }
                }
                if year_ok
                    && venue_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && topic_ok
                    && procs_ok
                    && aff_ok
                    && (!options.subtag_and || subtags_ok)
                {
                    for tag in paper.subtags.iter() {
                        increment(&mut facets.subtags, tag);
                    }
                }
                if year_ok
                    && venue_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && topic_ok
                    && subtags_ok
                    && aff_ok
                    && (!options.proc_and || procs_ok)
                {
                    for proc in paper.processes.iter() {
                        increment(&mut facets.procs, proc);
                    }
                }
                if year_ok
                    && venue_ok
                    && doc_ok
                    && tut_ok
                    && vol_ok
                    && ea_ok
                    && tech_ok
                    && topic_ok
                    && subtags_ok
                    && procs_ok
                {
                    if !paper.norm_affiliation.is_empty() {
                        increment(&mut facets.affiliations, paper.norm_affiliation);
                    }
                }
            }
        }
        let analytics = analytics.map(analytics::Analytics::finish);
        if options.count_only {
            return SearchResult {
                total: count,
                analytics,
                ..SearchResult::default()
            };
        }
        let total = matched.len();
        let sort_by = if options.sort_by.is_empty() {
            "relevance"
        } else {
            &options.sort_by
        };
        let descending = options.sort_dir != "asc";
        matched.sort_unstable_by(|&(pack_a, index_a, score_a), &(pack_b, index_b, score_b)| {
            let left = &self.index.packs[pack_a].columns;
            let right = &self.index.packs[pack_b].columns;
            let order = if sort_by == "relevance" {
                score_a.cmp(&score_b)
            } else {
                left.compare(index_a, right, index_b, sort_by)
            };
            let venue_tie = || left.venue_id(index_a).cmp(&right.venue_id(index_b));
            let id_tie = || left.id(index_a).cmp(&right.id(index_b));
            let tie = if sort_by == "relevance" {
                right
                    .year(index_b)
                    .cmp(&left.year(index_a))
                    .then_with(venue_tie)
                    .then_with(id_tie)
            } else if sort_by == "year" && descending {
                venue_tie()
                    .then_with(|| left.section_id(index_a).cmp(&right.section_id(index_b)))
                    .then_with(id_tie)
            } else {
                venue_tie().then_with(id_tie)
            };
            if descending {
                order.reverse().then(tie)
            } else {
                order.then(tie)
            }
        });
        let offset = options.offset.min(total);
        let limit = options.limit.unwrap_or(total).min(total - offset);
        let page = &matched[offset..offset + limit];
        SearchResult {
            total,
            ids: page
                .iter()
                .map(|&(pack, pos, _)| self.index.packs[pack].columns.id(pos))
                .collect(),
            dois: if options.ids_only {
                Vec::new()
            } else {
                page.iter()
                    .map(|&(pack, pos, _)| self.index.packs[pack].columns.doi(pos).into())
                    .collect()
            },
            facets,
            analytics,
        }
    }

    pub fn related(&self, key: &str, limit: usize, packs: Option<&[String]>) -> Vec<RelatedMatch> {
        let Some(source) = self.get_paper(key) else {
            return Vec::new();
        };
        if source.authors.len() < 2 {
            return Vec::new();
        }
        let common = self.index.rules["relatedStopWords"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect::<HashSet<_>>();
        let terms = |title: &str| {
            let title = normalize(&text::plain_title(title), true);
            let mut seen = HashSet::new();
            title
                .split(|ch: char| !ch.is_ascii_lowercase())
                .filter(|word| word.len() >= 3 && !common.contains(word) && seen.insert(*word))
                .map(str::to_owned)
                .collect::<Vec<_>>()
        };
        let source_authors = source
            .authors
            .iter()
            .map(String::as_str)
            .collect::<HashSet<_>>();
        let source_words = terms(&source.title);
        let rows = self
            .index
            .packs
            .iter()
            .filter(|pack| packs.is_none_or(|active| active.contains(&pack.id)))
            .flat_map(|pack| (0..pack.columns.len()).map(|pos| pack.row(pos)));
        let mut candidates = rows
            .filter(|paper| paper.id != source.id)
            .filter(|paper| paper.is_technical)
            .filter_map(|paper| {
                let shared = paper
                    .authors
                    .iter()
                    .filter(|author| source_authors.contains(author))
                    .collect::<Vec<_>>();
                if shared.len() < 2 {
                    return None;
                }
                let overlap = terms(paper.title())
                    .into_iter()
                    .filter(|word| source_words.contains(word))
                    .collect::<Vec<_>>();
                if overlap.len() < 2 {
                    return None;
                }
                let cross = is_journal(&paper.venue, &self.index.venue_meta)
                    != is_journal(&source.venue, &self.index.venue_meta);
                Some((overlap, cross, shared, paper))
            })
            .collect::<Vec<_>>();
        candidates.sort_by(|a, b| {
            b.0.len()
                .cmp(&a.0.len())
                .then(b.1.cmp(&a.1))
                .then(b.2.len().cmp(&a.2.len()))
                .then(b.3.year.cmp(&a.3.year))
                .then_with(|| {
                    a.3.doi
                        .to_ascii_lowercase()
                        .cmp(&b.3.doi.to_ascii_lowercase())
                })
        });
        candidates
            .into_iter()
            .take(limit)
            .map(|(overlap, cross, shared, paper)| RelatedMatch {
                paper: paper.to_paper(&self.index.related),
                shared: shared.into_iter().map(str::to_owned).collect(),
                overlap,
                cross,
            })
            .collect()
    }

    pub fn loaded_rows(&self) -> usize {
        self.index.packs.iter().map(|pack| pack.columns.len()).sum()
    }
    pub fn postings_tokens(&self) -> usize {
        self.index
            .packs
            .iter()
            .map(|pack| pack.postings.len())
            .sum()
    }
}

fn candidate_rows(pack: &PackIndex, terms: &[Vec<query::Candidate>]) -> Vec<u32> {
    let mut groups = terms
        .iter()
        .map(|alternatives| {
            let postings = alternatives
                .iter()
                .flat_map(|term| pack.postings.matching(term))
                .collect::<Vec<_>>();
            (
                postings.iter().map(|ids| ids.len()).sum::<usize>(),
                postings,
            )
        })
        .collect::<Vec<_>>();
    groups.sort_by_key(|(size, _)| *size);
    let mut lists = groups.into_iter().map(|(_, lists)| lists);
    let mut rows: Vec<_> = lists
        .next()
        .unwrap_or_default()
        .into_iter()
        .flat_map(storage::posting_rows)
        .collect();
    rows.sort_unstable();
    rows.dedup();
    let mut seen = vec![false; pack.columns.len()];
    for postings in lists {
        if rows.is_empty() {
            break;
        }
        for id in postings.into_iter().flat_map(storage::posting_rows) {
            seen[id as usize] = true;
        }
        rows.retain(|&id| seen[id as usize]);
        seen.fill(false);
    }
    rows
}

fn increment(counts: &mut BTreeMap<String, usize>, key: &str) {
    if let Some(count) = counts.get_mut(key) {
        *count += 1;
    } else {
        counts.insert(key.into(), 1);
    }
}

fn sort_text(text: &str) -> &str {
    if text.is_empty() { "\u{ffff}" } else { text }
}

fn ascii_tokens(value: &str) -> Vec<String> {
    let mut result = Vec::new();
    let mut current = String::new();
    for ch in value.chars() {
        if ch.is_ascii_alphanumeric() {
            current.push(ch.to_ascii_lowercase());
        } else if !current.is_empty() {
            result.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        result.push(current);
    }
    result
}

fn record_scope(paper: &Row, scope: &str) -> bool {
    match scope {
        "published" => paper.section != "agenda",
        "agenda" => paper.section == "agenda",
        _ => true,
    }
}

fn match_tags(values: Strings, selected: &[String], and: bool) -> bool {
    if selected.is_empty() {
        return true;
    }
    if and {
        selected.iter().all(|wanted| values.contains(wanted))
    } else {
        values
            .iter()
            .any(|value| selected.iter().any(|item| item == value))
    }
}

fn paper_slug(value: &str) -> String {
    let mut slug = String::new();
    let mut separator = false;
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-') {
            slug.push(char::from(byte.to_ascii_lowercase()));
            separator = false;
        } else if !separator {
            slug.push('-');
            separator = true;
        }
    }
    slug
}

fn is_journal(venue: &str, meta: &[Value]) -> bool {
    meta.iter()
        .find(|item| item["code"].as_str() == Some(venue))
        .and_then(|item| item["group"].as_str())
        .is_some_and(|group| group == "journal")
}

fn normalize_identifier(input: &str) -> String {
    let mut value = input.trim().to_lowercase();
    if let Some(index) = value.find("/p/") {
        value = value[index + 1..].to_owned();
    }
    if let Some((_, paper)) = value.split_once("#paper=") {
        value = percent_decode(paper);
    }
    if let Some((_, paper)) = value.split_once("paper=") {
        value = percent_decode(paper);
    }
    value = value
        .replace("https://doi.org/", "")
        .replace("http://doi.org/", "")
        .replace("https://dx.doi.org/", "")
        .replace("%2f", "/");
    if value.starts_with("p/") {
        if let Some(slug) = value
            .rsplit('/')
            .next()
            .and_then(|part| part.strip_suffix(".html"))
        {
            value = slug.to_owned();
        }
    }
    if let Some(rest) = value.strip_prefix("10.") {
        if let Some((registrant, suffix)) = rest.split_once('-') {
            if (4..=9).contains(&registrant.len())
                && registrant.bytes().all(|byte| byte.is_ascii_digit())
            {
                value = format!("10.{registrant}/{suffix}");
            }
        }
    }
    value
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[index + 1..index + 3]) {
                if let Ok(byte) = u8::from_str_radix(hex, 16) {
                    decoded.push(byte);
                    index += 3;
                    continue;
                }
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sampling_rates_share_the_same_title_sort_key() {
        assert_eq!(normalize("1 GSps to 250 MSps", true), "1gs/s to 250ms/s");
        assert_eq!(normalize("1GSps to 250MSps", true), "1gs/s to 250ms/s");
    }

    #[test]
    fn boolean_query_parser_matches_expected_logic() {
        let p = Paper {
            title: "SAR ADC with low power".into(),
            year: 2025,
            ..Paper::default()
        };
        let rules = serde_json::json!({"fieldAliases":{"title":"title","t":"title"}});
        let (columns, _) = storage::compile(&[p]);
        let paper = columns.row("ic", 0);
        let fields = columns.text(0);
        assert!(
            Parsed::new("(SAR OR PLL) 2025 NOT DRAM", false, "all", &rules, &[]).matches(
                &paper,
                &fields,
                "all",
                &rules,
                &[]
            )
        );
        assert!(
            !Parsed::new("SAR AND NOT 2025", false, "all", &rules, &[]).matches(
                &paper,
                &fields,
                "all",
                &rules,
                &[]
            )
        );
        assert!(
            Parsed::new("title:\"low power\"", false, "all", &rules, &[]).matches(
                &paper,
                &fields,
                "all",
                &rules,
                &[]
            )
        );
    }
    #[test]
    fn index_round_trip_preserves_binary_envelope() {
        let index = IndexFile {
            format: INDEX_FORMAT,
            ..IndexFile::default()
        };
        let bytes = index.encode().unwrap();
        assert_eq!(IndexFile::decode(&bytes).unwrap().format, INDEX_FORMAT);
    }
}
