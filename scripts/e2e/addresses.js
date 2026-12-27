// Where the pages are, for every browser check (docs/design/static-site.md): the simulator is the front page, the root of the site; the people page ("My orders") is ask/ under it;
// 3d/ is a page that forwards to the root. The site's root is BASE_URL, or the default of the check (the port it serves on). One place, so that a move of a page is one edit.
"use strict";
const siteRoot = (fallback) => { const base = process.env.BASE_URL || fallback; return new URL(base.endsWith("/") ? base : base + "/"); };

/** The simulator, as a URL (its root: `new URL("?depot=RANDOM", simulator(...))` is a warehouse; depotUrl.js). */
const simulator = (fallback = "http://localhost:3001/") => siteRoot(fallback);
/** The people page ("My orders"). */
const people = (fallback = "http://localhost:3001/") => new URL("ask/", siteRoot(fallback));
/** The old address of the 3D page, which forwards to the root with the query and the hash kept. */
const oldThreeD = (fallback = "http://localhost:3001/") => new URL("3d/", siteRoot(fallback));

// What a page asks of its own address ("is this the simulator?"): the simulator is every page of the site that is not the people page or the forwarder.
const ON_PEOPLE = "location.pathname.endsWith('/ask/')";
const ON_SIMULATOR = "!location.pathname.endsWith('/ask/') && !location.pathname.endsWith('/3d/')";

// The same as paths under the site's root, for the checks that serve dist/ themselves and know only its host.
const PATHS = { simulator: "/", people: "/ask/", oldThreeD: "/3d/" };

module.exports = { simulator, people, oldThreeD, PATHS, ON_PEOPLE, ON_SIMULATOR };
