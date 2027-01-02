// /sitemap.xml for search engines. Built from the address people used, so it stays right if the site is renamed.
"use strict";
const L = require("./_lib");
const LANGS = "he ar fa es fr de it pt nl pl ru uk tr hi id vi zh ja ko".split(" ");
const PAGES = ["/", "/about.html", "/privacy.html", "/python-runner.html"].concat(LANGS.map((l) => "/about-" + l + ".html"));
// Set to the day the pages above last changed.
const UPDATED = "2027-01-02";
module.exports = (req, res) => {
  const base = L.publicBase(req);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600");
  res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    PAGES.map((p) => "  <url><loc>" + base + p + "</loc><lastmod>" + UPDATED + "</lastmod></url>").join("\n") + "\n</urlset>\n");
};
