use crate::url_encode;
use ic_search_core::{IndexFile, Paper};
use serde_json::{Value, json};
use std::collections::HashSet;

pub fn public_link(paper: &Paper) -> String {
    format!(
        "https://orangeo2.github.io/ic-paper-index/#paper={}",
        url_encode(&paper.doi)
    )
}

fn ieee_url(paper: &Paper) -> String {
    if paper.arnumber.is_empty() {
        String::new()
    } else {
        format!("https://ieeexplore.ieee.org/document/{}", paper.arnumber)
    }
}

fn doi_url(paper: &Paper, index: &IndexFile) -> String {
    if paper.doi.starts_with("10.") {
        format!("https://doi.org/{}", paper.doi)
    } else if !paper.arnumber.is_empty() {
        ieee_url(paper)
    } else {
        index.catalog["externalRecords"][&paper.doi]
            .as_str()
            .unwrap_or("")
            .into()
    }
}

pub fn paper_json(paper: &Paper, index: &IndexFile) -> Value {
    let url = doi_url(paper, index);
    let mut entry = json!({
        "venue":paper.venue, "year":paper.year, "section":paper.section, "vol_type":paper.vol_type,
        "doc_type":paper.doc_type, "is_ea":paper.early_access, "pages":paper.pages, "title":paper.title,
        "authors":paper.authors, "norm_aff":paper.norm_affiliation,
        "aff":html_escape::decode_html_entities(&paper.affiliation),
        "topic":paper.topic, "subtags":paper.subtags, "process":paper.processes,
        "recordId":paper.doi, "doi":paper.doi.starts_with("10.").then_some(&paper.doi),
        "ieeeArticleNumber":paper.arnumber, "ieeeUrl":ieee_url(paper), "volume":paper.volume,
        "issue":paper.issue, "publicationNumber":paper.publication_number, "isNumber":paper.is_number,
        "publicationDate":paper.publication_date, "doiUrl":url,
    });
    if paper.section == "agenda" {
        entry["agendaSlot"] = json!(paper.agenda_slot);
        entry["agendaUrl"] = json!(url);
    }
    if let Some(candidate) = index.catalog["candidateAffiliations"].get(&paper.doi) {
        entry["candidateAffiliation"] = candidate.clone();
        entry["candidateAffiliation"]["confirmed"] = json!(false);
    }
    entry
}

pub fn json_list(papers: &[Paper], index: &IndexFile) -> String {
    let date = time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap();
    serde_json::to_string_pretty(
        &json!({"schemaVersion":"2.2", "exportedAt":date, "count":papers.len(),
        "papers":papers.iter().map(|paper| paper_json(paper, index)).collect::<Vec<_>>()}),
    )
    .unwrap()
}

pub fn csv(papers: &[Paper], index: &IndexFile) -> String {
    let headings = "刊物,年份,分区,卷/类型,文献类型,Early Access,页码,论文标题,作者,规范机构,原始第一作者机构,主题分类,IC细分标签,工艺节点,DOI,题录链接,IEEE 文档号,题录标识,IEEE 链接,卷号,期次,出版物编号,期编号,IEEE 日期原文,议程编号,候选第一作者单位（待核）,候选依据,候选来源";
    let mut output = format!("\u{feff}{headings}");
    for p in papers {
        let candidate = &index.catalog["candidateAffiliations"][&p.doi];
        let fields = [
            p.venue.as_str(),
            &p.year.to_string(),
            match p.section.as_str() {
                "agenda" => "会议议程",
                "tutorial" => "Tutorial",
                _ => "年度主卷",
            },
            &p.vol_type,
            &p.doc_type,
            if p.early_access { "Yes" } else { "No" },
            &p.pages,
            &p.title,
            &p.authors.join("; "),
            &p.norm_affiliation,
            &html_escape::decode_html_entities(&p.affiliation),
            &p.topic,
            &p.subtags.join("; "),
            &p.processes.join("; "),
            if p.doi.starts_with("10.") { &p.doi } else { "" },
            &doi_url(p, index),
            &p.arnumber,
            &p.doi,
            &ieee_url(p),
            &p.volume,
            &p.issue,
            &p.publication_number,
            &p.is_number,
            &p.publication_date,
            &p.agenda_slot,
            candidate["name"].as_str().unwrap_or(""),
            candidate["basis"].as_str().unwrap_or(""),
            candidate["url"].as_str().unwrap_or(""),
        ];
        output.push_str("\r\n");
        output.push_str(
            &fields
                .into_iter()
                .map(csv_cell)
                .collect::<Vec<_>>()
                .join(","),
        );
    }
    output
}

fn csv_cell(value: &str) -> String {
    let value = if value.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{value}")
    } else {
        value.to_owned()
    };
    if value.contains([',', '"', '\r', '\n']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value
    }
}

fn venue_info(paper: &Paper, index: &IndexFile) -> (bool, String, String) {
    if let Some(period) = index.rules["citationVenues"][&paper.venue]
        .as_array()
        .into_iter()
        .flatten()
        .find(|period| period["fromYear"].as_u64().unwrap_or_default() <= u64::from(paper.year))
    {
        let entry = &period["info"];
        return (
            entry["isJournal"].as_bool().unwrap_or(false),
            entry["bib"].as_str().unwrap_or(&paper.venue).into(),
            entry["ieee"].as_str().unwrap_or(&paper.venue).into(),
        );
    }
    let meta = index
        .venue_meta
        .iter()
        .find(|venue| venue["code"] == paper.venue);
    let abbr = meta
        .and_then(|venue| venue["abbr"].as_str())
        .unwrap_or(&paper.venue);
    (
        meta.is_some_and(|venue| venue["group"] == "journal"),
        abbr.into(),
        format!("in {abbr},"),
    )
}

pub fn citation(paper: &Paper, index: &IndexFile) -> String {
    let mut parts = Vec::new();
    let authors = &paper.authors;
    let names = match authors.as_slice() {
        [] => String::new(),
        [one] => one.clone(),
        [one, two] => format!("{one} and {two}"),
        [rest @ .., last] if authors.len() <= 6 => format!("{}, and {last}", rest.join(", ")),
        [first, ..] => format!("{first} et al."),
    };
    if !names.is_empty() {
        parts.push(format!("{names},"));
    }
    parts.push(format!("\"{},\"", paper.title));
    if paper.section == "agenda" {
        parts.push(format!(
            "{} {}, conference program, {} ({}). [Online]. Available: {}",
            paper.venue,
            paper.year,
            paper.agenda_slot,
            paper.doc_type,
            doi_url(paper, index)
        ));
        return parts.join(" ");
    }
    let (journal, _, ieee) = venue_info(paper, index);
    parts.push(ieee);
    if paper.early_access {
        parts.push("Early Access,".into());
    }
    if !journal {
        parts.push(format!("{},", paper.year));
    }
    if !paper.volume.is_empty() {
        parts.push(format!("vol. {},", paper.volume));
    }
    if !paper.issue.is_empty() {
        parts.push(format!("no. {},", paper.issue));
    }
    if !paper.pages.is_empty() && !paper.early_access {
        let pages = paper.pages.split(" vol. ").next().unwrap_or_default();
        let label = if pages.contains(['-', '–', '—', ',']) {
            "pp."
        } else {
            "p."
        };
        parts.push(format!("{label} {},", pages.replace(['-', '—'], "–")));
    }
    if journal {
        let year = paper.year.to_string();
        parts.push(format!(
            "{},",
            if paper.publication_date.is_empty() {
                &year
            } else {
                &paper.publication_date
            }
        ));
    }
    parts.push(if paper.doi.starts_with("10.") {
        format!("doi: {}.", paper.doi)
    } else if paper.doi.starts_with("ieee:") {
        format!(
            "IEEE Xplore Doc. {}. [Online]. Available: {}",
            paper.arnumber,
            ieee_url(paper)
        )
    } else {
        format!("[Online]. Available: {}", doi_url(paper, index))
    });
    parts.join(" ")
}

pub fn bibtex(paper: &Paper, index: &IndexFile, used: &mut HashSet<String>) -> String {
    let (journal, name, _) = venue_info(paper, index);
    let agenda = paper.section == "agenda";
    let kind = if agenda {
        "misc"
    } else if journal {
        "article"
    } else {
        "inproceedings"
    };
    let last = paper
        .authors
        .first()
        .and_then(|author| {
            author
                .split(|ch: char| ch.is_whitespace() || ch == ',')
                .filter(|part| !part.is_empty())
                .next_back()
        })
        .unwrap_or("ieee");
    let last = last
        .to_ascii_lowercase()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>();
    let suffix = paper
        .doi
        .rsplit('.')
        .next()
        .unwrap_or(&paper.doi)
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>();
    let base = format!(
        "{}{}{}{}",
        if last.is_empty() { "ieee" } else { &last },
        paper.year,
        paper.venue.to_lowercase(),
        if suffix.is_empty() {
            String::new()
        } else {
            format!("_{}", &suffix[suffix.len().saturating_sub(8)..])
        }
    );
    let mut key = base.clone();
    let mut number = 2;
    while !used.insert(key.clone()) {
        key = format!("{base}_{number}");
        number += 1;
    }
    let mut fields = Vec::new();
    if !paper.authors.is_empty() {
        fields.push(format!(
            "  author    = {{{}}}",
            paper
                .authors
                .iter()
                .map(|a| bib_escape(a))
                .collect::<Vec<_>>()
                .join(" and ")
        ));
    }
    fields.push(format!(
        "  title     = {{{{{}}}}}",
        bib_escape(&paper.title)
    ));
    if agenda {
        fields.push(format!(
            "  howpublished = {{{}}}",
            bib_escape(&format!(
                "{} conference program, {}",
                paper.venue, paper.agenda_slot
            ))
        ));
    } else if journal {
        fields.push(format!("  journal   = {{{}}}", bib_escape(&name)));
    } else {
        fields.push(format!("  booktitle = {{{}}}", bib_escape(&name)));
    }
    fields.push(format!("  year      = {{{}}}", paper.year));
    if !paper.volume.is_empty() {
        fields.push(format!("  volume    = {{{}}}", paper.volume));
    }
    if !paper.issue.is_empty() {
        fields.push(format!("  number    = {{{}}}", paper.issue));
    }
    if !paper.pages.is_empty() && !paper.early_access {
        let pages = paper
            .pages
            .split(" vol. ")
            .next()
            .unwrap_or_default()
            .replace(['-', '–', '—'], "--");
        fields.push(format!("  pages     = {{{}}}", bib_escape(&pages)));
    }
    if paper.doi.starts_with("10.") {
        fields.push(format!("  doi       = {{{}}}", paper.doi));
    }
    let url = if paper.arnumber.is_empty() {
        doi_url(paper, index)
    } else {
        ieee_url(paper)
    };
    fields.push(format!("  url       = {{{url}}}"));
    let mut notes = Vec::new();
    if agenda {
        notes.push(paper.doc_type.as_str());
    }
    if paper.section == "tutorial" {
        notes.push(if paper.vol_type.is_empty() {
            "Tutorial / Short Course"
        } else {
            &paper.vol_type
        });
    }
    if paper.early_access {
        notes.push("Early Access");
    }
    if !notes.is_empty() {
        fields.push(format!(
            "  note      = {{{}}}",
            bib_escape(&notes.join("; "))
        ));
    }
    let keywords = paper
        .subtags
        .iter()
        .chain(&paper.processes)
        .map(|value| bib_escape(value))
        .collect::<Vec<_>>();
    if !keywords.is_empty() {
        fields.push(format!("  keywords  = {{{}}}", keywords.join(", ")));
    }
    format!("@{kind}{{{key},\n{}\n}}", fields.join(",\n"))
}

fn bib_escape(text: &str) -> String {
    let mut output = String::new();
    for ch in html_escape::decode_html_entities(text).chars() {
        match ch {
            '\\' => output.push_str("\\textbackslash{}"),
            '^' => output.push_str("\\textasciicircum{}"),
            '~' => output.push_str("\\textasciitilde{}"),
            '{' | '}' | '&' | '%' | '$' | '#' | '_' => {
                output.push('\\');
                output.push(ch);
            }
            _ => output.push(ch),
        }
    }
    output
}
