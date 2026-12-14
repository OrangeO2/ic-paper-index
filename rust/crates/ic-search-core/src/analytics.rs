use crate::{IndexFile, storage::Row};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

const START_YEAR: usize = 2000;
const YEARS: usize = 27;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AnalyticsOptions {
    pub include_agenda: bool,
    pub summary_only: bool,
}

#[derive(Default)]
struct Bucket<'a> {
    total: usize,
    by_venue: BTreeMap<&'a str, usize>,
    by_year: [usize; YEARS],
}

impl<'a> Bucket<'a> {
    fn add(&mut self, row: &Row<'a>, track_year: bool) {
        self.total += 1;
        *self.by_venue.entry(row.venue).or_default() += 1;
        if track_year {
            self.by_year[usize::from(row.year) - START_YEAR] += 1;
        }
    }
}

pub(super) struct Analytics<'a> {
    index: &'a IndexFile,
    options: &'a AnalyticsOptions,
    total: usize,
    excluded_agenda: usize,
    tutorials: usize,
    early_access: usize,
    by_year: [usize; YEARS],
    by_venue: BTreeMap<&'a str, [usize; YEARS]>,
    topics: Vec<Bucket<'a>>,
    affiliations: BTreeMap<&'a str, Bucket<'a>>,
    authors: BTreeMap<&'a str, Bucket<'a>>,
    subtags: BTreeMap<&'a str, Bucket<'a>>,
    processes: BTreeMap<&'a str, Bucket<'a>>,
    excluded_affiliations: HashSet<&'a str>,
    excluded_authors: HashSet<&'a str>,
}

impl<'a> Analytics<'a> {
    pub fn new(index: &'a IndexFile, options: &'a AnalyticsOptions) -> Self {
        let exclusions = |key| {
            index.rules["analytics"][key]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect()
        };
        Self {
            index,
            options,
            total: 0,
            excluded_agenda: 0,
            tutorials: 0,
            early_access: 0,
            by_year: [0; YEARS],
            by_venue: index
                .venue_meta
                .iter()
                .filter_map(|venue| venue["code"].as_str())
                .map(|code| (code, [0; YEARS]))
                .collect(),
            topics: index.catalog["topics"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|_| Bucket::default())
                .collect(),
            affiliations: BTreeMap::new(),
            authors: BTreeMap::new(),
            subtags: BTreeMap::new(),
            processes: BTreeMap::new(),
            excluded_affiliations: exclusions("excludedAffiliations"),
            excluded_authors: exclusions("excludedAuthors"),
        }
    }

    pub fn add(&mut self, row: &Row<'a>) {
        if row.section == "agenda" && !self.options.include_agenda {
            self.excluded_agenda += 1;
            return;
        }
        let Some(year) = usize::from(row.year)
            .checked_sub(START_YEAR)
            .filter(|year| *year < YEARS)
        else {
            return;
        };
        self.total += 1;
        self.tutorials += usize::from(row.section_id == 1);
        self.early_access += usize::from(row.early_access);
        self.by_year[year] += 1;
        self.by_venue.entry(row.venue).or_default()[year] += 1;
        if let Some(topic) = self.topics.get_mut(row.topic_id as usize) {
            topic.add(row, true);
        }
        if !self.excluded_affiliations.contains(row.norm_affiliation) {
            self.affiliations
                .entry(row.norm_affiliation)
                .or_default()
                .add(row, false);
        }
        for tag in row.subtags.iter() {
            self.subtags.entry(tag).or_default().add(row, false);
        }
        for proc in row.processes.iter() {
            self.processes.entry(proc).or_default().add(row, false);
        }
        if !self.options.summary_only && row.is_technical {
            let authors = row.authors.iter().collect::<HashSet<_>>();
            for name in authors.difference(&self.excluded_authors) {
                self.authors.entry(name).or_default().add(row, false);
            }
        }
    }

    pub fn finish(self) -> Value {
        let labels = self.index.catalog["topics"].as_array();
        let definitions = &self.index.rules["analytics"];
        let order = definitions["topicOrder"].as_array();
        let mut topics = self
            .topics
            .into_iter()
            .enumerate()
            .map(|(id, counts)| {
                let name = labels.and_then(|labels| labels[id].as_str()).unwrap_or("");
                let short = definitions["topicMeta"][name]["short"]
                    .as_str()
                    .unwrap_or(name);
                let sort_index = order
                    .and_then(|order| order.iter().position(|label| label.as_str() == Some(name)))
                    .unwrap_or(usize::MAX);
                (
                    counts.total,
                    sort_index,
                    id,
                    json!({"id": id, "name": name, "short": short,
                "total": counts.total, "byVenue": counts.by_venue, "byYear": counts.by_year}),
                )
            })
            .collect::<Vec<_>>();
        topics.sort_by_key(|(total, order, id, _)| (std::cmp::Reverse(*total), *order, *id));
        let by_venue = self
            .by_venue
            .iter()
            .map(|(&venue, counts)| (venue, counts.iter().sum::<usize>()))
            .collect::<BTreeMap<_, _>>();
        json!({
            "total": self.total, "excludedAgenda": self.excluded_agenda,
            "years": (START_YEAR..START_YEAR + YEARS).collect::<Vec<_>>(),
            "byVenue": by_venue, "byVenueYear": self.by_venue, "totalByYear": self.by_year,
            "recent3Count": self.by_year[YEARS - 3..].iter().sum::<usize>(),
            "tutorialCount": self.tutorials, "eaCount": self.early_access,
            "topics": topics.into_iter().map(|(_, _, _, topic)| topic).collect::<Vec<_>>(),
            "topNormAffs": rank(self.affiliations, 40), "topAuthors": rank(self.authors, 40),
            "topSubtags": rank(self.subtags, usize::MAX), "topProcs": rank(self.processes, usize::MAX),
        })
    }
}

fn rank(buckets: BTreeMap<&str, Bucket<'_>>, limit: usize) -> Vec<Value> {
    let mut ranked = buckets.into_iter().collect::<Vec<_>>();
    ranked.sort_by(|(name_a, a), (name_b, b)| b.total.cmp(&a.total).then(name_a.cmp(name_b)));
    ranked.into_iter().take(limit).map(|(name, bucket)| {
        json!({"name": name, "total": bucket.total, "byVenue": bucket.by_venue})
    }).collect()
}
