use regex::Regex;
use std::sync::LazyLock;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

pub(crate) const UNITS: &str = "nm|um|mm|cm|ghz|mhz|khz|thz|hz|mv|uv|nv|kv|mw|uw|nw|kw|ma|ua|na|dbm|dbc|db|fs|ps|ns|us|msps|ms/s|ms|gb/s|gbps|mb/s|mbps|kb/s|kbps|tb/s|tbps|ts/s|tsps|gs/s|gsps|ks/s|ksps|s/s|b/s|fj|pj|nj|uj|w/mm|w/cm|tops|gops|ppm";
pub(crate) const SI: &str = "uw mw nw kw ua ma na uv mv nv kv um nm mm cm ghz mhz khz thz hz db dbm dbc fs ps ns us ms fj pj nj uj ppm";

pub(crate) fn plain_title(input: &str) -> String {
    static FORMAT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\\(?:text|textit|hbox|mbox|mathrm|mathsf|mathbf|boldsymbol|bm|mathbb|mathcal|mathscr|cal|rm|left|right|displaystyle)\s*").unwrap()
    });
    static COMMAND: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\\[A-Za-z]+").unwrap());
    static DECIMAL: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"([0-9])\.\s+([0-9])").unwrap());

    let mut value = input.to_owned();
    for (command, symbol) in [
        (r"\Delta", "Δ"), (r"\Sigma", "Σ"), (r"\lambda", "λ"),
        (r"\mu", "μ"), (r"\Omega", "Ω"), (r"\sigma", "σ"),
        (r"\alpha", "α"), (r"\beta", "β"), (r"\gamma", "γ"),
        (r"\pi", "π"), (r"\phi", "φ"), (r"\theta", "θ"),
        (r"\times", " × "), (r"\cdot", "·"), (r"\circ", "°"),
        (r"\pm", "±"), (r"\sqrt", "√"), (r"\leq", "≤"),
        (r"\geq", "≥"), (r"\Gamma", "Γ"), (r"\delta", "δ"),
        (r"\tau", "τ"), (r"\epsilon", "ϵ"), (r"\varepsilon", "ε"),
        (r"\kappa", "κ"), (r"\rho", "ρ"), (r"\ell", "ℓ"),
        (r"\infty", "∞"), (r"\nabla", "∇"), (r"\sum", "∑"),
    ] {
        value = value.replace(command, symbol);
    }
    value = FORMAT.replace_all(&value, "").into_owned();
    value = COMMAND.replace_all(&value, "").into_owned();
    value = DECIMAL.replace_all(&value, "$1.$2").into_owned();
    value.replace(['$', '{', '}'], "")
}

pub fn fold(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    for ch in input
        .to_lowercase()
        .nfd()
        .filter(|ch| !is_combining_mark(*ch))
    {
        match ch {
            'µ' | 'μ' => result.push('u'),
            'ς' | '∑' => result.push('σ'),
            '∆' => result.push('δ'),
            '\u{2010}'..='\u{2015}' | '−' => result.push('-'),
            '\u{00a0}' | '\u{2000}'..='\u{200b}' | '\u{202f}' | '\u{205f}' | '\u{3000}' => {
                result.push(' ')
            }
            '“' | '”' => result.push('"'),
            '‘' | '’' => result.push('\''),
            'ß' => result.push_str("ss"),
            'ø' => result.push('o'),
            'ł' => result.push('l'),
            'đ' | 'ð' => result.push('d'),
            'þ' => result.push_str("th"),
            'æ' => result.push_str("ae"),
            'œ' => result.push_str("oe"),
            _ => result.push(ch),
        }
    }
    result
}

pub(crate) fn compound_pair(first: &str, second: &str) -> bool {
    matches!(
        (first, second),
        ("delta", "sigma")
            | ("sigma", "delta")
            | ("δ", "σ")
            | ("σ", "δ")
            | ("mm", "wave")
            | ("sub", "thz")
            | ("dc" | "ac", "dc")
            | ("dc", "ac")
            | ("op", "amp" | "amps")
            | ("fin", "fet")
            | ("fd", "soi")
    )
}

// The JS search boundaries are ASCII. A consumed prefix is restored, and the
// byte following a match is checked without consuming it.
fn replace_bounded(
    text: &str,
    re: &Regex,
    blocked: impl Fn(u8) -> bool,
    replacement: impl Fn(&regex::Captures<'_>) -> String,
) -> String {
    re.replace_all(text, |caps: &regex::Captures<'_>| {
        let found = caps.get(0).unwrap();
        if text
            .as_bytes()
            .get(found.end())
            .is_some_and(|&b| blocked(b))
        {
            return found.as_str().to_owned();
        }
        replacement(caps)
    })
    .into_owned()
}

pub fn normalize(input: &str, node_equiv: bool) -> String {
    static DELTA: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?:δ|delta)[\s-]*(?:σ|sigma)|(?:σ|sigma)[\s-]*(?:δ|delta)").unwrap()
    });
    static COMPOUNDS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?-u:\b)(?:mm[\s-]+wave|sub[\s-]+thz|dc[\s-]+dc|ac[\s-]+dc|dc[\s-]+ac|so-i|fd[\s-]+soi|op[\s-]+amps?|fin[\s-]+fets?|wi-fi|ser-des|sar[- ]+adcs?)(?-u:\b)").unwrap()
    });
    static JOIN: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(&format!(
            r"([0-9](?:\.[0-9]+)?)[\s-]+({UNITS}|[vw](?-u:\b))"
        ))
        .unwrap()
    });
    static RES: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"([0-9])[\s-]*b(?:its?)?(?-u:\b)").unwrap());
    static PER_SECOND: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^[\s]*/[\s]*s(?-u:\b)").unwrap());
    static RATE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"([0-9](?:\.[0-9]+)?)([gmkt])([bs])ps").unwrap());
    static FRACTION: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"([0-9]+)\.([0-9]+)([kmgt]?(?:hz|[bs]/s))(?-u:\b)").unwrap());
    static MICRONS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(^|[^0-9])(0?\.(?:11|13|15|18|25|35|50?|60?|80?))um").unwrap()
    });
    let mut value = fold(input);
    if value.contains("delta") || value.contains("sigma") || value.contains(['δ', 'σ']) {
        value = DELTA.replace_all(&value, "deltasigma").into_owned();
    }
    if value.contains(['-', ' ']) {
        value = COMPOUNDS
            .replace_all(&value, |caps: &regex::Captures<'_>| {
                let word = &caps[0];
                if word.starts_with("sar") {
                    format!(
                        "sar {}",
                        word.trim_start_matches("sar")
                            .trim_start_matches([' ', '-'])
                    )
                } else {
                    word.chars()
                        .filter(|&ch| ch != '-' && !ch.is_whitespace())
                        .collect()
                }
            })
            .into_owned();
        value = replace_bounded(
            &value,
            &JOIN,
            |b| b.is_ascii_lowercase(),
            |c| format!("{}{}", &c[1], &c[2]),
        );
    }
    if value.contains('b') {
        value = RES
            .replace_all(&value, |caps: &regex::Captures<'_>| {
                if PER_SECOND.is_match(&value[caps.get(0).unwrap().end()..]) {
                    caps[0].to_owned()
                } else {
                    format!("{}bit", &caps[1])
                }
            })
            .into_owned();
    }
    if value.contains("ps") {
        value = replace_bounded(
            &value,
            &RATE,
            |b| b.is_ascii_lowercase(),
            |c| format!("{}{}{}/s", &c[1], &c[2], &c[3]),
        );
    }
    if value.contains('.') {
        value = FRACTION
            .replace_all(&value, |c: &regex::Captures<'_>| {
                let fraction = c[2].trim_end_matches('0');
                if fraction.is_empty() {
                    format!("{}{}", &c[1], &c[3])
                } else {
                    format!("{}.{}{}", &c[1], fraction, &c[3])
                }
            })
            .into_owned();
    }
    if node_equiv && value.contains("um") {
        value = replace_bounded(
            &value,
            &MICRONS,
            |b| b.is_ascii_lowercase(),
            |c| {
                let digits = c[2].trim_start_matches('0').trim_start_matches('.');
                let nm = digits.parse::<u16>().unwrap() * if digits.len() == 1 { 100 } else { 10 };
                format!("{}{nm}nm", &c[1])
            },
        );
    }
    value
}

pub(crate) fn equivalent_rates(norm: &str) -> Vec<String> {
    static RATE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^([0-9]+)(?:\.([0-9]+))?([kmgt]?)(hz|s/s|b/s)$").unwrap());
    let Some(caps) = RATE.captures(norm) else {
        return Vec::new();
    };
    let digits = format!("{}{}", &caps[1], caps.get(2).map_or("", |m| m.as_str()));
    if !digits.bytes().any(|b| b != b'0') {
        return Vec::new();
    }
    let prefixes = ["", "k", "m", "g", "t"];
    let source = prefixes.iter().position(|p| *p == &caps[3]).unwrap() as i32;
    prefixes
        .iter()
        .enumerate()
        .filter_map(|(i, prefix)| {
            let point = caps[1].len() as i32 + 3 * (source - i as i32);
            let raw = if point <= 0 {
                format!("0.{}{digits}", "0".repeat((-point) as usize))
            } else if point < digits.len() as i32 {
                format!(
                    "{}.{}",
                    &digits[..point as usize],
                    &digits[point as usize..]
                )
            } else {
                format!("{digits}{}", "0".repeat(point as usize - digits.len()))
            };
            let raw = raw.trim_start_matches('0');
            let raw = if raw.starts_with('.') {
                format!("0{raw}")
            } else {
                raw.to_owned()
            };
            let number = if raw.contains('.') {
                raw.trim_end_matches('0').trim_end_matches('.')
            } else {
                &raw
            };
            let magnitude = number.parse::<f64>().ok()?;
            let term = format!("{number}{prefix}{}", &caps[4]);
            ((0.001..=1_000_000.0).contains(&magnitude) && term != norm).then_some(term)
        })
        .collect()
}
