// /robots.txt: everything public may be indexed, the API may not.
"use strict";
const L = require("./_lib");
module.exports = (req, res) => {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600");
  res.end("User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: " + L.publicBase(req) + "/sitemap.xml\n");
};
