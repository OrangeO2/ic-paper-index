use crate::text::{SI, UNITS, compound_pair, equivalent_rates, plain_title};
use crate::{Paper, fold, normalize, storage::Row};
use regex::{Regex, RegexBuilder, escape};
use serde_json::Value;
use std::{collections::HashSet, sync::LazyLock};

pub(crate) struct Fields {
    pub title: String,
    pub authors: String,
    pub aff: String,
    pub raw_aff: String,
    pub doi: String,
    pub topic: String,
    pub subtags: String,
    pub procs: String,
    pub tags: String,
}

pub(crate) struct Text<'a> {
    pub title: &'a str,
    pub authors: &'a str,
    pub aff: &'a str,
    pub raw_aff: &'a str,
    pub doi: &'a str,
    pub topic: &'a str,
    pub subtags: &'a str,
    pub procs: &'a str,
    pub tags: &'a str,
}

impl Fields {
    pub fn new(p: &Paper) -> Self {
        let title = normalize(&plain_title(&p.title), true);
        let authors = fold(&p.authors.join("; "));
        let aff = normalize(&p.norm_affiliation, false);
        let raw_aff = normalize(&p.affiliation, false);
        let topic = normalize(&p.topic, false);
        let subtags = p
            .subtags
            .iter()
            .map(|s| normalize(s, true))
            .collect::<Vec<_>>()
            .join("\n");
        let procs = p
            .processes
            .iter()
            .map(|s| normalize(s, true))
            .collect::<Vec<_>>()
            .join("\n");
        let tags = [&topic, &subtags, &procs]
            .into_iter()
            .filter(|s| !s.is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join("\n");
        Self {
            title,
            authors,
            aff,
            raw_aff,
            doi: p.doi.to_lowercase(),
            topic,
            subtags,
            procs,
            tags,
        }
    }

    pub fn token_sources<'a>(&'a self, p: &'a Paper) -> [&'a str; 9] {
        [
            &self.title,
            &self.authors,
            &self.aff,
            &self.raw_aff,
            &self.doi,
            &self.tags,
            &p.arnumber,
            &p.related_alias,
            &p.agenda_slot,
        ]
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Boundary {
    Any,
    Alnum,
    Letter,
    Number,
}

impl Boundary {
    fn blocks(self, b: u8) -> bool {
        match self {
            Self::Any => false,
            Self::Alnum => b.is_ascii_alphanumeric(),
            Self::Letter => b.is_ascii_alphabetic(),
            Self::Number => b.is_ascii_digit() || b == b'.',
        }
    }
}

struct Pattern {
    re: Regex,
    left: Boundary,
    right: Boundary,
}

impl Pattern {
    fn new(pattern: &str, left: Boundary, right: Boundary) -> Self {
        Self {
            re: Regex::new(pattern).unwrap(),
            left,
            right,
        }
    }

    fn matches(&self, hay: &str) -> bool {
        let mut start = 0;
        while let Some(found) = self.re.find_at(hay, start) {
            let before = found
                .start()
                .checked_sub(1)
                .and_then(|i| hay.as_bytes().get(i));
            let after = hay.as_bytes().get(found.end());
            if !before.is_some_and(|&b| self.left.blocks(b))
                && !after.is_some_and(|&b| self.right.blocks(b))
            {
                return true;
            }
            let Some(ch) = hay[found.start()..].chars().next() else {
                break;
            };
            start = found.start() + ch.len_utf8();
        }
        false
    }
}

enum Atom {
    Year(u16, u16),
    Venue(String),
    Text(Box<Term>),
}

struct Term {
    field: String,
    raw: String,
    norm: String,
    phrase: bool,
    wildcard: bool,
    doi: bool,
    ieee: bool,
    matcher: Option<Pattern>,
    word: Option<Pattern>,
}

impl Term {
    fn new(raw: &str, field: &str, phrase: bool, ieee: bool) -> Self {
        use Boundary::{Alnum, Any, Letter, Number};
        static RESOLUTION: LazyLock<Regex> =
            LazyLock::new(|| Regex::new(r"^[0-9]+(?:\.[0-9]+)?bit$").unwrap());
        static NUMBER_UNIT: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(&format!(r"^[0-9]+(?:\.[0-9]+)?(?:{UNITS}|w|v)$")).unwrap()
        });
        let doi = field == "doi" || doi_pattern().is_match(raw);
        let wildcard = !doi && !phrase && raw.len() > 1 && raw.ends_with('*');
        let raw = if wildcard {
            raw.trim_end_matches('*')
        } else {
            raw
        };
        let norm = if doi {
            raw.to_lowercase()
        } else {
            normalize(raw, !matches!(field, "authors" | "aff"))
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        };
        let ascii = !norm.is_empty() && norm.bytes().all(|b| b.is_ascii_alphanumeric());
        let literal = escape(&norm);
        let si = !phrase && SI.split(' ').any(|unit| unit == norm);
        let acronym = !phrase
            && !si
            && (1..=3).contains(&norm.len())
            && norm.bytes().all(|b| b.is_ascii_lowercase());
        let matcher = if doi {
            None
        } else if wildcard {
            norm.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
                .then(|| Pattern::new(&format!("{literal}[a-z0-9]*"), Alnum, Any))
        } else if field == "proc" {
            Some(Pattern::new(
                &format!(r"(?:^|\n| / ){literal}(?:$|\n| )"),
                Any,
                Any,
            ))
        } else if RESOLUTION.is_match(&norm) {
            Some(Pattern::new(&literal, Number, Alnum))
        } else if si {
            Some(Pattern::new(&literal, Letter, Letter))
        } else if acronym {
            let pattern = match norm.as_str() {
                "io" => "(?:ios?|i/o)".to_owned(),
                "gaa" => literal.clone(),
                _ => format!("{literal}s?"),
            };
            Some(Pattern::new(&pattern, Alnum, Alnum))
        } else if !phrase && NUMBER_UNIT.is_match(&norm) {
            Some(Pattern::new(&literal, Number, Letter))
        } else if phrase && (norm.contains(' ') || ascii) {
            Some(Pattern::new(
                &norm
                    .split(' ')
                    .map(escape)
                    .collect::<Vec<_>>()
                    .join(r"[\s-]+"),
                Alnum,
                Alnum,
            ))
        } else {
            None
        };
        let word = (matcher.is_none() && ascii && !doi && !wildcard)
            .then(|| Pattern::new(&format!("{literal}s?"), Alnum, Alnum));
        Self {
            field: field.into(),
            raw: raw.into(),
            norm,
            phrase,
            wildcard,
            doi,
            ieee,
            matcher,
            word,
        }
    }

    fn matches(&self, hay: &str) -> bool {
        !hay.is_empty()
            && self
                .matcher
                .as_ref()
                .map_or_else(|| hay.contains(&self.norm), |pattern| pattern.matches(hay))
    }

    fn matches_row(&self, p: &Row, f: &Text, scope: &str) -> bool {
        let target = if self.field.is_empty() {
            scope
        } else {
            &self.field
        };
        match target {
            "title" => self.matches(&f.title),
            "authors" => self.matches(&f.authors),
            "aff" => self.matches(&f.aff) || self.matches(&f.raw_aff),
            "doi" if self.ieee => p.arnumber == self.norm,
            "doi" => {
                f.doi.contains(&self.norm)
                    || p.related_alias == self.norm
                    || p.arnumber == self.norm
            }
            "topic" => self.matches(&f.topic),
            "tag" => self.matches(&f.subtags),
            "proc" => self.matches(&f.procs),
            _ => {
                self.matches(&f.title)
                    || self.matches(&f.authors)
                    || self.matches(&f.aff)
                    || self.matches(&f.raw_aff)
                    || self.matches(&f.doi)
                    || p.arnumber == self.raw
                    || p.related_alias.eq_ignore_ascii_case(&self.raw)
                    || (p.section == "agenda"
                        && p.agenda_slot
                            .split(' ')
                            .next()
                            .unwrap_or("")
                            .eq_ignore_ascii_case(&self.raw))
                    || self.matches(&f.tags)
            }
        }
    }
}

enum Expr {
    Atom(Atom),
    And(Vec<Expr>),
    Or(Vec<Expr>),
    Not(Box<Expr>),
}

impl Expr {
    fn matches(&self, p: &Row, f: &Text, scope: &str, rules: &Value, venue_meta: &[Value]) -> bool {
        match self {
            Self::And(xs) => xs.iter().all(|x| x.matches(p, f, scope, rules, venue_meta)),
            Self::Or(xs) => xs.iter().any(|x| x.matches(p, f, scope, rules, venue_meta)),
            Self::Not(x) => !x.matches(p, f, scope, rules, venue_meta),
            Self::Atom(Atom::Year(lo, hi)) => (*lo..=*hi).contains(&p.year),
            Self::Atom(Atom::Venue(key)) => {
                if let Some(alias) = rules["venueYearAliases"].get(key) {
                    let venue_matches = alias["venue"] == p.venue
                        || includes(&alias["venues"], &p.venue);
                    return venue_matches
                        && u64::from(p.year) >= alias["minYear"].as_u64().unwrap_or(0)
                        && u64::from(p.year) <= alias["maxYear"].as_u64().unwrap_or(9999);
                }
                p.venue.eq_ignore_ascii_case(key)
                    || includes(
                        venue_meta
                            .get(p.venue_id as usize)
                            .and_then(|meta| meta.get("aliases"))
                            .unwrap_or(&rules["venueAliases"][&p.venue]),
                        key,
                    )
            }
            Self::Atom(Atom::Text(term)) => term.matches_row(p, f, scope),
        }
    }

    fn positive<'a>(&'a self, negated: bool, terms: &mut Vec<&'a Term>) {
        match self {
            Self::And(xs) | Self::Or(xs) => xs.iter().for_each(|x| x.positive(negated, terms)),
            Self::Not(x) => x.positive(!negated, terms),
            Self::Atom(Atom::Text(t)) if !negated => terms.push(t),
            _ => (),
        }
    }
}

pub(crate) enum Candidate {
    Exact { token: String, plural: bool },
    Contains(String),
}

pub(crate) struct Parsed {
    expr: Option<Expr>,
    regex: Option<Regex>,
    phrase: Option<Pattern>,
    raw: String,
    invalid_regex: bool,
}

impl Parsed {
    pub fn new(raw: &str, regex: bool, scope: &str, rules: &Value, venue_meta: &[Value]) -> Self {
        let raw = raw.trim();
        let mut parser = Parser {
            tokens: tokenize(raw, rules),
            at: 0,
            scope,
            rules,
            venue_meta,
        };
        let expr = (!regex).then(|| parser.root()).flatten();
        let mut terms = Vec::new();
        if let Some(expr) = &expr {
            expr.positive(false, &mut terms);
        }
        let bare = terms
            .iter()
            .filter(|t| t.field.is_empty() && !t.wildcard && !t.doi)
            .collect::<Vec<_>>();
        let phrase = if bare.len() >= 2 {
            let words = bare
                .iter()
                .flat_map(|t| t.norm.split(' '))
                .map(escape)
                .collect::<Vec<_>>();
            (2..=8)
                .contains(&words.len())
                .then(|| Pattern::new(&words.join(r"[\s-]+"), Boundary::Alnum, Boundary::Alnum))
        } else {
            None
        };
        let regex_requested = regex && !raw.is_empty();
        let regex = regex_requested
            .then(|| {
                RegexBuilder::new(raw)
                    .case_insensitive(true)
                    .unicode(false)
                    .build()
                    .ok()
            })
            .flatten();
        Self {
            invalid_regex: regex_requested && regex.is_none(),
            expr,
            regex,
            phrase,
            raw: raw.to_lowercase(),
        }
    }

    pub fn matches(
        &self,
        p: &Row,
        f: &Text,
        scope: &str,
        rules: &Value,
        venue_meta: &[Value],
    ) -> bool {
        if self.invalid_regex {
            return false;
        }
        if let Some(re) = &self.regex {
            return match scope {
                "title" => re.is_match(p.title()),
                "authors" => re.is_match(&p.authors.join("; ")),
                "aff" => re.is_match(&format!("{}\n{}", p.norm_affiliation, p.affiliation())),
                "doi" => re.is_match(&p.doi),
                _ => re.is_match(&format!(
                    "{}\n{}\n{}\n{}\n{}\n{}\n{}\n{}",
                    p.title(),
                    p.authors.join("; "),
                    p.norm_affiliation,
                    p.affiliation(),
                    p.doi,
                    p.topic,
                    p.subtags.join("\n"),
                    p.processes.join("\n")
                )),
            };
        }
        self.expr
            .as_ref()
            .is_none_or(|expr| expr.matches(p, f, scope, rules, venue_meta))
    }

    pub fn scoring(&self) -> Scoring<'_> {
        let mut terms = Vec::new();
        if let Some(expr) = &self.expr {
            expr.positive(false, &mut terms);
        }
        let mut seen = HashSet::new();
        terms.retain(|t| seen.insert((&t.field, &t.norm, t.wildcard)));
        Scoring {
            terms,
            parsed: self,
        }
    }

    pub fn candidate_terms(&self) -> Option<Vec<Vec<Candidate>>> {
        fn collect(expr: &Expr) -> Vec<Vec<Candidate>> {
            match expr {
                Expr::And(items) => items.iter().flat_map(collect).collect(),
                Expr::Or(items) => {
                    let mut alternatives = Vec::new();
                    for item in items {
                        let Some(group) = collect(item).into_iter().next() else {
                            return Vec::new();
                        };
                        alternatives.extend(group);
                    }
                    vec![alternatives]
                }
                Expr::Atom(Atom::Text(term))
                    if term.field.is_empty() && !term.wildcard && !term.doi && !term.phrase =>
                {
                    let short = (1..=3).contains(&term.norm.len())
                        && term.norm.bytes().all(|byte| byte.is_ascii_lowercase())
                        && !SI.split(' ').any(|unit| unit == term.norm);
                    if short && term.norm != "io" {
                        vec![vec![Candidate::Exact {
                            token: term.norm.clone(),
                            plural: term.norm != "gaa",
                        }]]
                    } else {
                        // A literal component remains necessary when a rate
                        // such as 0.028THz is split into index tokens.
                        let literal = term
                            .norm
                            .split(|ch: char| !ch.is_ascii_alphanumeric())
                            .max_by_key(|part| part.len())
                            .unwrap_or_default();
                        if literal.len() >= 3
                            && (literal == term.norm
                                || term.raw.to_ascii_lowercase().contains(literal))
                        {
                            vec![vec![Candidate::Contains(literal.into())]]
                        } else {
                            Vec::new()
                        }
                    }
                }
                _ => Vec::new(),
            }
        }
        self.expr
            .as_ref()
            .map(collect)
            .filter(|terms| !terms.is_empty())
    }
}

pub(crate) struct Scoring<'a> {
    terms: Vec<&'a Term>,
    parsed: &'a Parsed,
}

impl Scoring<'_> {
    pub fn score(&self, p: &Row, f: &Text, scope: &str) -> i32 {
        let mut score = i32::from(p.year) - 2000;
        if let Some(re) = &self.parsed.regex {
            return score
                + 4 * if re.is_match(p.title()) {
                    60
                } else if re.is_match(&p.authors.join("; ")) || re.is_match(&p.norm_affiliation) {
                    32
                } else {
                    12
                };
        }
        let raw = &self.parsed.raw;
        if !f.doi.is_empty() && (f.doi == raw || raw.strip_prefix("doi:") == Some(f.doi)) {
            score += 800;
        }
        if self
            .parsed
            .phrase
            .as_ref()
            .is_some_and(|pat| pat.matches(&f.title))
        {
            score += 480;
        }
        let mut title_hits = 0;
        for t in &self.terms {
            if t.doi {
                score += if f.doi == t.norm {
                    800
                } else if f.doi.contains(&t.norm) {
                    440
                } else {
                    0
                };
                continue;
            }
            if t.matches(&f.title) && t.phrase {
                score += 480;
                title_hits += 1;
            } else if t
                .matcher
                .as_ref()
                .or(t.word.as_ref())
                .is_some_and(|pat| pat.matches(&f.title))
            {
                score += 180;
                title_hits += 1;
            } else if t.matches(&f.title) {
                score += 88;
                title_hits += 1;
            }
            if t.matches(&f.authors) {
                score += if t.field == "authors" || scope == "authors" {
                    224
                } else {
                    128
                };
            }
            let aff = t.field == "aff" || scope == "aff";
            if t.matches(&f.aff) {
                score += if aff { 224 } else { 128 };
            } else if t.matches(&f.raw_aff) {
                score += if aff { 112 } else { 40 };
            }
            if t.matches(&f.tags) {
                score += if matches!(t.field.as_str(), "tag" | "proc" | "topic") {
                    144
                } else {
                    72
                };
            }
        }
        if title_hits >= 2 && title_hits == self.terms.len() {
            score += 160;
        }
        score
    }
}

fn includes(list: &Value, value: &str) -> bool {
    list.as_array()
        .into_iter()
        .flatten()
        .any(|item| item.as_str() == Some(value))
}

fn doi_pattern() -> &'static Regex {
    static DOI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^10\.[0-9]{4,9}/").unwrap());
    &DOI
}

pub(crate) fn identifier(raw: &str) -> Option<(String, bool)> {
    static DOI_URL: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^(?:https?://)?(?:dx\.)?doi\.org/(10\.[0-9]{4,9}(?:/|%2f)[^?#\s]+)")
            .unwrap()
    });
    static IEEE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^(?:https?://)?ieeexplore\.ieee\.org/(?:(?:abstract/)?document/|stamp/stamp\.jsp\?(?:[^#]*&)?arnumber=)([0-9]+)(?:[/?&#]|$)").unwrap()
    });
    DOI_URL
        .captures(raw)
        .map(|c| {
            (
                c[1].replace("%2f", "/")
                    .replace("%2F", "/")
                    .trim_end_matches(['.', ',', '，', '。'])
                    .into(),
                false,
            )
        })
        .or_else(|| IEEE.captures(raw).map(|c| (c[1].to_owned(), true)))
}

fn years(raw: &str) -> Option<(u16, u16)> {
    static YEARS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?:(>=|<=|>|<))?([0-9]{4})(?:(?:-|\.\.)([0-9]{4}))?$").unwrap()
    });
    let name = fold(raw);
    let c = YEARS.captures(&name)?;
    let y: u16 = c[2].parse().ok()?;
    let end = c.get(3).and_then(|m| m.as_str().parse::<u16>().ok());
    match (c.get(1).map(|m| m.as_str()), end) {
        (None, None) => Some((y, y)),
        (None, Some(end)) => Some((y.min(end), y.max(end))),
        (Some(">="), None) => Some((y, 9999)),
        (Some(">"), None) => Some((y + 1, 9999)),
        (Some("<="), None) => Some((0, y)),
        (Some("<"), None) => Some((0, y.saturating_sub(1))),
        _ => None,
    }
}

#[derive(Clone)]
enum Token {
    Word(String, String, bool),
    Left,
    Right,
    And,
    Or,
    Not,
}

fn tokenize(raw: &str, rules: &Value) -> Vec<Token> {
    static UNIT: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(&format!(r"^(?:{UNITS}|bits?|b|v|w)$")).unwrap());
    static NUMBER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^[0-9]+(?:\.[0-9]+)?$").unwrap());
    let mut chars = raw.chars().peekable();
    let stop = |ch: char| ch.is_whitespace() || "()（）|\"“".contains(ch);
    let mut tokens = Vec::new();
    while let Some(ch) = chars.next() {
        match ch {
            c if c.is_whitespace() => continue,
            '(' | '（' => tokens.push(Token::Left),
            ')' | '）' => tokens.push(Token::Right),
            '|' => tokens.push(Token::Or),
            '-' | '−'
                if chars
                    .peek()
                    .is_some_and(|&next| !next.is_whitespace() && !"|)）".contains(next)) =>
            {
                tokens.push(Token::Not)
            }
            _ => {
                let mut word = String::new();
                let mut field = String::new();
                let mut phrase = false;
                let mut quote = matches!(ch, '"' | '“').then_some(ch);
                if quote.is_none() {
                    word.push(ch);
                    while chars.peek().is_some_and(|&c| !stop(c)) {
                        word.push(chars.next().unwrap());
                    }
                    if word.ends_with(':') && chars.peek().is_some_and(|&c| matches!(c, '"' | '“'))
                    {
                        quote = chars.next();
                        if let Some(name) =
                            rules["fieldAliases"][word[..word.len() - 1].to_lowercase()].as_str()
                        {
                            field = name.into();
                            word.clear();
                        }
                    }
                }
                if let Some(open) = quote {
                    phrase = true;
                    while let Some(c) = chars.next() {
                        if c == '"' || (open == '“' && c == '”') {
                            break;
                        }
                        if c == '\\' && chars.peek() == Some(&'"') {
                            word.push(chars.next().unwrap());
                        } else {
                            word.push(c);
                        }
                    }
                } else {
                    let operator = match word.as_str() {
                        "AND" => Some(Token::And),
                        "OR" => Some(Token::Or),
                        "NOT" => Some(Token::Not),
                        _ => None,
                    };
                    if let Some(operator) = operator {
                        tokens.push(operator);
                        continue;
                    }
                    if let Some((prefix, value)) = word.split_once(':')
                        && let Some(name) = rules["fieldAliases"][prefix.to_lowercase()].as_str()
                        && !value.is_empty()
                        && (name != "year" || years(value).is_some())
                    {
                        field = name.into();
                        word = value.into();
                    }
                }
                if !word.trim().is_empty() {
                    tokens.push(Token::Word(word.trim().into(), field, phrase));
                }
            }
        }
    }
    let mut tokens = tokens.into_iter().peekable();
    let mut joined = Vec::new();
    while let Some(token) = tokens.next() {
        if let Token::Word(raw, field, false) = &token
            && !matches!(field.as_str(), "doi" | "year" | "venue" | "authors")
            && let Some(Token::Word(next, next_field, false)) = tokens.peek()
            && next_field.is_empty()
        {
            if NUMBER.is_match(raw) && UNIT.is_match(&fold(next)) {
                joined.push(Token::Word(format!("{raw}{next}"), field.clone(), false));
                tokens.next();
                continue;
            }
            if compound_pair(&fold(raw), &fold(next)) {
                joined.push(Token::Word(format!("{raw}-{next}"), field.clone(), false));
                tokens.next();
                continue;
            }
        }
        joined.push(token);
    }
    joined
}

struct Parser<'a> {
    tokens: Vec<Token>,
    at: usize,
    scope: &'a str,
    rules: &'a Value,
    venue_meta: &'a [Value],
}

fn group(mut items: Vec<Expr>, join: impl FnOnce(Vec<Expr>) -> Expr) -> Option<Expr> {
    match items.len() {
        0 => None,
        1 => items.pop(),
        _ => Some(join(items)),
    }
}

impl Parser<'_> {
    fn root(&mut self) -> Option<Expr> {
        let mut items = Vec::new();
        while self.at < self.tokens.len() {
            if let Some(expr) = self.or() {
                items.push(expr);
            }
            if matches!(self.tokens.get(self.at), Some(Token::Right)) {
                self.at += 1;
            }
        }
        group(items, Expr::And)
    }

    fn or(&mut self) -> Option<Expr> {
        let mut items = Vec::new();
        loop {
            if let Some(expr) = self.and() {
                items.push(expr);
            }
            if !matches!(self.tokens.get(self.at), Some(Token::Or)) {
                break;
            }
            self.at += 1;
        }
        group(items, Expr::Or)
    }

    fn and(&mut self) -> Option<Expr> {
        let mut items = Vec::new();
        while !matches!(
            self.tokens.get(self.at),
            None | Some(Token::Right | Token::Or)
        ) {
            if let Some(expr) = self.unary(0) {
                items.push(expr);
            }
        }
        group(items, Expr::And)
    }

    fn unary(&mut self, depth: usize) -> Option<Expr> {
        let token = self.tokens.get(self.at)?.clone();
        if matches!(token, Token::Right | Token::Or) {
            return None;
        }
        self.at += 1;
        match token {
            Token::Not if depth < 64 => self.unary(depth + 1).map(|expr| Expr::Not(Box::new(expr))),
            Token::Left => {
                let expr = self.or();
                if matches!(self.tokens.get(self.at), Some(Token::Right)) {
                    self.at += 1;
                }
                expr
            }
            Token::Word(raw, field, phrase) => Some(self.term(&raw, &field, phrase)),
            _ => None,
        }
    }

    fn term(&self, raw: &str, field: &str, phrase: bool) -> Expr {
        let target = if field.is_empty() { self.scope } else { field };
        let lower = raw.to_lowercase();
        let text = |word: &str, field: &str, phrase, ieee| {
            Expr::Atom(Atom::Text(Box::new(Term::new(word, field, phrase, ieee))))
        };
        if field == "year"
            && let Some((a, b)) = years(raw)
        {
            return Expr::Atom(Atom::Year(a, b));
        }
        if field == "venue" {
            return Expr::Atom(Atom::Venue(lower));
        }
        if !phrase {
            if matches!(target, "all" | "doi")
                && let Some((id, ieee)) = identifier(raw)
            {
                return text(&id, "doi", false, ieee);
            }
            if target == "all" {
                static AUTO_YEAR: LazyLock<Regex> =
                    LazyLock::new(|| Regex::new(r"^20[0-9]{2}(?:[-–—]20[0-9]{2})?年?$").unwrap());
                if AUTO_YEAR.is_match(raw)
                    && let Some((a, b)) = years(raw.trim_end_matches('年'))
                {
                    return Expr::Atom(Atom::Year(a, b));
                }
                if !includes(&self.rules["venueAutoExclude"], &lower)
                    && (self.rules["venueAliases"]
                        .as_object()
                        .into_iter()
                        .flat_map(|obj| obj.values())
                        .any(|a| includes(a, &lower))
                        || self.venue_meta.iter().any(|meta| {
                            meta["code"]
                                .as_str()
                                .is_some_and(|code| code.eq_ignore_ascii_case(raw))
                                || includes(&meta["aliases"], &lower)
                        }))
                {
                    return Expr::Atom(Atom::Venue(lower));
                }
                if matches!(fold(raw).as_str(), "sar-adc" | "sar-adcs") {
                    return Expr::And(vec![
                        text("SAR", "", false, false),
                        text("ADC", "", false, false),
                    ]);
                }
            }
            if includes(&self.rules["institutionFields"], target) {
                for group in self.rules["institutions"].as_array().into_iter().flatten() {
                    if group
                        .as_array()
                        .into_iter()
                        .flatten()
                        .skip(1)
                        .any(|name| name.as_str().is_some_and(|n| n.to_lowercase() == lower))
                    {
                        let name = group[0].as_str().unwrap();
                        return text(name, "aff", name.contains(' '), false);
                    }
                }
            }
            if includes(&self.rules["translationFields"], target) {
                for group in self.rules["translations"].as_array().into_iter().flatten() {
                    if !includes(&group[0], raw) {
                        continue;
                    }
                    let route = &self.rules["routing"][group[1][0].as_str().unwrap_or("")];
                    let routed = includes(&route["scopes"], target);
                    let mapped = if routed {
                        route["field"].as_str().unwrap_or(field)
                    } else {
                        field
                    };
                    let mut words: Vec<&str> = route
                        .get("words")
                        .filter(|_| routed)
                        .unwrap_or(&group[1])
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                        .collect();
                    if routed && route.get("words").is_none() {
                        words.extend(
                            route["append"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter_map(Value::as_str),
                        );
                    } else if !routed {
                        words.push(raw);
                    }
                    return Expr::Or(
                        words
                            .into_iter()
                            .map(|w| text(w, mapped, w.contains(' '), false))
                            .collect(),
                    );
                }
            }
            if matches!(target, "all" | "title") {
                let norm = normalize(raw, true);
                let rates = equivalent_rates(&norm);
                if !rates.is_empty() {
                    return Expr::Or(
                        std::iter::once(raw)
                            .chain(rates.iter().map(String::as_str))
                            .map(|word| text(word, field, false, false))
                            .collect(),
                    );
                }
            }
        }
        text(raw, field, phrase, false)
    }
}
