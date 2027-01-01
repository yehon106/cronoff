// Writes one About page per language (about-he.html, ...) from about.html and i18n/about-LANG.json, and the hreflang links in about.html.
// Run from the repo root after changing either: node tools/make-lang-pages.mjs   (the pages are committed; the site has no build step)
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const SITE = "https://cronoff.vercel.app/";
const RTL = ["he", "ar", "fa"];
const NAMES = { en: "English", he: "עברית", ar: "العربية", fa: "فارسی", es: "Español", fr: "Français", de: "Deutsch", it: "Italiano", pt: "Português", nl: "Nederlands",
  pl: "Polski", ru: "Русский", uk: "Українська", tr: "Türkçe", hi: "हिन्दी", id: "Bahasa Indonesia", vi: "Tiếng Việt", zh: "简体中文", ja: "日本語", ko: "한국어" };
const LANGS = Object.keys(NAMES);
const file = (l) => (l === "en" ? "about.html" : "about-" + l + ".html");
const plain = (s) => s.replace(/<[^>]+>/g, "");
const attr = (s) => plain(s).replace(/&(?!\w+;|#)/g, "&amp;").replace(/"/g, "&quot;");

const need = (d, n, lang) => { if (!d[n]) throw new Error("i18n/about-" + lang + ".json has no text for data-a " + n); return d[n]; };

// canonical + hreflang, kept between two markers so it can be rewritten
function links(lang) {
  return ["<!-- lang-links -->", '<link rel="canonical" href="' + SITE + file(lang) + '">',
    ...LANGS.map((l) => '<link rel="alternate" hreflang="' + l + '" href="' + SITE + file(l) + '">'),
    '<link rel="alternate" hreflang="x-default" href="' + SITE + 'about.html">', "<!-- /lang-links -->"].join("\n");
}
const nav = () => '<!-- lang-nav --><p>' + LANGS.map((l) => '<a href="/' + file(l) + '" lang="' + l + '" hreflang="' + l + '">' + NAMES[l] + "</a>").join(" &middot; ") + "</p><!-- /lang-nav -->";

function put(html, tag, block, before) {
  const re = new RegExp("<!-- " + tag + " -->[\\s\\S]*?<!-- /" + tag + " -->");
  return re.test(html) ? html.replace(re, () => block) : html.replace(before, () => block + "\n" + before);
}

export function makeLangPages() {
  let en = fs.readFileSync("about.html", "utf8");
  en = put(put(en, "lang-links", links("en"), '<link rel="icon"'), "lang-nav", nav(), "</footer>");
  const out = [["about.html", en]];
  for (const lang of LANGS.slice(1)) {
    const d = JSON.parse(fs.readFileSync("i18n/about-" + lang + ".json", "utf8"));
    let h = put(en, "lang-links", links(lang), '<link rel="icon"');
    h = h.replace('<html lang="en">', '<html lang="' + lang + '" dir="' + (RTL.includes(lang) ? "rtl" : "ltr") + '">');
    h = h.replace(/<title>[\s\S]*?<\/title>/, () => "<title>" + plain(d[0]) + "</title>");
    h = h.replace(/(<meta (?:name|property)="(?:og:|twitter:)?description" content=")[^"]*(">)/g, (m, a, b) => a + attr(d[5]) + b);
    h = h.replace(/(<meta (?:property="og|name="twitter):title" content=")[^"]*(">)/g, (m, a, b) => a + attr(d[0]) + b);
    // translated text in place of every element that has a data-a number
    h = h.replace(/<(\w+)([^<>]*?) data-a="(\d+)"([^<>]*)>[\s\S]*?<\/\1>/g, (m, tag, a, n, b) => "<" + tag + a + b + ">" + need(d, n, lang) + "</" + tag + ">");
    h = h.replace(/(<meta property="og:url" content=")[^"]*(">)/, (m, a, b) => a + SITE + file(lang) + b);
    h = h.split('href="/"').join('href="/?lang=' + lang + '"');
    // the FAQ data for search engines, from the same translated questions and answers
    const faq = { "@context": "https://schema.org", "@type": "FAQPage", inLanguage: lang,
      mainEntity: [19, 21, 23, 25].map((i) => ({ "@type": "Question", name: plain(d[i]), acceptedAnswer: { "@type": "Answer", text: plain(d[i + 1]) } })) };
    h = h.replace(/(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/, (m, a, b) => a + "\n" + JSON.stringify(faq).replace(/</g, "\\u003c") + "\n" + b);
    h = h.replace(/<script>\n\/\* About page texts:[\s\S]*?<\/script>\n/, "");
    out.push([file(lang), h]);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const pages = makeLangPages();
  for (const [f, text] of pages) fs.writeFileSync(f, text);
  console.log("wrote " + pages.length + " pages");
}
