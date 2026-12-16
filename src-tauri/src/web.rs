//! Web material for the board: link previews (title, description, picture, first paragraphs) and
//! pictures fetched for cards. The page itself can only show `data:` images (content security
//! policy), so pictures come back as data URLs. Public http(s) addresses only.

use std::io::Read;
use std::time::Duration;

use base64::Engine;
use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;

const MAX_PAGE: u64 = 3 * 1024 * 1024;
const MAX_MEDIA: u64 = 6 * 1024 * 1024;
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) RobsAICockpit/0.4 (link preview)";

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub url: String,
    pub title: String,
    pub description: String,
    pub image: Option<String>,
    pub site: String,
    /// The first paragraphs of the page, plain text.
    pub text: String,
}

/// Only public web addresses: no local files, no localhost or private networks.
pub fn check_url(u: &str) -> Result<String, String> {
    let u = u.trim();
    let rest = u.strip_prefix("https://").or_else(|| u.strip_prefix("http://")).ok_or("Only http and https links")?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("").rsplit('@').next().unwrap_or("");
    let host = host.trim_start_matches('[').split(']').next().unwrap_or(host);
    let host = if host.contains(':') && !host.contains("::") { host.split(':').next().unwrap_or(host) } else { host };
    let h = host.to_lowercase();
    if h.is_empty() || !h.contains('.') && h != "::1" {
        return Err("Not a public address".into());
    }
    let private = h == "localhost"
        || h.ends_with(".localhost")
        || h.ends_with(".local")
        || h == "::1"
        || h.starts_with("127.")
        || h.starts_with("10.")
        || h.starts_with("192.168.")
        || h.starts_with("169.254.")
        || h.starts_with("0.")
        || (h.starts_with("172.") && h.split('.').nth(1).and_then(|n| n.parse::<u8>().ok()).is_some_and(|n| (16..=31).contains(&n)));
    if private {
        return Err("Local and private network addresses are not fetched".into());
    }
    Ok(u.to_string())
}

/// The address of a browser card on the board (`browser::dock`): everything `check_url` lets through, plus
/// the machine's own dev server — `http://localhost:<port>`, `http://127.0.0.1:<port>`, `http://[::1]:<port>`
/// (the port is required: a dev server always has one). Nothing else local, no `file:`. Not for
/// fetching: `check_url` stays the border of the web search and the link previews.
pub fn check_dock_url(u: &str) -> Result<String, String> {
    let t = u.trim();
    if let Some(rest) = t.strip_prefix("http://") {
        let authority = rest.split(['/', '?', '#']).next().unwrap_or("").to_lowercase();
        let host_port = if let Some(v6) = authority.strip_prefix("[::1]:") { Some(("::1", v6)) } else { authority.split_once(':') };
        if let Some((host, port)) = host_port {
            let port_ok = !port.is_empty() && port.len() <= 5 && port.bytes().all(|b| b.is_ascii_digit()) && port.parse::<u16>().is_ok_and(|p| p > 0);
            if matches!(host, "localhost" | "127.0.0.1" | "::1") && port_ok {
                return Ok(t.to_string());
            }
        }
    }
    check_url(u)
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(15))).http_status_as_error(false).max_redirects(5).build().new_agent()
}

/// GET → (final url, content type, body), at most `max` bytes.
fn get(url: &str, max: u64) -> Result<(String, String, Vec<u8>), String> {
    let url = check_url(url)?;
    let resp = agent().get(&url).header("User-Agent", UA).header("Accept-Language", "de,en;q=0.8").call().map_err(|e| format!("Could not load {url}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("{url}: HTTP {}", resp.status()));
    }
    let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_lowercase();
    let mut body = Vec::new();
    resp.into_body().into_with_config().limit(max).reader().take(max).read_to_end(&mut body).map_err(|e| format!("Download interrupted: {e}"))?;
    Ok((url, ct, body))
}

static META: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?is)<meta\b([^>]*)>").unwrap());
static ATTR: Lazy<Regex> = Lazy::new(|| Regex::new(r#"(?is)([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')"#).unwrap());
static TITLE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());
static DROP: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?is)<(script|style|noscript|nav|footer|header|aside|form|svg)\b.*?</\s*(script|style|noscript|nav|footer|header|aside|form|svg)\s*>").unwrap());
static PARA: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?is)<p\b[^>]*>(.*?)</p>").unwrap());
static TAG: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?s)<[^>]+>").unwrap());
static NUM_ENTITY: Lazy<Regex> = Lazy::new(|| Regex::new(r"&#(x?[0-9a-fA-F]+);").unwrap());

pub fn decode_entities(s: &str) -> String {
    let s = NUM_ENTITY.replace_all(s, |c: &regex::Captures| {
        let v = &c[1];
        let n = if let Some(h) = v.strip_prefix('x').or_else(|| v.strip_prefix('X')) { u32::from_str_radix(h, 16).ok() } else { v.parse().ok() };
        n.and_then(char::from_u32).map(String::from).unwrap_or_default()
    });
    s.replace("&nbsp;", " ").replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

fn clean(s: &str) -> String {
    decode_entities(&TAG.replace_all(s, " ")).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `href` relative to `base` → absolute URL.
pub fn resolve(base: &str, href: &str) -> String {
    let href = href.trim();
    if href.starts_with("http://") || href.starts_with("https://") {
        return href.to_string();
    }
    let scheme_end = base.find("://").map(|i| i + 3).unwrap_or(0);
    let scheme = &base[..scheme_end.saturating_sub(3)];
    if let Some(h) = href.strip_prefix("//") {
        return format!("{scheme}://{h}");
    }
    let origin_end = base[scheme_end..].find('/').map(|i| i + scheme_end).unwrap_or(base.len());
    let origin = &base[..origin_end];
    if href.starts_with('/') {
        return format!("{origin}{href}");
    }
    let path = &base[..base.split(['?', '#']).next().unwrap_or(base).len()];
    let dir = match path.rfind('/') {
        Some(i) if i >= origin_end => &path[..=i],
        _ => return format!("{origin}/{href}"),
    };
    format!("{dir}{href}")
}

/// Title, description, picture and first paragraphs of an HTML page (pure, unit tested).
pub fn parse_preview(url: &str, html: &str) -> Preview {
    let mut meta = std::collections::HashMap::<String, String>::new();
    for m in META.captures_iter(html) {
        let mut key = None;
        let mut content = None;
        for a in ATTR.captures_iter(&m[1]) {
            let name = a[1].to_lowercase();
            let val = a.get(2).or_else(|| a.get(3)).map(|v| v.as_str().to_string()).unwrap_or_default();
            match name.as_str() {
                "property" | "name" => key = Some(val.to_lowercase()),
                "content" => content = Some(val),
                _ => {}
            }
        }
        if let (Some(k), Some(c)) = (key, content) {
            meta.entry(k).or_insert(c);
        }
    }
    let pick = |keys: &[&str]| keys.iter().find_map(|k| meta.get(*k)).map(|v| decode_entities(v).trim().to_string()).filter(|v| !v.is_empty());
    let title = pick(&["og:title", "twitter:title"]).or_else(|| TITLE.captures(html).map(|c| clean(&c[1]))).unwrap_or_default();
    let description = pick(&["og:description", "description", "twitter:description"]).unwrap_or_default();
    let image = pick(&["og:image", "og:image:url", "twitter:image", "twitter:image:src"]).map(|i| resolve(url, &i));
    let host = url.split("://").nth(1).unwrap_or(url).split('/').next().unwrap_or("").trim_start_matches("www.").to_string();
    let site = pick(&["og:site_name"]).unwrap_or(host);
    let body = DROP.replace_all(html, " ");
    let mut text = String::new();
    for p in PARA.captures_iter(&body) {
        let t = clean(&p[1]);
        if t.chars().count() < 40 {
            continue;
        }
        if !text.is_empty() {
            text.push_str("\n\n");
        }
        text.push_str(&t);
        if text.chars().count() > 1400 {
            break;
        }
    }
    let text: String = text.chars().take(1600).collect();
    Preview { url: url.to_string(), title: title.chars().take(200).collect(), description: description.chars().take(500).collect(), image, site, text }
}

pub fn preview(url: &str) -> Result<Preview, String> {
    let (final_url, ct, body) = get(url, MAX_PAGE)?;
    if !ct.is_empty() && !ct.contains("html") && !ct.contains("xml") {
        let host = final_url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("").to_string();
        return Ok(Preview { url: final_url.clone(), title: final_url.rsplit('/').next().unwrap_or(&final_url).to_string(), site: host, image: ct.starts_with("image/").then(|| final_url.clone()), ..Default::default() });
    }
    Ok(parse_preview(&final_url, &String::from_utf8_lossy(&body)))
}

/// A picture as `data:` URL (images only, at most 6 MB).
pub fn media(url: &str) -> Result<String, String> {
    let (_, ct, body) = get(url, MAX_MEDIA)?;
    let mime = ct.split(';').next().unwrap_or("").trim().to_string();
    if !mime.starts_with("image/") || mime.contains("svg") {
        return Err(format!("Not a picture ({})", if mime.is_empty() { "unknown type" } else { &mime }));
    }
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&body)))
}

/// One web search result.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

static HIT: Lazy<Regex> = Lazy::new(|| Regex::new(r#"(?is)<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>"#).unwrap());
static SNIPPET: Lazy<Regex> = Lazy::new(|| Regex::new(r#"(?is)<a[^>]*class="result__snippet"[^>]*>(.*?)</a>"#).unwrap());

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Results of DuckDuckGo's HTML page (pure, unit tested): the real address behind the redirect.
pub fn parse_search(html: &str) -> Vec<SearchHit> {
    let snippets: Vec<String> = SNIPPET.captures_iter(html).map(|c| clean(&c[1])).collect();
    HIT.captures_iter(html)
        .enumerate()
        .filter_map(|(i, c)| {
            let href = decode_entities(&c[1]);
            let url = match href.split("uddg=").nth(1) {
                Some(rest) => percent_decode(rest.split('&').next().unwrap_or("")),
                None if href.starts_with("http") => href.clone(),
                None => return None,
            };
            // ads point back to duckduckgo
            if !url.starts_with("http") || url.contains("duckduckgo.com/y.js") {
                return None;
            }
            Some(SearchHit { title: clean(&c[2]), url, snippet: snippets.get(i).cloned().unwrap_or_default() })
        })
        .take(8)
        .collect()
}

/// Search the web (DuckDuckGo, no account): at most 8 results.
pub fn search(query: &str) -> Result<Vec<SearchHit>, String> {
    let q = query.trim();
    if q.is_empty() || q.len() > 300 {
        return Err("Nothing to search for".into());
    }
    let url = format!("https://html.duckduckgo.com/html/?q={}", q.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>());
    let (_, _, body) = get(&url, MAX_PAGE)?;
    Ok(parse_search(&String::from_utf8_lossy(&body)))
}

/// One picture found for the board (a free picture with its credit).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImageHit {
    pub title: String,
    /// the picture itself, scaled for a card (a direct image address)
    pub url: String,
    /// the page it comes from (credit, licence, full size)
    pub page: String,
    pub credit: String,
    pub license: String,
}

fn url_encode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// The pictures in an answer of Wikimedia Commons' search (pure, unit tested): best match first,
/// photos and drawings only, each with who made it and its licence.
pub fn parse_images(json: &str) -> Vec<ImageHit> {
    let v: serde_json::Value = match serde_json::from_str(json) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let Some(pages) = v["query"]["pages"].as_object() else { return Vec::new() };
    let mut hits: Vec<(i64, ImageHit)> = pages
        .values()
        .filter_map(|p| {
            let info = &p["imageinfo"][0];
            let mime = info["mime"].as_str().unwrap_or("");
            if !matches!(mime, "image/jpeg" | "image/png" | "image/webp" | "image/gif") {
                return None;
            }
            let url = info["thumburl"].as_str().or_else(|| info["url"].as_str())?.to_string();
            let meta = |k: &str| clean(info["extmetadata"][k]["value"].as_str().unwrap_or(""));
            let name = p["title"].as_str().unwrap_or("").trim_start_matches("File:");
            let title = name.rsplit_once('.').map(|(a, _)| a).unwrap_or(name).replace('_', " ");
            Some((
                p["index"].as_i64().unwrap_or(i64::MAX),
                ImageHit {
                    title: title.chars().take(120).collect(),
                    url,
                    page: info["descriptionurl"].as_str().unwrap_or("").to_string(),
                    credit: meta("Artist").chars().take(80).collect(),
                    license: meta("LicenseShortName").chars().take(40).collect(),
                },
            ))
        })
        .collect();
    hits.sort_by_key(|(i, _)| *i);
    hits.into_iter().map(|(_, h)| h).take(8).collect()
}

/// Find free pictures for a few words (Wikimedia Commons, no account): at most 8, best first.
pub fn image_search(query: &str) -> Result<Vec<ImageHit>, String> {
    let q = query.split_whitespace().collect::<Vec<_>>().join(" ");
    if q.is_empty() || q.len() > 200 {
        return Err("Nothing to search for".into());
    }
    let search = |s: &str| -> Result<Vec<ImageHit>, String> {
        let url = format!(
            "https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=16&gsrsearch={}&prop=imageinfo&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=960&iiextmetadatafilter=Artist%7CLicenseShortName",
            url_encode(s)
        );
        let (_, _, body) = get(&url, MAX_PAGE)?;
        Ok(parse_images(&String::from_utf8_lossy(&body)))
    };
    // Commons' "Quality images" are the reviewed good photos — searched by the motif alone ("cute
    // kitten baby" → "kitten baby"); a miss there is no failure, the plain search follows
    let core = motif_words(&q);
    let quality = if core.is_empty() { Vec::new() } else { search(&format!("{} filetype:bitmap incategory:\"Quality_images\"", core.join(" "))).unwrap_or_default() };
    let plain = search(&format!("{q} filetype:bitmap")).unwrap_or_default();
    // Commons knows few pictures of unusual motifs ("green pig", "robot cooking"): then Openverse
    // (Flickr and other open collections, no account) is asked too
    // asked whenever no title says the motif as such ("Green Pig …" — not "Pig car park, Tinsley Green")
    let said = plain.iter().chain(quality.iter()).any(|h| motif_tier(&h.title, &core) == 3);
    let extra = if !said { openverse(&q).unwrap_or_default() } else { Vec::new() };
    if quality.is_empty() && plain.is_empty() && extra.is_empty() {
        return Err("No picture found".into());
    }
    Ok(rank_images(quality, [plain, extra].concat(), &core))
}

/// Pictures from Openverse (open licences, mostly Flickr) for a few words: the small preview, the
/// page it comes from, who made it and its licence. Pure parse below, unit tested.
pub fn openverse(query: &str) -> Result<Vec<ImageHit>, String> {
    let url = format!("https://api.openverse.org/v1/images/?q={}&page_size=12&mature=false", url_encode(query));
    let (_, _, body) = get(&url, MAX_PAGE)?;
    Ok(parse_openverse(&String::from_utf8_lossy(&body)))
}

pub fn parse_openverse(json: &str) -> Vec<ImageHit> {
    let v: serde_json::Value = match serde_json::from_str(json) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let Some(list) = v["results"].as_array() else { return Vec::new() };
    list.iter()
        .filter_map(|r| {
            let url = r["thumbnail"].as_str().or_else(|| r["url"].as_str())?.to_string();
            if !url.starts_with("https://") {
                return None;
            }
            let licence = r["license"].as_str().unwrap_or("").to_uppercase();
            let version = r["license_version"].as_str().unwrap_or("");
            let license = match (licence.as_str(), version) {
                ("", _) => String::new(),
                ("CC0" | "PDM", _) => licence.clone(),
                (l, v) => format!("CC {l} {v}").trim().to_string(),
            };
            Some(ImageHit {
                title: clean(r["title"].as_str().unwrap_or("")).chars().take(120).collect(),
                url,
                page: r["foreign_landing_url"].as_str().unwrap_or("").to_string(),
                credit: clean(r["creator"].as_str().unwrap_or("")).chars().take(80).collect(),
                license: license.chars().take(40).collect(),
            })
        })
        .take(8)
        .collect()
}

/// Words that only colour a request for a picture ("cute", "nice", "photo of"): the motif is the rest.
const FILLER: &[&str] = &[
    "a", "an", "the", "of", "and", "with", "in", "on", "cute", "nice", "beautiful", "pretty", "lovely", "sweet", "funny", "adorable", "little", "small", "big",
    "great", "cool", "photo", "picture", "image", "pic", "foto", "bild", "süß", "süße", "süßes", "schön", "schöne", "schönes", "ein", "eine", "einer", "von",
];

/// The motif of a picture request: its words without filler, lower case. Pure.
pub fn motif_words(query: &str) -> Vec<String> {
    query
        .split(|c: char| !c.is_alphanumeric())
        .map(|w| w.to_lowercase())
        .filter(|w| w.chars().count() >= 3 && !FILLER.contains(&w.as_str()))
        .collect()
}

/// How many motif words a picture's title names ("kittens" counts for "kitten"). Pure.
fn motif_hits(title: &str, motif: &[String]) -> usize {
    let t = title.to_lowercase();
    motif
        .iter()
        .filter(|w| {
            // (by characters: a word may end in ä, ö, ü)
            let n = w.chars().count();
            t.contains(w.as_str()) || (n > 4 && t.contains(&w.chars().take(n - 1).collect::<String>()))
        })
        .count()
}

/// Best pictures first (pure, unit tested): reviewed "Quality images" whose title names the motif,
/// then plain results that name it, then the rest of the plain results. A quality image that does
/// not name the motif is dropped — the category search wanders off on rare words ("green pig").
pub fn rank_images(quality: Vec<ImageHit>, plain: Vec<ImageHit>, motif: &[String]) -> Vec<ImageHit> {
    // (tier, a reviewed quality image, the picture) — sorted stably: the title that says the motif
    // as such first, then one with all its words, then one with some; quality before plain in a tier
    let mut all: Vec<(u8, bool, ImageHit)> = quality.into_iter().filter(|h| motif_tier(&h.title, motif) > 0).take(4).map(|h| (motif_tier(&h.title, motif), true, h)).collect();
    all.extend(plain.into_iter().map(|h| (if motif.is_empty() { 3 } else { motif_tier(&h.title, motif) }, false, h)));
    all.sort_by_key(|(tier, good, _)| (std::cmp::Reverse(*tier), !*good));
    let mut out: Vec<ImageHit> = Vec::new();
    for (_, _, h) in all {
        if !out.iter().any(|o| o.url == h.url) {
            out.push(h);
        }
    }
    out.truncate(8);
    out
}

/// How well a title names the motif: 3 = the motif words as one phrase ("Green Pig in Pixelmator"),
/// 2 = all of them somewhere, 1 = some, 0 = none. Pure.
fn motif_tier(title: &str, motif: &[String]) -> u8 {
    if motif.is_empty() {
        return 0;
    }
    let hits = motif_hits(title, motif);
    let flat: String = title.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    if flat.contains(&motif.join(" ")) || (motif.len() == 1 && hits == 1) {
        3
    } else if hits == motif.len() {
        2
    } else {
        u8::from(hits > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_results_come_with_their_real_address() {
        let html = r#"<div><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwasi.dev%2F&amp;rut=abc">WASI &amp; <b>WebAssembly</b></a>
            <a class="result__snippet" href="x">The <b>WebAssembly</b> System Interface</a></div>
            <div><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Ad</a><a class="result__snippet">ad</a></div>"#;
        assert_eq!(parse_search(html), vec![SearchHit { title: "WASI & WebAssembly".into(), url: "https://wasi.dev/".into(), snippet: "The WebAssembly System Interface".into() }]);
    }

    #[test]
    fn openverse_results_come_with_credit_and_licence() {
        let json = r#"{"results":[
            {"title":"Green Pig in Pixelmator","url":"https://live.staticflickr.com/1/a_b.jpg","thumbnail":"https://api.openverse.org/v1/images/x/thumb/","creator":"thethreesisters","license":"by","license_version":"2.0","foreign_landing_url":"https://www.flickr.com/photos/1/2"},
            {"title":"Old stamp","url":"http://insecure.example/a.jpg","creator":"","license":"cc0","license_version":"1.0","foreign_landing_url":""}]}"#;
        let hits = parse_openverse(json);
        assert_eq!(hits.len(), 1);
        assert_eq!((hits[0].url.as_str(), hits[0].license.as_str(), hits[0].credit.as_str()), ("https://api.openverse.org/v1/images/x/thumb/", "CC BY 2.0", "thethreesisters"));
        assert!(parse_openverse("nope").is_empty() && parse_openverse("{}").is_empty());
    }

    #[test]
    fn good_photos_of_the_motif_come_first() {
        let hit = |t: &str| ImageHit { title: t.into(), url: format!("https://u/{t}.jpg"), page: String::new(), credit: String::new(), license: String::new() };
        assert_eq!(motif_words("cute kitten baby"), vec!["kitten", "baby"]);
        assert_eq!(motif_words("ein süßes Foto von Katzen"), vec!["katzen"]);
        let motif = motif_words("cute kitten");
        let ranked = rank_images(
            vec![hit("Jakarta Merdeka Square"), hit("Oriental shorthair kitten"), hit("1-month-old kittens 32")],
            vec![hit("Halloween party"), hit("Baby cute cat"), hit("Kitten on a bed"), hit("Oriental shorthair kitten")],
            &motif,
        );
        let titles: Vec<&str> = ranked.iter().map(|h| h.title.as_str()).collect();
        assert_eq!(titles, vec!["Oriental shorthair kitten", "1-month-old kittens 32", "Kitten on a bed", "Halloween party", "Baby cute cat"]);
        // a quality search that wandered off: only the plain results
        let pig = rank_images(vec![hit("Münster Albachten Molchschleuse")], vec![hit("Green pig toy")], &motif_words("green pig"));
        assert_eq!(pig.iter().map(|h| h.title.as_str()).collect::<Vec<_>>(), vec!["Green pig toy"]);
        // the motif as a phrase beats a title that only has both words somewhere
        let park = rank_images(vec![], vec![hit("The Parsons Pig car park, Tinsley Green"), hit("Green Pig in Pixelmator"), hit("A pig")], &motif_words("green pig"));
        assert_eq!(park.iter().map(|h| h.title.as_str()).collect::<Vec<_>>(), vec!["Green Pig in Pixelmator", "The Parsons Pig car park, Tinsley Green", "A pig"]);
    }

    #[test]
    fn pictures_come_best_first_with_their_credit() {
        let json = r#"{"query":{"pages":{
            "7":{"title":"File:Cat_on_a_wall.jpg","index":2,"imageinfo":[{"thumburl":"https://upload.wikimedia.org/t/960px-Cat_on_a_wall.jpg","url":"https://upload.wikimedia.org/Cat_on_a_wall.jpg","descriptionurl":"https://commons.wikimedia.org/wiki/File:Cat_on_a_wall.jpg","mime":"image/jpeg","extmetadata":{"Artist":{"value":"<a href=\"x\">Ann &amp; Bo</a>"},"LicenseShortName":{"value":"CC BY-SA 4.0"}}}]},
            "3":{"title":"File:Kitten.png","index":1,"imageinfo":[{"url":"https://upload.wikimedia.org/Kitten.png","descriptionurl":"https://commons.wikimedia.org/wiki/File:Kitten.png","mime":"image/png"}]},
            "9":{"title":"File:Cat.svg","index":0,"imageinfo":[{"url":"https://upload.wikimedia.org/Cat.svg","mime":"image/svg+xml"}]}}}}"#;
        let hits = parse_images(json);
        assert_eq!(hits.iter().map(|h| h.title.as_str()).collect::<Vec<_>>(), vec!["Kitten", "Cat on a wall"]);
        assert_eq!(hits[0].url, "https://upload.wikimedia.org/Kitten.png");
        assert_eq!((hits[1].url.as_str(), hits[1].credit.as_str(), hits[1].license.as_str()), ("https://upload.wikimedia.org/t/960px-Cat_on_a_wall.jpg", "Ann & Bo", "CC BY-SA 4.0"));
        assert!(parse_images("not json").is_empty() && parse_images("{}").is_empty());
    }

    #[test]
    fn only_public_web_addresses() {
        assert!(check_url("https://developer.mozilla.org/en-US/docs/WebAssembly").is_ok());
        assert!(check_url("http://example.com:8080/x").is_ok());
        for bad in ["file:///C:/x", "ftp://a.b", "http://localhost:3000", "http://127.0.0.1/", "http://192.168.1.1", "http://10.0.0.8/admin", "http://172.20.0.1", "http://[::1]/", "https://intranet"] {
            assert!(check_url(bad).is_err(), "{bad}");
        }
        assert!(check_url("http://172.40.0.1").is_ok(), "172.40 is public");
    }

    #[test]
    fn a_browser_card_may_show_the_local_dev_server() {
        for ok in ["http://localhost:3000", "http://localhost:5173/", "http://127.0.0.1:8080/index.html?x=1#top", "http://[::1]:4321/", "  http://LOCALHOST:3000/a  ", "http://localhost:65535"] {
            assert_eq!(check_dock_url(ok).as_deref(), Ok(ok.trim()), "{ok}");
        }
        // the public web as before
        assert!(check_dock_url("https://developer.mozilla.org/").is_ok());
        assert!(check_dock_url("http://example.com:8080/x").is_ok());
    }

    #[test]
    fn a_browser_card_may_not_show_anything_else_local() {
        for bad in [
            "http://localhost", "http://localhost/", "http://127.0.0.1", "http://[::1]", "http://[::1]/x",
            "http://localhost:", "http://localhost:0", "http://localhost:70000", "http://localhost:80a", "http://localhost:3000.evil.example",
            "https://localhost:3000", "http://evil.example@localhost:3000", "http://user:pw@127.0.0.1:3000",
            "http://127.0.0.2:3000", "http://0.0.0.0:3000", "http://192.168.1.1:80", "http://10.0.0.8:3000", "http://172.20.0.1:8080", "http://intranet:3000", "http://app.localhost:3000", "http://printer.local:631",
            "file:///C:/site/index.html", "ftp://a.b", "javascript:alert(1)", "data:text/html,hi", "",
        ] {
            assert!(check_dock_url(bad).is_err(), "{bad}");
        }
        // the search border is untouched
        for local in ["http://localhost:3000", "http://127.0.0.1:5173", "http://[::1]:8080"] {
            assert!(check_url(local).is_err(), "{local} stays closed for search and previews");
        }
    }

    #[test]
    fn links_resolve_against_the_page() {
        assert_eq!(resolve("https://a.com/docs/page.html?x=1", "img/p.png"), "https://a.com/docs/img/p.png");
        assert_eq!(resolve("https://a.com/docs/page", "/static/p.png"), "https://a.com/static/p.png");
        assert_eq!(resolve("https://a.com", "p.png"), "https://a.com/p.png");
        assert_eq!(resolve("https://a.com/x", "//cdn.b.com/p.png"), "https://cdn.b.com/p.png");
        assert_eq!(resolve("https://a.com/x", "https://c.com/p.png"), "https://c.com/p.png");
    }

    #[test]
    fn preview_reads_meta_tags_and_paragraphs() {
        let html = r#"<html><head><title>Fallback &amp; title</title>
            <meta content="WebAssembly – MDN" property="og:title">
            <meta property='og:description' content='A low-level assembly-like language &#8212; fast.'>
            <meta property="og:image" content="/img/wasm.png"><meta property="og:site_name" content="MDN"></head>
            <body><nav><p>Menu menu menu menu menu menu menu menu menu menu</p></nav>
            <p>Short.</p><p>WebAssembly is a type of code that can be run in modern web browsers and provides new features.</p>
            <script>var x = "<p>not this paragraph at all, it is inside a script tag</p>";</script></body></html>"#;
        let p = parse_preview("https://developer.mozilla.org/en-US/docs/WebAssembly", html);
        assert_eq!(p.title, "WebAssembly – MDN");
        assert_eq!(p.description, "A low-level assembly-like language — fast.");
        assert_eq!(p.image.as_deref(), Some("https://developer.mozilla.org/img/wasm.png"));
        assert_eq!(p.site, "MDN");
        assert_eq!(p.text, "WebAssembly is a type of code that can be run in modern web browsers and provides new features.");
        let bare = parse_preview("https://www.example.com/a", "<title> Hi  there </title>");
        assert_eq!((bare.title.as_str(), bare.site.as_str(), bare.image), ("Hi there", "example.com", None));
    }
}
