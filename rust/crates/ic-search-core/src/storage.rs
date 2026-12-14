use crate::query::{Candidate, Fields, Text};
use crate::{INDEX_FORMAT, IndexError, IndexFile, PackIndex, Paper};
use std::collections::{BTreeMap, HashMap};
use std::{fmt, ops::Deref, sync::Arc};

const MAGIC: &[u8] = b"ICIDX004";

impl Deref for Bytes {
    type Target = [u8];

    fn deref(&self) -> &[u8] {
        self.source.as_ref().map_or(&[], |source| {
            &source.as_ref().as_ref()[self.start..self.end]
        })
    }
}

#[derive(Clone, Default)]
struct Bytes {
    source: Option<Arc<dyn AsRef<[u8]> + Send + Sync>>,
    start: usize,
    end: usize,
}

impl Bytes {
    fn new(source: impl AsRef<[u8]> + Send + Sync + 'static) -> Self {
        let end = source.as_ref().len();
        Self {
            source: Some(Arc::new(source)),
            start: 0,
            end,
        }
    }
}

impl fmt::Debug for Bytes {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Bytes")
            .field("len", &self.len())
            .finish()
    }
}

// Each pack contains a string pool, one column per property, then delta-coded
// posting lists. Lists of authors and tags are stored as spans of string IDs.
macro_rules! string_columns {
    ($column:ident) => {
        $column!(doi);
        $column!(venue);
        $column!(section);
        $column!(vol_type);
        $column!(doc_type);
        $column!(pages);
        $column!(volume);
        $column!(issue);
        $column!(publication_number);
        $column!(is_number);
        $column!(publication_date);
        $column!(title);
        $column!(affiliation);
        $column!(norm_affiliation);
        $column!(topic);
        $column!(arnumber);
        $column!(publication_id);
        $column!(related_alias);
        $column!(agenda_slot);
    };
}

macro_rules! integer_columns {
    ($column:ident) => {
        $column!(id, u32);
        $column!(year, u16);
        $column!(venue_id, u16);
        $column!(topic_id, u16);
        $column!(section_id, u16);
        $column!(page_count, u16);
    };
}

macro_rules! list_columns {
    ($column:ident) => {
        $column!(authors);
        $column!(subtags);
        $column!(processes);
    };
}

macro_rules! text_columns {
    ($column:ident) => {
        $column!(title, title_norm);
        $column!(authors, authors_norm);
        $column!(aff, aff_norm);
        $column!(raw_aff, raw_aff_norm);
        $column!(doi, doi_norm);
        $column!(topic, topic_norm);
        $column!(subtags, subtags_norm);
        $column!(procs, procs_norm);
        $column!(tags, tags_norm);
    };
}

macro_rules! declare_columns {
    ($($name:ident),*) => {
        #[derive(Clone, Debug, Default)]
        pub(super) struct Columns {
            strings: Bytes,
            offsets: Packed,
            $($name: Packed,)*
            authors: Lists,
            subtags: Lists,
            processes: Lists,
            flags: Bytes,
            doi_order: Packed,
            ieee_order: Packed,
        }
    };
}

declare_columns!(
    id,
    year,
    venue_id,
    topic_id,
    section_id,
    page_count,
    doi,
    venue,
    section,
    vol_type,
    doc_type,
    pages,
    volume,
    issue,
    publication_number,
    is_number,
    publication_date,
    title,
    affiliation,
    norm_affiliation,
    topic,
    arnumber,
    publication_id,
    related_alias,
    agenda_slot,
    title_norm,
    authors_norm,
    aff_norm,
    raw_aff_norm,
    doi_norm,
    topic_norm,
    subtags_norm,
    procs_norm,
    tags_norm
);

#[derive(Clone, Debug, Default)]
struct Packed {
    width: usize,
    bytes: Bytes,
}

impl Packed {
    fn get(&self, index: usize) -> u32 {
        let start = index * self.width;
        let mut bytes = [0; 4];
        bytes[..self.width].copy_from_slice(&self.bytes[start..start + self.width]);
        u32::from_le_bytes(bytes)
    }

    fn len(&self) -> usize {
        self.bytes.len() / self.width.max(1)
    }
}

#[derive(Clone, Debug, Default)]
struct Lists {
    offsets: Packed,
    ids: Packed,
}

#[derive(Clone, Copy)]
pub(super) struct Strings<'a> {
    columns: &'a Columns,
    ids: &'a Packed,
    start: usize,
    end: usize,
}

impl<'a> Strings<'a> {
    pub fn iter(self) -> impl Iterator<Item = &'a str> {
        (self.start..self.end).map(move |i| self.columns.string(self.ids.get(i)))
    }
    pub fn contains(self, key: &str) -> bool {
        self.iter().any(|value| value == key)
    }
    pub fn join(self, sep: &str) -> String {
        self.iter().collect::<Vec<_>>().join(sep)
    }
}

pub(super) struct Row<'a> {
    columns: &'a Columns,
    position: usize,
    pub id: u32,
    pub doi: &'a str,
    pub venue: &'a str,
    pub pack: &'a str,
    pub year: u16,
    pub venue_id: u16,
    pub topic_id: u16,
    pub section_id: u16,
    pub section: &'a str,
    pub vol_type: &'a str,
    pub doc_type: &'a str,
    pub early_access: bool,
    pub authors: Strings<'a>,
    pub norm_affiliation: &'a str,
    pub topic: &'a str,
    pub subtags: Strings<'a>,
    pub processes: Strings<'a>,
    pub arnumber: &'a str,
    pub related_alias: &'a str,
    pub agenda_slot: &'a str,
    pub is_technical: bool,
}

impl Row<'_> {
    pub fn title(&self) -> &str {
        self.columns.string(self.columns.title.get(self.position))
    }
    pub fn affiliation(&self) -> &str {
        self.columns
            .string(self.columns.affiliation.get(self.position))
    }

    pub fn to_paper(&self, related: &serde_json::Value) -> Paper {
        let mut paper = Paper {
            pack: self.pack.into(),
            early_access: self.early_access,
            is_technical: self.is_technical,
            related: related.get(self.doi).cloned().unwrap_or_default(),
            ..Paper::default()
        };
        macro_rules! strings {
            ($name:ident) => {
                paper.$name = self
                    .columns
                    .string(self.columns.$name.get(self.position))
                    .into();
            };
        }
        macro_rules! integers {
            ($name:ident, $ty:ty) => {
                paper.$name = self.columns.$name.get(self.position) as $ty;
            };
        }
        macro_rules! lists {
            ($name:ident) => {
                paper.$name = self.$name.iter().map(str::to_owned).collect();
            };
        }
        string_columns!(strings);
        integer_columns!(integers);
        list_columns!(lists);
        paper
    }
}

impl Columns {
    pub fn len(&self) -> usize {
        self.flags.len()
    }
    pub fn id(&self, index: usize) -> u32 {
        self.id.get(index)
    }
    pub fn doi(&self, index: usize) -> &str {
        self.string(self.doi.get(index))
    }

    fn string(&self, index: u32) -> &str {
        let index = index as usize;
        std::str::from_utf8(
            &self.strings[self.offsets.get(index) as usize..self.offsets.get(index + 1) as usize],
        )
        .expect("index string must be UTF-8")
    }

    fn list<'a>(&'a self, list: &'a Lists, row: usize) -> Strings<'a> {
        Strings {
            columns: self,
            ids: &list.ids,
            start: list.offsets.get(row) as usize,
            end: list.offsets.get(row + 1) as usize,
        }
    }

    pub fn row<'a>(&'a self, pack: &'a str, i: usize) -> Row<'a> {
        let string = |column: &Packed| self.string(column.get(i));
        Row {
            columns: self,
            position: i,
            id: self.id(i),
            doi: string(&self.doi),
            venue: string(&self.venue),
            pack,
            year: self.year.get(i) as u16,
            venue_id: self.venue_id.get(i) as u16,
            topic_id: self.topic_id.get(i) as u16,
            section_id: self.section_id.get(i) as u16,
            section: string(&self.section),
            vol_type: string(&self.vol_type),
            doc_type: string(&self.doc_type),
            early_access: self.flags[i] & 1 != 0,
            is_technical: self.flags[i] & 2 != 0,
            authors: self.list(&self.authors, i),
            norm_affiliation: string(&self.norm_affiliation),
            topic: string(&self.topic),
            subtags: self.list(&self.subtags, i),
            processes: self.list(&self.processes, i),
            arnumber: string(&self.arnumber),
            related_alias: string(&self.related_alias),
            agenda_slot: string(&self.agenda_slot),
        }
    }

    pub fn year(&self, i: usize) -> u32 {
        self.year.get(i)
    }
    pub fn venue_id(&self, i: usize) -> u32 {
        self.venue_id.get(i)
    }
    pub fn section_id(&self, i: usize) -> u32 {
        self.section_id.get(i)
    }

    pub fn compare(&self, i: usize, other: &Self, j: usize, key: &str) -> std::cmp::Ordering {
        match key {
            "year" => self.year(i).cmp(&other.year(j)),
            "venue" => self
                .string(self.venue.get(i))
                .cmp(other.string(other.venue.get(j))),
            "title" => self
                .string(self.title_norm.get(i))
                .cmp(other.string(other.title_norm.get(j))),
            "authors" => crate::sort_text(self.string(self.authors_norm.get(i)))
                .cmp(crate::sort_text(other.string(other.authors_norm.get(j)))),
            "aff" => crate::sort_text(self.string(self.aff_norm.get(i)))
                .cmp(crate::sort_text(other.string(other.aff_norm.get(j)))),
            "pages" => self.page_count.get(i).cmp(&other.page_count.get(j)),
            "topic" => self.topic_id.get(i).cmp(&other.topic_id.get(j)),
            _ => self.year(i).cmp(&other.year(j)),
        }
    }

    pub fn text(&self, i: usize) -> Text<'_> {
        let string = |column: &Packed| self.string(column.get(i));
        Text {
            title: string(&self.title_norm),
            authors: string(&self.authors_norm),
            aff: string(&self.aff_norm),
            raw_aff: string(&self.raw_aff_norm),
            doi: string(&self.doi_norm),
            topic: string(&self.topic_norm),
            subtags: string(&self.subtags_norm),
            procs: string(&self.procs_norm),
            tags: string(&self.tags_norm),
        }
    }

    pub fn lookup(&self, key: &str, ieee: bool) -> Option<usize> {
        let (order, column) = if ieee {
            (&self.ieee_order, &self.arnumber)
        } else {
            (&self.doi_order, &self.doi_norm)
        };
        let mut lo = 0;
        let mut hi = order.len();
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let pos = order.get(mid) as usize;
            match self.string(column.get(pos)).cmp(key) {
                std::cmp::Ordering::Less => lo = mid + 1,
                std::cmp::Ordering::Greater => hi = mid,
                std::cmp::Ordering::Equal => return Some(pos),
            }
        }
        None
    }
}

pub(super) fn encode(index: &IndexFile, packs: &[PackIndex]) -> Result<Vec<u8>, IndexError> {
    let mut output = MAGIC.to_vec();
    put(
        &mut output,
        &serde_json::to_vec(&(
            &index.manifest_hash,
            &index.rules,
            &index.venue_meta,
            &index.manifest_meta,
            &index.related,
            &index.catalog,
        ))?,
    );
    varint(&mut output, packs.len() as u32);
    for pack in packs {
        put(&mut output, pack.id.as_bytes());
        varint(&mut output, pack.count);
        let (columns, postings) = compile(&pack.papers);
        write_columns(&mut output, &columns, &postings);
    }
    Ok(output)
}

pub(super) fn compile(papers: &[Paper]) -> (Columns, Postings) {
    let mut pool = String::new();
    let mut offsets = vec![0];
    let mut interned = HashMap::new();
    let mut intern = |text: &str| {
        if let Some(&id) = interned.get(text) {
            return id;
        }
        pool.push_str(text);
        let id = offsets.len() as u32 - 1;
        offsets.push(pool.len() as u32);
        interned.insert(text.to_owned(), id);
        id
    };
    let mut columns = Columns::default();
    let mut papers = papers.iter().collect::<Vec<_>>();
    papers.sort_unstable_by_key(|paper| paper.id);
    let search = papers
        .iter()
        .map(|paper| Fields::new(paper))
        .collect::<Vec<_>>();
    macro_rules! strings {
        ($field:ident) => {
            columns.$field = packed(papers.iter().map(|p| intern(&p.$field)));
        };
    }
    macro_rules! integers {
        ($field:ident, $ty:ty) => {
            columns.$field = packed(papers.iter().map(|p| p.$field as u32));
        };
    }
    macro_rules! lists {
        ($field:ident) => {
            let mut ids = Vec::new();
            let spans = std::iter::once(0).chain(papers.iter().map(|paper| {
                ids.extend(paper.$field.iter().map(|value| intern(value)));
                ids.len() as u32
            }));
            let offsets = packed(spans);
            columns.$field = Lists {
                offsets,
                ids: packed(ids.into_iter()),
            };
        };
    }
    macro_rules! texts {
        ($source:ident, $field:ident) => {
            columns.$field = packed(search.iter().map(|text| intern(&text.$source)));
        };
    }
    integer_columns!(integers);
    string_columns!(strings);
    list_columns!(lists);
    text_columns!(texts);
    columns.flags = Bytes::new(
        papers
            .iter()
            .map(|p| u8::from(p.early_access) | (u8::from(p.is_technical) << 1))
            .collect::<Vec<_>>(),
    );
    let mut doi_order: Vec<usize> = (0..papers.len()).collect();
    doi_order.sort_unstable_by(|&a, &b| search[a].doi.cmp(&search[b].doi));
    columns.doi_order = packed(doi_order.into_iter().map(|pos| pos as u32));
    let mut ieee_order: Vec<usize> = (0..papers.len())
        .filter(|&i| !papers[i].arnumber.is_empty())
        .collect();
    ieee_order
        .sort_unstable_by(|&a, &b| papers[a].arnumber.cmp(&papers[b].arnumber).then(b.cmp(&a)));
    columns.ieee_order = packed(ieee_order.into_iter().map(|pos| pos as u32));
    columns.strings = Bytes::new(pool.into_bytes());
    columns.offsets = packed(offsets.into_iter());
    let mut postings: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    for (row, (paper, fields)) in papers.iter().zip(&search).enumerate() {
        for token in fields
            .token_sources(paper)
            .into_iter()
            .flat_map(crate::ascii_tokens)
        {
            let values = postings.entry(token).or_default();
            if values.last().copied() != Some(row as u32) {
                values.push(row as u32);
            }
        }
    }
    (columns, Postings::new(postings))
}

fn packed(values: impl Iterator<Item = u32>) -> Packed {
    let values = values.collect::<Vec<_>>();
    let max = values.iter().copied().max().unwrap_or(0);
    let width = ((32 - max.leading_zeros()) as usize).div_ceil(8).max(1);
    let mut bytes = Vec::with_capacity(width * values.len());
    for value in values {
        bytes.extend_from_slice(&value.to_le_bytes()[..width]);
    }
    Packed {
        width,
        bytes: Bytes::new(bytes),
    }
}

fn write_columns(output: &mut Vec<u8>, columns: &Columns, postings: &Postings) {
    put(output, &columns.strings);
    write_packed(output, &columns.offsets);
    macro_rules! strings {
        ($field:ident) => {
            write_packed(output, &columns.$field);
        };
    }
    macro_rules! integers {
        ($field:ident, $ty:ty) => {
            strings!($field);
        };
    }
    macro_rules! lists {
        ($field:ident) => {
            write_packed(output, &columns.$field.offsets);
            write_packed(output, &columns.$field.ids);
        };
    }
    macro_rules! texts {
        ($source:ident, $field:ident) => {
            strings!($field);
        };
    }
    integer_columns!(integers);
    string_columns!(strings);
    list_columns!(lists);
    text_columns!(texts);
    put(output, &columns.flags);
    write_packed(output, &columns.doi_order);
    write_packed(output, &columns.ieee_order);
    put(output, &postings.tokens);
    write_packed(output, &postings.token_offsets);
    put(output, &postings.deltas);
    write_packed(output, &postings.delta_offsets);
}

fn write_packed(output: &mut Vec<u8>, column: &Packed) {
    output.push(column.width as u8);
    put(output, &column.bytes);
}

pub(super) fn decode(
    bytes: impl AsRef<[u8]> + Send + Sync + 'static,
) -> Result<IndexFile, IndexError> {
    let bytes = Bytes::new(bytes);
    if !bytes.starts_with(MAGIC) {
        return Err(IndexError::Header);
    }
    let mut reader = Reader {
        bytes: &bytes,
        position: MAGIC.len(),
    };
    let (manifest_hash, rules, venue_meta, manifest_meta, related, catalog) =
        serde_json::from_slice(reader.blob()?)?;
    let count = reader.count()?;
    let mut packs = Vec::with_capacity(count);
    for _ in 0..count {
        let id = reader.string()?.to_owned();
        let count = reader.count()?;
        let strings = reader.view()?;
        let offsets = reader.packed()?;
        let mut columns = Columns {
            strings,
            offsets,
            ..Columns::default()
        };
        macro_rules! strings {
            ($field:ident) => {
                columns.$field = reader.packed()?;
                if columns.$field.len() != count {
                    return Err(IndexError::Data);
                }
            };
        }
        macro_rules! integers {
            ($field:ident, $ty:ty) => {
                strings!($field);
            };
        }
        macro_rules! lists {
            ($field:ident) => {
                columns.$field = Lists {
                    offsets: reader.packed()?,
                    ids: reader.packed()?,
                };
                if columns.$field.offsets.len() != count + 1 {
                    return Err(IndexError::Data);
                }
            };
        }
        macro_rules! texts {
            ($source:ident, $field:ident) => {
                strings!($field);
            };
        }
        integer_columns!(integers);
        string_columns!(strings);
        list_columns!(lists);
        text_columns!(texts);
        columns.flags = reader.view()?;
        columns.doi_order = reader.packed()?;
        columns.ieee_order = reader.packed()?;
        if columns.len() != count || columns.doi_order.len() != count {
            return Err(IndexError::Data);
        }
        let postings = Postings {
            tokens: reader.view()?,
            token_offsets: reader.packed()?,
            deltas: reader.view()?,
            delta_offsets: reader.packed()?,
        };
        packs.push(PackIndex {
            id,
            count: count as u32,
            papers: Vec::new(),
            postings,
            columns,
        });
    }
    if reader.position != bytes.len() {
        return Err(IndexError::Data);
    }
    Ok(IndexFile {
        format: INDEX_FORMAT,
        manifest_hash,
        rules,
        packs,
        venue_meta,
        manifest_meta,
        related,
        catalog,
    })
}

fn varint(output: &mut Vec<u8>, mut number: u32) {
    while number >= 128 {
        output.push((number as u8 & 127) | 128);
        number >>= 7;
    }
    output.push(number as u8);
}

fn put(output: &mut Vec<u8>, bytes: &[u8]) {
    varint(output, bytes.len() as u32);
    output.extend_from_slice(bytes);
}

#[derive(Clone, Debug, Default)]
pub(super) struct Postings {
    tokens: Bytes,
    token_offsets: Packed,
    deltas: Bytes,
    delta_offsets: Packed,
}

impl Postings {
    fn new(lists: BTreeMap<String, Vec<u32>>) -> Self {
        let mut tokens = Vec::new();
        let mut token_offsets = vec![0];
        let mut deltas = Vec::new();
        let mut delta_offsets = vec![0];
        for (token, ids) in lists {
            tokens.extend_from_slice(token.as_bytes());
            tokens.push(0);
            token_offsets.push(tokens.len() as u32);
            let mut last = 0;
            for id in ids {
                varint(&mut deltas, id - last);
                last = id;
            }
            delta_offsets.push(deltas.len() as u32);
        }
        Self {
            tokens: Bytes::new(tokens),
            token_offsets: packed(token_offsets.into_iter()),
            deltas: Bytes::new(deltas),
            delta_offsets: packed(delta_offsets.into_iter()),
        }
    }

    pub fn len(&self) -> usize {
        self.token_offsets.len().saturating_sub(1)
    }

    pub fn matching(&self, term: &Candidate) -> Vec<&[u8]> {
        match term {
            Candidate::Exact { token, plural } => {
                let mut lists = Vec::new();
                if let Some(list) = self.exact(token.as_bytes()) {
                    lists.push(list);
                }
                if *plural {
                    let plural = format!("{token}s");
                    if let Some(list) = self.exact(plural.as_bytes()) {
                        lists.push(list);
                    }
                }
                lists
            }
            Candidate::Contains(term) => {
                let finder = memchr::memmem::Finder::new(term);
                let mut last = self.len();
                finder
                    .find_iter(&self.tokens)
                    .filter_map(|offset| {
                        let index =
                            self.partition(|i| self.token_offsets.get(i + 1) as usize <= offset);
                        if last == index {
                            return None;
                        }
                        last = index;
                        Some(span(&self.deltas, &self.delta_offsets, index))
                    })
                    .collect()
            }
        }
    }

    fn exact(&self, key: &[u8]) -> Option<&[u8]> {
        let token = |i| {
            let bytes = span(&self.tokens, &self.token_offsets, i);
            &bytes[..bytes.len() - 1]
        };
        let index = self.partition(|i| token(i) < key);
        (index < self.len() && token(index) == key)
            .then(|| span(&self.deltas, &self.delta_offsets, index))
    }

    fn partition(&self, predicate: impl Fn(usize) -> bool) -> usize {
        let mut lo = 0;
        let mut hi = self.len();
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            if predicate(mid) {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        lo
    }
}

fn span<'a>(data: &'a [u8], offsets: &Packed, index: usize) -> &'a [u8] {
    &data[offsets.get(index) as usize..offsets.get(index + 1) as usize]
}

pub(super) fn posting_rows(mut bytes: &[u8]) -> impl Iterator<Item = u32> {
    let mut last = 0_u32;
    std::iter::from_fn(move || {
        if bytes.is_empty() {
            return None;
        }
        let delta = read_varint(|| {
            let (&byte, rest) = bytes.split_first().ok_or(IndexError::Data)?;
            bytes = rest;
            Ok(byte)
        })
        .ok()?;
        last = last.checked_add(delta)?;
        Some(last)
    })
}

struct Reader<'a> {
    bytes: &'a Bytes,
    position: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, size: usize) -> Result<&'a [u8], IndexError> {
        let end = self.position.checked_add(size).ok_or(IndexError::Data)?;
        let slice = self.bytes.get(self.position..end).ok_or(IndexError::Data)?;
        self.position = end;
        Ok(slice)
    }

    fn varint(&mut self) -> Result<u32, IndexError> {
        read_varint(|| Ok(self.take(1)?[0]))
    }

    fn count(&mut self) -> Result<usize, IndexError> {
        let count = self.varint()? as usize;
        if count > self.bytes.len() - self.position {
            return Err(IndexError::Data);
        }
        Ok(count)
    }

    fn blob(&mut self) -> Result<&'a [u8], IndexError> {
        let len = self.count()?;
        self.take(len)
    }

    fn string(&mut self) -> Result<&'a str, IndexError> {
        std::str::from_utf8(self.blob()?).map_err(|_| IndexError::Data)
    }

    fn packed(&mut self) -> Result<Packed, IndexError> {
        let width = usize::from(self.take(1)?[0]);
        let bytes = self.view()?;
        if !(1..=4).contains(&width) || bytes.len() % width != 0 {
            return Err(IndexError::Data);
        }
        Ok(Packed { width, bytes })
    }

    fn view(&mut self) -> Result<Bytes, IndexError> {
        let size = self.count()?;
        let start = self.position;
        self.take(size)?;
        Ok(Bytes {
            source: self.bytes.source.clone(),
            start,
            end: self.position,
        })
    }
}

fn read_varint(mut next: impl FnMut() -> Result<u8, IndexError>) -> Result<u32, IndexError> {
    let mut value = 0;
    for shift in (0..35).step_by(7) {
        let byte = next()?;
        if shift == 28 && byte > 15 {
            return Err(IndexError::Data);
        }
        value |= u32::from(byte & 127) << shift;
        if byte < 128 {
            return Ok(value);
        }
    }
    Err(IndexError::Data)
}
