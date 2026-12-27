"use strict";
// What a link to the page shows (title, description, picture) and where the page that says "not found" points. Used by webpack.config.js when it writes
// dist/, tested by scripts/test_static_site.js (docs/design/static-site.md, "Titles, previews and 404").
//
// A link preview is read by a program that does not run the page and wants an absolute address for the picture, which a page that works under any
// sub-path cannot know. So dist/ is written in two forms: with no PAGES_BASE_URL every address is relative (the page works from any folder, the test finds the picture
// by its address from the page), and with PAGES_BASE_URL (".github/workflows/pages.yml" gives it the address GitHub Pages will serve the site from) the picture,
// the address of the page and the link in 404.html are absolute. 404.html is served for any missing address, at that address, so its link cannot be relative.
const IMAGE = { file: "og.jpg", type: "image/jpeg", width: 1200, height: 630, alt: "A 3D footwear warehouse seen from above: racks, pickers, packing benches and the yard" };
const NAME = "3D WMS Simulator";
// English: a static tag cannot follow the visitor's language
const PAGES = {
  // the simulator is the front page; "My orders" is its function that takes an order file
  "": { description: "Watch a footwear warehouse work through a public order dataset in 3D: pickers, packers and forklifts in the aisles. Put your own orders in to see how many people they need. Runs in your browser." },
  "ask/": { description: "Drop in your order file and see what happens before you hire people or move shelves: how many pickers a day needs and when the last order is packed. Your file stays in your browser." },
};
// The sign of the site (src/static/favicon.svg, drawn by us; the PNG is for the home screen of a phone, scripts/make_favicon.py), by an address relative to the page.
const icons = (up) => [`<link rel="icon" type="image/svg+xml" href="${up}favicon.svg">`, `<link rel="apple-touch-icon" sizes="180x180" href="${up}apple-touch-icon.png">`];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The public address the site will have, with its closing slash, or null (the build then stays relative). */
function siteFrom(value) {
  if (value === undefined || value === "") return null;
  let u;
  try { u = new URL(String(value)); } catch { throw Error(`PAGES_BASE_URL "${value}" is not an address`); }
  if (!/^https?:$/.test(u.protocol) || u.search || u.hash) throw Error(`PAGES_BASE_URL "${value}" must be an http(s) address without a query or a fragment`);
  return u.href.endsWith("/") ? u.href : u.href + "/";
}

/** The head tags of the page at `dir` ("" for the root, "ask/"), added before </head>. The page's own <title> is used; a page without one is an error. */
function stamp(html, dir, site) {
  const own = PAGES[dir];
  if (!own) throw Error(`no preview text for ${dir}`);
  const title = /<title\b[^>]*>([^<]+)<\/title>/i.exec(html);
  if (!title) throw Error(`${dir}index.html has no <title>`);
  if (/property=["']og:/.test(html)) throw Error(`${dir}index.html already has Open Graph tags`);
  const up = "../".repeat(dir.split("/").filter(Boolean).length), image = site ? site + IMAGE.file : up + IMAGE.file;
  const tags = [
    ...(/rel=["'](?:shortcut )?icon["']/i.test(html) ? [] : icons(up)),
    ...(/<meta\b[^>]*\bname=["']description["']/i.test(html) ? [] : [`<meta name="description" content="${esc(own.description)}">`]),
    ...(site ? [`<link rel="canonical" href="${esc(site + dir)}">`, `<meta property="og:url" content="${esc(site + dir)}">`] : []),
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${NAME}">`,
    `<meta property="og:title" content="${esc(title[1].trim())}">`,
    `<meta property="og:description" content="${esc(own.description)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:image:type" content="${IMAGE.type}">`,
    `<meta property="og:image:width" content="${IMAGE.width}">`,
    `<meta property="og:image:height" content="${IMAGE.height}">`,
    `<meta property="og:image:alt" content="${esc(IMAGE.alt)}">`,
    `<meta property="og:locale" content="en_US">`,
    `<meta property="og:locale:alternate" content="ko_KR">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ];
  if (!/<\/head>/i.test(html)) throw Error(`${dir}index.html has no </head>`);
  return html.replace(/<\/head>/i, () => "  " + tags.join("\n  ") + "\n</head>");
}

/** 404.html from its template: the links to the simulator and to "My orders", and the sign, are the site's address, or "/" when it is not known (a site at the root of its host). */
function notFound(template, site) {
  if (!template.includes("__SITE__")) throw Error("404.html has no __SITE__ to fill");
  return template.replace(/__SITE__/g, () => site || "/");
}

module.exports = { IMAGE, NAME, PAGES, siteFrom, stamp, notFound };
