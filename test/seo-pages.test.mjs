import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const pages = [
  {
    slug: "psychometric-2027-new-format",
    title: "פסיכומטרי 2027 בפורמט החדש: מה השתנה",
  },
  {
    slug: "psychometric-april-2027-dates",
    title: "פסיכומטרי אפריל 2027: מועד והרשמה",
  },
  {
    slug: "psychometric-without-english",
    title: "פסיכומטרי בלי אנגלית: איך להתכונן",
  },
];

test("new SEO pages exist and contain no em or en dashes", function () {
  for (const page of pages) {
    const path = new URL("../" + page.slug + "/index.html", import.meta.url);
    assert.equal(existsSync(path), true, page.slug + " is missing");
    const html = readFileSync(path, "utf8");
    assert.equal(html.includes("\u2014"), false, page.slug + " has an em dash");
    assert.equal(html.includes("\u2013"), false, page.slug + " has an en dash");
    assert.match(html, new RegExp("<title>" + page.title + "</title>"));
    assert.match(html, /rel="canonical"/);
    assert.match(html, /application\/ld\+json/);
    assert.match(html, /"@type": "Article"/);
    assert.match(html, /"@type": "FAQPage"/);
    assert.match(html, new RegExp("mini/\\?ref=seo-" + page.slug));
    assert.match(html, /#diagnostic/);
    assert.match(html, /https:\/\/www\.nite\.org\.il\//);
    assert.equal(html.includes("אשמח"), false);
    assert.equal(html.includes("אל תפספסו"), false);
  }
});

test("sitemap lists the new public pages", function () {
  const sitemap = readFileSync(new URL("../sitemap.xml", import.meta.url), "utf8");
  for (const page of pages) {
    assert.match(sitemap, new RegExp("https://4t-nexus\\.github\\.io/psychometric-ai/" + page.slug + "/"));
  }
  assert.match(sitemap, /https:\/\/4t-nexus\.github\.io\/psychometric-ai\/practice\//);
});
