//! Who someone in a cast is: their picture, a few lines about their life and what they
//! made, so a name in a cast opens a page instead of leading nowhere.
//!
//! Wikidata says who the name belongs to and what they made: works that list them as
//! cast member or director and carry an IMDb id, the id every addon answers to. Wikipedia
//! adds the biography in the profile's language. Both are public and need no key.
//!
//! The SPARQL queries stay simple on purpose: the label service, `UNION` and subclass
//! paths turn a one-second answer into a timeout on the public endpoint.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::errors;

const WIKIDATA_API: &str = "https://www.wikidata.org/w/api.php";
const SPARQL_URL: &str = "https://query.wikidata.org/sparql";
const TIMEOUT: Duration = Duration::from_secs(20);
const CACHE_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const MAX_CACHED: usize = 64;
const MAX_CANDIDATES: usize = 10;
const PORTRAIT_WIDTH: u32 = 720;
/// Enough for the lead of any article; the page folds it after a few lines anyway.
const MAX_BIO_CHARS: usize = 2400;

const FEMALE: &str = "Q6581072";
const MALE: &str = "Q6581097";

/// Kinds of work that are series: TV series, miniseries, animated series, anime, web
/// series, TV programmes.
const SERIES: &[&str] = &["Q5398426", "Q1259759", "Q581714", "Q63952888", "Q526877", "Q117467246", "Q15416"];
/// Not something to watch on its own: an episode, a season, a game, a song, an album.
const SKIPPED: &[&str] = &["Q21191270", "Q1983062", "Q3464665", "Q7889", "Q193977", "Q134556", "Q482994"];

/// What the page asks for.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonQuery {
    pub name: String,
    /// The profile's interface language ("es", "en").
    pub lang: String,
    /// IMDb id of the title the name was clicked in: tells two people with one name apart.
    #[serde(default)]
    pub from: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonProfile {
    /// Wikidata id ("Q106997").
    pub id: String,
    /// "actriz estadounidense": Wikidata's one-line description.
    pub description: Option<String>,
    /// The lead of their Wikipedia article, one paragraph per line.
    pub bio: Option<String>,
    pub wiki_url: Option<String>,
    pub imdb: Option<String>,
    /// Their picture on Wikimedia Commons, sized for a portrait.
    pub photo: Option<String>,
    /// "female" | "male": Spanish needs it ("Nacida", "Conocido por").
    pub gender: Option<String>,
    /// ISO dates ("1958-11-22").
    pub born: Option<String>,
    pub died: Option<String>,
    pub birth_place: Option<String>,
    /// Newest first.
    pub credits: Vec<PersonCredit>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonCredit {
    pub imdb: String,
    /// "movie" | "series"
    #[serde(rename = "type")]
    pub kind: String,
    pub title: String,
    /// First release, ISO date.
    pub released: Option<String>,
    pub year: Option<i32>,
    /// How many Wikipedias write about it: a fair measure of how well known it is.
    pub fame: u32,
    pub acted: bool,
    pub directed: bool,
}

pub struct People {
    http: reqwest::Client,
    cache: Mutex<HashMap<String, (Instant, PersonProfile)>>,
}

/// The person Wikidata matched to the name, before the filmography and the article.
struct Identity {
    id: String,
    imdb: Option<String>,
    born: Option<String>,
    died: Option<String>,
    image: Option<String>,
    gender: Option<String>,
    place: Option<String>,
    description: Option<String>,
    /// Their article in the asked language, else the English one.
    wiki: Option<String>,
}

impl People {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .timeout(TIMEOUT)
            // Wikimedia asks for a name and a way to reach whoever runs the client.
            .user_agent(format!(
                "ejFlix/{} (https://github.com/ej3mpl0/ejflix)",
                env!("CARGO_PKG_VERSION")
            ))
            .build()
            .expect("http client");
        Self {
            http,
            cache: Mutex::new(HashMap::new()),
        }
    }

    pub async fn profile(&self, query: &PersonQuery) -> Result<PersonProfile, String> {
        let name = query.name.trim();
        if name.is_empty() {
            return Err(errors::code("personNotFound"));
        }
        let lang = language(&query.lang);
        let from = query.from.as_deref().map(str::trim).filter(|id| is_id(id, 't'));
        let key = format!("{lang}|{}|{}", name.to_lowercase(), from.unwrap_or(""));
        if let Some((at, profile)) = self.cache.lock().unwrap().get(&key) {
            if at.elapsed() < CACHE_TTL {
                return Ok(profile.clone());
            }
        }

        let candidates = self.candidates(name, &lang).await?;
        if candidates.is_empty() {
            return Err(errors::code("personNotFound"));
        }
        let person = self
            .identify(&candidates, &lang, from)
            .await?
            .ok_or_else(|| errors::code("personNotFound"))?;
        let (credits, bio) = tokio::join!(self.credits(&person.id, &lang), self.biography(person.wiki.as_deref()));
        let profile = PersonProfile {
            id: person.id,
            description: person.description,
            bio,
            wiki_url: person.wiki,
            imdb: person.imdb,
            photo: person.image.as_deref().and_then(commons_thumb),
            gender: person.gender,
            born: person.born,
            died: person.died,
            birth_place: person.place,
            credits: credits?,
        };
        let mut cache = self.cache.lock().unwrap();
        if cache.len() >= MAX_CACHED {
            cache.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
            if cache.len() >= MAX_CACHED {
                cache.clear();
            }
        }
        cache.insert(key, (Instant::now(), profile.clone()));
        Ok(profile)
    }

    /// Wikidata items whose label or alias matches the name, in the profile's language
    /// and in English (a name is often only labelled in one of them).
    async fn candidates(&self, name: &str, lang: &str) -> Result<Vec<String>, String> {
        let search = |language: &str| {
            self.http
                .get(WIKIDATA_API)
                .query(&[
                    ("action", "wbsearchentities"),
                    ("search", name),
                    ("language", language),
                    ("uselang", language),
                    ("type", "item"),
                    ("limit", "8"),
                    ("format", "json"),
                ])
                .send()
        };
        let (own, english) = if lang == "en" {
            (search(lang).await, None)
        } else {
            let (a, b) = tokio::join!(search(lang), search("en"));
            (a, Some(b))
        };
        let mut ids: Vec<String> = Vec::new();
        let mut failure = None;
        for res in std::iter::once(own).chain(english) {
            let value = match res {
                Ok(res) if res.status().is_success() => res.json::<Value>().await.ok(),
                Ok(res) => {
                    failure = Some(errors::detail("serverStatus", res.status().as_u16()));
                    None
                }
                Err(err) => {
                    failure = Some(errors::detail("network", err));
                    None
                }
            };
            let found = value
                .as_ref()
                .and_then(|v| v.get("search"))
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|hit| hit.get("id").and_then(Value::as_str))
                .filter(|id| is_id(id, 'Q'));
            for id in found {
                if !ids.iter().any(|known| known == id) {
                    ids.push(id.to_string());
                }
            }
        }
        if ids.is_empty() {
            if let Some(err) = failure {
                return Err(err);
            }
        }
        ids.truncate(MAX_CANDIDATES);
        Ok(ids)
    }

    /// The human among the candidates who was in the title the name came from, else the
    /// one with the most films and series. `None` when none of them made any: a namesake
    /// footballer is worse than no page.
    async fn identify(&self, candidates: &[String], lang: &str, from: Option<&str>) -> Result<Option<Identity>, String> {
        let values = candidates.iter().map(|id| format!("wd:{id}")).collect::<Vec<_>>().join(" ");
        let from_clause = from
            .map(|tt| format!(r#"OPTIONAL {{ ?from wdt:P345 "{tt}" ; (wdt:P161|wdt:P57) ?p . BIND(1 AS ?m) }}"#))
            .unwrap_or_default();
        let query = format!(
            r#"SELECT ?p ?nm ?birth ?death ?image ?gender ?place ?placeEn ?desc ?descEn ?wiki ?wikiEn (MAX(?m) AS ?match) (COUNT(DISTINCT ?w) AS ?credits) WHERE {{
  VALUES ?p {{ {values} }}
  ?p wdt:P31 wd:Q5 .
  OPTIONAL {{ ?p wdt:P345 ?nm . }}
  OPTIONAL {{ ?p wdt:P569 ?birth . }}
  OPTIONAL {{ ?p wdt:P570 ?death . }}
  OPTIONAL {{ ?p wdt:P18 ?image . }}
  OPTIONAL {{ ?p wdt:P21 ?gender . }}
  OPTIONAL {{ ?p wdt:P19 ?bp . OPTIONAL {{ ?bp rdfs:label ?place . FILTER(LANG(?place) = "{lang}") }} OPTIONAL {{ ?bp rdfs:label ?placeEn . FILTER(LANG(?placeEn) = "en") }} }}
  OPTIONAL {{ ?p schema:description ?desc . FILTER(LANG(?desc) = "{lang}") }}
  OPTIONAL {{ ?p schema:description ?descEn . FILTER(LANG(?descEn) = "en") }}
  OPTIONAL {{ ?wiki schema:about ?p ; schema:isPartOf <https://{lang}.wikipedia.org/> . }}
  OPTIONAL {{ ?wikiEn schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> . }}
  {from_clause}
  OPTIONAL {{ ?w wdt:P161|wdt:P57 ?p . }}
}}
GROUP BY ?p ?nm ?birth ?death ?image ?gender ?place ?placeEn ?desc ?descEn ?wiki ?wikiEn"#
        );
        let rows = self.sparql(&query).await?;
        let rank = |id: &str| candidates.iter().position(|c| c == id).unwrap_or(usize::MAX);
        let best = rows
            .iter()
            .filter_map(|row| {
                let id = entity(row, "p")?;
                let matched = int(row, "match") > 0;
                let credits = int(row, "credits");
                (matched || credits > 0).then_some((row, id, matched, credits))
            })
            .min_by_key(|(_, id, matched, credits)| (!matched, std::cmp::Reverse(*credits), rank(id)));
        let Some((row, id, _, _)) = best else {
            return Ok(None);
        };
        // English stands in for whatever is missing in the profile's language.
        let pick = |own: &str, english: &str| text(row, own).or_else(|| text(row, english));
        Ok(Some(Identity {
            id,
            imdb: text(row, "nm").filter(|nm| nm.starts_with("nm")),
            born: text(row, "birth").and_then(|d| iso_date(&d)),
            died: text(row, "death").and_then(|d| iso_date(&d)),
            image: text(row, "image"),
            gender: entity(row, "gender").and_then(|g| match g.as_str() {
                FEMALE => Some("female".to_string()),
                MALE => Some("male".to_string()),
                _ => None,
            }),
            place: pick("place", "placeEn"),
            description: pick("desc", "descEn"),
            wiki: pick("wiki", "wikiEn"),
        }))
    }

    /// Films and series with an IMDb id that list the person as cast member or director.
    /// A row per release date, type and label; grouping them here is quicker than asking
    /// the endpoint to (`GROUP BY` there doubles the time).
    async fn credits(&self, id: &str, lang: &str) -> Result<Vec<PersonCredit>, String> {
        // Films carry a release date (P577); series often only the day they started (P580).
        let query = format!(
            r#"SELECT ?imdb ?d ?n ?t ?label ?labelEn ?cast ?dir WHERE {{
  ?work wdt:P161|wdt:P57 wd:{id} ; wdt:P345 ?imdb .
  OPTIONAL {{ ?work wdt:P161 wd:{id} . BIND(1 AS ?cast) }}
  OPTIONAL {{ ?work wdt:P57 wd:{id} . BIND(1 AS ?dir) }}
  OPTIONAL {{ ?work wdt:P577|wdt:P580 ?d . }}
  OPTIONAL {{ ?work wikibase:sitelinks ?n . }}
  OPTIONAL {{ ?work wdt:P31 ?t . }}
  OPTIONAL {{ ?work rdfs:label ?label . FILTER(LANG(?label) = "{lang}") }}
  OPTIONAL {{ ?work rdfs:label ?labelEn . FILTER(LANG(?labelEn) = "en") }}
}}"#
        );
        Ok(collect_credits(&self.sparql(&query).await?))
    }

    /// The lead of the Wikipedia article as plain text. Best effort: no article, no bio.
    async fn biography(&self, wiki: Option<&str>) -> Option<String> {
        let (host, title) = wiki?.strip_prefix("https://")?.split_once("/wiki/")?;
        if !host.ends_with(".wikipedia.org") {
            return None;
        }
        // The title comes percent-encoded from the link: decode it so the query encodes it once.
        let title = percent_decode(title)?;
        let res = self
            .http
            .get(format!("https://{host}/w/api.php"))
            .query(&[
                ("action", "query"),
                ("prop", "extracts"),
                ("exintro", "1"),
                ("explaintext", "1"),
                ("redirects", "1"),
                ("format", "json"),
                ("formatversion", "2"),
                ("titles", title.as_str()),
            ])
            .send()
            .await
            .ok()?;
        if !res.status().is_success() {
            return None;
        }
        let value: Value = res.json().await.ok()?;
        let extract = value.pointer("/query/pages/0/extract")?.as_str()?;
        clean_bio(extract)
    }

    async fn sparql(&self, query: &str) -> Result<Vec<Value>, String> {
        let res = self
            .http
            .post(SPARQL_URL)
            .header("Accept", "application/sparql-results+json")
            .form(&[("query", query)])
            .send()
            .await
            .map_err(|err| errors::detail("network", err))?;
        if !res.status().is_success() {
            return Err(errors::detail("serverStatus", res.status().as_u16()));
        }
        let mut value: Value = res.json().await.map_err(|_| errors::code("badReply"))?;
        Ok(value
            .pointer_mut("/results/bindings")
            .and_then(Value::as_array_mut)
            .map(std::mem::take)
            .unwrap_or_default())
    }
}

#[derive(Default)]
struct CreditAcc {
    types: BTreeSet<String>,
    released: Option<String>,
    fame: u32,
    label: Option<String>,
    label_en: Option<String>,
    acted: bool,
    directed: bool,
}

/// One credit per IMDb id out of the query's rows (one row per type, date and label).
fn collect_credits(rows: &[Value]) -> Vec<PersonCredit> {
    let mut works: BTreeMap<String, CreditAcc> = BTreeMap::new();
    for row in rows {
        let Some(imdb) = text(row, "imdb").filter(|id| is_id(id, 't')) else {
            continue;
        };
        let acc = works.entry(imdb).or_default();
        if let Some(kind) = entity(row, "t") {
            acc.types.insert(kind);
        }
        if let Some(date) = text(row, "d").and_then(|d| iso_date(&d)) {
            if acc.released.as_ref().is_none_or(|known| date < *known) {
                acc.released = Some(date);
            }
        }
        acc.fame = acc.fame.max(int(row, "n"));
        if acc.label.is_none() {
            acc.label = text(row, "label");
        }
        if acc.label_en.is_none() {
            acc.label_en = text(row, "labelEn");
        }
        acc.acted |= int(row, "cast") > 0;
        acc.directed |= int(row, "dir") > 0;
    }
    let mut credits: Vec<PersonCredit> = works
        .into_iter()
        .filter(|(_, acc)| !acc.types.iter().any(|t| SKIPPED.contains(&t.as_str())))
        .filter_map(|(imdb, acc)| {
            let title = acc.label.or(acc.label_en)?;
            let series = acc.types.iter().any(|t| SERIES.contains(&t.as_str()));
            Some(PersonCredit {
                year: acc.released.as_deref().and_then(|d| d.get(..4)?.parse().ok()),
                imdb,
                kind: if series { "series" } else { "movie" }.to_string(),
                title,
                released: acc.released,
                fame: acc.fame,
                acted: acc.acted,
                directed: acc.directed,
            })
        })
        .collect();
    credits.sort_by(|a, b| b.released.cmp(&a.released).then_with(|| b.fame.cmp(&a.fame)));
    credits
}

/// "es-ES", "EN" -> "es", "en"; anything odd falls back to English. It goes into the
/// SPARQL text, so only plain letters get through.
fn language(raw: &str) -> String {
    let base = raw.split(['-', '_']).next().unwrap_or("").trim().to_ascii_lowercase();
    if (2..=3).contains(&base.len()) && base.chars().all(|c| c.is_ascii_lowercase()) {
        base
    } else {
        "en".to_string()
    }
}

/// `Q123` (Wikidata) or `tt123` (IMDb title) and nothing else: these go into queries.
fn is_id(id: &str, kind: char) -> bool {
    let digits = match kind {
        'Q' => id.strip_prefix('Q'),
        _ => id.strip_prefix("tt"),
    };
    digits.is_some_and(|d| !d.is_empty() && d.len() <= 12 && d.chars().all(|c| c.is_ascii_digit()))
}

fn text(row: &Value, key: &str) -> Option<String> {
    row.get(key)?
        .get("value")?
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn int(row: &Value, key: &str) -> u32 {
    text(row, key).and_then(|v| v.parse().ok()).unwrap_or(0)
}

/// `http://www.wikidata.org/entity/Q5` -> `Q5`.
fn entity(row: &Value, key: &str) -> Option<String> {
    let uri = text(row, key)?;
    let id = uri.rsplit('/').next()?;
    is_id(id, 'Q').then(|| id.to_string())
}

/// `1958-11-22T00:00:00Z` -> `1958-11-22`. Dates before year 1 or with a broken shape
/// (Wikidata stores unknown values as blank nodes) are dropped.
fn iso_date(raw: &str) -> Option<String> {
    let date = raw.get(..10)?;
    let ok = date.len() == 10
        && date.char_indices().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
    ok.then(|| date.to_string())
}

/// A Commons `Special:FilePath` link, asked at portrait size.
fn commons_thumb(raw: &str) -> Option<String> {
    let path = raw
        .strip_prefix("http://commons.wikimedia.org/wiki/Special:FilePath/")
        .or_else(|| raw.strip_prefix("https://commons.wikimedia.org/wiki/Special:FilePath/"))?;
    if path.is_empty() {
        return None;
    }
    Some(format!(
        "https://commons.wikimedia.org/wiki/Special:FilePath/{path}?width={PORTRAIT_WIDTH}"
    ))
}

fn percent_decode(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = raw.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok().map(|s| s.replace('_', " "))
}

/// Wikipedia's plain text keeps zero-width spaces where the references were, the odd
/// space before a comma and the pronunciation of foreign names; some articles also break
/// a sentence into lines to list roles. Paragraphs stay one per line, the whole thing capped.
fn clean_bio(raw: &str) -> Option<String> {
    let text = without_pronunciation(&raw.replace(['\u{200b}', '\u{200e}'], ""));
    let mut paragraphs: Vec<String> = Vec::new();
    for line in text.lines().map(tidy).filter(|line| !line.is_empty()) {
        match paragraphs.last_mut() {
            // A line that stops mid-sentence goes on with the next one.
            Some(last) if !last.ends_with(['.', '!', '?', '…', '»', '"', '”']) => {
                last.push(' ');
                last.push_str(&line);
            }
            _ => paragraphs.push(line),
        }
    }
    let mut out = String::new();
    for paragraph in paragraphs {
        if !out.is_empty() && out.chars().count() + paragraph.chars().count() > MAX_BIO_CHARS {
            break;
        }
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&paragraph);
    }
    (!out.is_empty()).then_some(out)
}

/// One line with single spaces and no space before punctuation.
fn tidy(line: &str) -> String {
    line.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .replace(" ,", ",")
        .replace(" .", ".")
        .replace(" ;", ";")
        .replace("( ", "(")
        .replace(" )", ")")
}

/// `Mikkelsen (Danish: [ˈmæs …] ; born 1965)` -> `Mikkelsen (born 1965)`: the IPA in
/// brackets goes, and so does the language label it leaves behind.
fn without_pronunciation(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut depth = 0usize;
    for c in text.chars() {
        match c {
            '[' => depth += 1,
            ']' if depth > 0 => depth -= 1,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    let mut out = out.lines().map(tidy).collect::<Vec<_>>().join("\n");
    // "(Danish:; born 1965)" -> "(born 1965)"
    while let Some(at) = out.find(":;") {
        match out[..at].rfind('(') {
            Some(open) if at - open <= 40 && !out[open..at].contains(')') => {
                let end = at + 2 + out[at + 2..].len() - out[at + 2..].trim_start().len();
                out.replace_range(open + 1..end, "");
            }
            _ => out.replace_range(at..at + 2, ":"),
        }
    }
    // "(Danish:)" alone -> nothing
    while let Some(at) = out.find(":)") {
        match out[..at].rfind('(') {
            Some(open) if at - open <= 40 => {
                let start = if out[..open].ends_with(' ') { open - 1 } else { open };
                out.replace_range(start..at + 2, "");
            }
            _ => out.replace_range(at..at + 2, ")"),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn row(pairs: &[(&str, &str)]) -> Value {
        let mut map = serde_json::Map::new();
        for (k, v) in pairs {
            map.insert(k.to_string(), json!({ "value": v }));
        }
        Value::Object(map)
    }

    #[test]
    fn language_is_letters_only() {
        assert_eq!(language("es-ES"), "es");
        assert_eq!(language("EN"), "en");
        assert_eq!(language("es\") }"), "en");
        assert_eq!(language(""), "en");
    }

    #[test]
    fn ids_are_checked_before_they_reach_a_query() {
        assert!(is_id("Q106997", 'Q'));
        assert!(is_id("tt0077651", 't'));
        assert!(!is_id("Q", 'Q'));
        assert!(!is_id("tt12\"3", 't'));
        assert!(!is_id("nm0000130", 't'));
    }

    #[test]
    fn credits_merge_rows_and_drop_episodes() {
        let rows = vec![
            row(&[("imdb", "tt0077651"), ("d", "1979-07-06T00:00:00Z"), ("n", "60"), ("t", "http://www.wikidata.org/entity/Q11424"), ("label", "La noche de Halloween"), ("cast", "1")]),
            row(&[("imdb", "tt0077651"), ("d", "1978-10-25T00:00:00Z"), ("n", "60"), ("t", "http://www.wikidata.org/entity/Q11424"), ("labelEn", "Halloween"), ("cast", "1")]),
            row(&[("imdb", "tt1826940"), ("n", "44"), ("t", "http://www.wikidata.org/entity/Q5398426"), ("labelEn", "New Girl"), ("cast", "1")]),
            row(&[("imdb", "tt9999999"), ("t", "http://www.wikidata.org/entity/Q21191270"), ("labelEn", "Some episode"), ("cast", "1")]),
            row(&[("imdb", "tt0120458"), ("d", "1999-01-01T00:00:00Z"), ("n", "29"), ("labelEn", "Virus"), ("dir", "1")]),
        ];
        let credits = collect_credits(&rows);
        assert_eq!(credits.len(), 3);
        assert_eq!(credits[0].imdb, "tt0120458");
        assert!(credits[0].directed && !credits[0].acted);
        let halloween = credits.iter().find(|c| c.imdb == "tt0077651").unwrap();
        assert_eq!(halloween.released.as_deref(), Some("1978-10-25"));
        assert_eq!(halloween.year, Some(1978));
        assert_eq!(halloween.title, "La noche de Halloween");
        assert_eq!(halloween.kind, "movie");
        let series = credits.iter().find(|c| c.imdb == "tt1826940").unwrap();
        assert_eq!(series.kind, "series");
        assert_eq!(series.year, None);
        // Undated works go last.
        assert_eq!(credits.last().unwrap().imdb, "tt1826940");
    }

    #[test]
    fn commons_links_become_thumbnails() {
        assert_eq!(
            commons_thumb("http://commons.wikimedia.org/wiki/Special:FilePath/A%20B.jpg").as_deref(),
            Some("https://commons.wikimedia.org/wiki/Special:FilePath/A%20B.jpg?width=720")
        );
        assert_eq!(commons_thumb("https://example.com/a.jpg"), None);
    }

    #[test]
    fn wiki_titles_decode() {
        assert_eq!(percent_decode("Pen%C3%A9lope_Cruz").as_deref(), Some("Penélope Cruz"));
        assert_eq!(percent_decode("bad%G1"), None);
    }

    #[test]
    fn bios_lose_reference_marks() {
        let bio = clean_bio("Jamie Lee Curtis es una actriz .\u{200b} Ganó un Óscar .\n\nOtro  párrafo ,  más.").unwrap();
        assert_eq!(bio, "Jamie Lee Curtis es una actriz. Ganó un Óscar.\nOtro párrafo, más.");
    }

    #[test]
    fn bios_lose_the_pronunciation() {
        let bio = clean_bio("Mads Dittmann Mikkelsen (Danish: [ˈmæs ditsʰmɛːn ˈme̝kl̩sn̩] ; born 22 November 1965) is a Danish actor.").unwrap();
        assert_eq!(bio, "Mads Dittmann Mikkelsen (born 22 November 1965) is a Danish actor.");
        let bio = clean_bio("Jean Reno (French: [ʒɑ̃ ʁəno]) is an actor.").unwrap();
        assert_eq!(bio, "Jean Reno is an actor.");
    }

    #[test]
    fn bios_join_sentences_split_into_lines() {
        let bio = clean_bio("Saltó a la fama por papeles como\nTonny en Pusher (1996),\nLe Chiffre en Casino Royale y\nHannibal (2013).\nOtro párrafo.").unwrap();
        assert_eq!(bio, "Saltó a la fama por papeles como Tonny en Pusher (1996), Le Chiffre en Casino Royale y Hannibal (2013).\nOtro párrafo.");
    }

    #[test]
    fn dates_keep_their_day() {
        assert_eq!(iso_date("1958-11-22T00:00:00Z").as_deref(), Some("1958-11-22"));
        assert_eq!(iso_date("t1234567"), None);
    }

    /// Against the real services: `cargo test people::tests::live -- --ignored --nocapture`.
    /// `EJFLIX_PEOPLE_DUMP=<dir>` writes each profile there as JSON.
    #[tokio::test]
    #[ignore]
    async fn live() {
        let people = People::new();
        let cases = [
            ("Jamie Lee Curtis", Some("tt1502407"), "Q106997"),
            // Two famous people share this name: the title picks the actor.
            ("Chris Evans", Some("tt0848228"), "Q178348"),
            ("Steven Spielberg", None, "Q8877"),
        ];
        for (name, from, expected) in cases {
            let started = Instant::now();
            let query = PersonQuery { name: name.into(), lang: "es".into(), from: from.map(Into::into) };
            let profile = people.profile(&query).await.unwrap();
            println!(
                "{name}: {} ({} credits, bio {} chars) in {:?}",
                profile.id,
                profile.credits.len(),
                profile.bio.as_deref().map_or(0, |b| b.chars().count()),
                started.elapsed()
            );
            assert_eq!(profile.id, expected);
            assert!(!profile.credits.is_empty());
            if let Ok(dir) = std::env::var("EJFLIX_PEOPLE_DUMP") {
                let path = std::path::Path::new(&dir).join(format!("{}.json", profile.id));
                std::fs::write(path, serde_json::to_string_pretty(&profile).unwrap()).unwrap();
            }
        }
    }
}
