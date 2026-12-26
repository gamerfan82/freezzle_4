import { readFileSync, writeFileSync } from "node:fs";

const jobs = [];

function job(file, edits, { all = false } = {}) {
  jobs.push({ file, edits, all });
}

// --- detailRoute: every API href moves to the legacy route -------------------
const routeFile = "tests/feed/detailRoute.test.ts";
{
  let source = readFileSync(routeFile, "utf8");
  source = source.split("/listing/").join("/car/");
  source = source
    .replace(
      'test("a public API listing resolves through its slug, not its UUID"',
      'test("a public API listing resolves through its slug at /car, not its UUID"',
    )
    .replace(
      'test("an API card opens its public slug page, not the local detail route"',
      'test("an API card opens /car/<slug>, never its UUID"',
    );
  writeFileSync(routeFile, source);
}

job("tests/feed/cardTarget.test.ts", [
  ['test("an API card opens its public slug page, not the local detail route"', 'test("an API card opens /car/<slug>, never its UUID or a local id"'],
  ['assert.deepEqual(target, { kind: "link", href: "/listing/peugeot-206-1402" });', 'assert.deepEqual(target, { kind: "link", href: "/car/peugeot-206-1402" });'],
  ['assert.equal(target.href, "/listing/peugeot-206-1402");\n  assert.ok(!JSON.stringify(target).includes(LISTING_UUID));\n  assert.ok(!(target.href ?? "").startsWith("/car/"));', 'assert.equal(target.href, "/car/peugeot-206-1402");\n  assert.ok(!JSON.stringify(target).includes(LISTING_UUID));'],
]);

job("tests/feed/listingActions.test.ts", [
  [
    "  // The card is a real link now, but only to its `/listing/<slug>` page.\n  const hrefs = [...markup.matchAll(/<a\\s[^>]*href=\"([^\"]+)\"/g)].map((match) => match[1]);\n  assert.ok(hrefs.length > 0, \"the card links to its public detail page\");\n  for (const href of hrefs) {\n    assert.equal(href, \"/listing/peugeot-206-1402\", `unexpected href: ${href}`);\n  }\n  assert.ok(!markup.includes('href=\"tel:'));\n  assert.ok(!markup.includes('href=\"/car/'));",
    "  // The card is a real link now, but only to its `/car/<slug>` page.\n  const hrefs = [...markup.matchAll(/<a\\s[^>]*href=\"([^\"]+)\"/g)].map((match) => match[1]);\n  assert.ok(hrefs.length > 0, \"the card links to its public detail page\");\n  for (const href of hrefs) {\n    assert.equal(href, \"/car/peugeot-206-1402\", `unexpected href: ${href}`);\n  }\n  assert.ok(!markup.includes('href=\"tel:'));\n  assert.ok(!markup.includes(LISTING_UUID));",
  ],
]);

job("tests/feed/favoritesPanels.test.ts", [
  ['  return `/listing/samand-1396?from=${origin}`;', '  return `/car/samand-1396?from=${origin}`;'],
  [
    '  assert.equal(container.querySelectorAll(\'a[href^="/car/"]\').length, 0, `${label}: no local route`);\n',
    "",
  ],
]);

const publicSurfacesOld = `test("/car/[id] sends a local id to not-found and keeps the static catalogue", async () => {
  seedLocal();
  const isNotFound = (error: unknown): boolean => {
    const digest = String((error as { digest?: string })?.digest ?? "");
    return digest.includes("404") || /NOT_FOUND/.test(digest);
  };
  await assert.rejects(
    CarDetailPage({ params: Promise.resolve({ id: LOCAL_ID }) }),
    (error: unknown) => isNotFound(error),
  );

  // Any id the catalogue does not resolve is the same not-found, never a local
  // listing that happens to share the storage key.
  await assert.rejects(
    CarDetailPage({ params: Promise.resolve({ id: "unknown-listing-id" }) }),
    (error: unknown) => isNotFound(error),
  );

  const page = readSource("app", "car", "[id]", "page.tsx");
  assert.ok(page.includes("notFound()"), "the route rejects unknown ids");
  assert.ok(page.includes("<CarDetailLoader"), "the static loader is still the view");

  const loader = readSource("components", "CarDetailLoader.tsx");
  assert.ok(!loader.includes("getMyListings"), "the loader reads no local records");
  assert.ok(!loader.includes("getPublicListingById"), "the loader projects nothing local");
  assert.ok(!loader.includes('"my-"'), "no local id prefix is special-cased");
});`;

const publicSurfacesNew = `test("/car/[id] resolves the backend slug and never a local record", async () => {
  seedLocal();

  // The route renders for any segment: the backend decides whether the slug is
  // public, so the page itself no longer rejects a local id from storage.
  const tree = await CarDetailPage({
    params: Promise.resolve({ id: LOCAL_ID }),
    searchParams: Promise.resolve({}),
  });
  assert.ok(tree, "the route renders the backend loader");

  const page = readSource("app", "car", "[id]", "page.tsx");
  assert.ok(page.includes("<CarDetailLoader slug={id}"), "the loader receives the route segment");
  assert.ok(!page.includes("getListingById"), "no local catalogue lookup");
  assert.ok(!page.includes("getMyListings"), "no local record lookup");

  const loader = readSource("components", "CarDetailLoader.tsx");
  assert.ok(loader.includes("fetchListingDetail"), "the loader reads the backend detail");
  assert.ok(!loader.includes("getMyListings"), "the loader reads no local records");
  assert.ok(!loader.includes("getPublicListingById"), "the loader projects nothing local");
  assert.ok(!loader.includes('"my-"'), "no local id prefix is special-cased");
});`;

job("tests/feed/publicSurfaces.test.ts", [[publicSurfacesOld, publicSurfacesNew]]);

job("tests/seller/panelServerListingDetail.test.ts", [
  ["  const publicHref = `/listing/${SLUG}`;", "  const publicHref = `/car/${SLUG}`;"],
  ["  assert.equal(hrefs(published.container).includes(`/listing/${UUID}`), false);", "  assert.equal(hrefs(published.container).includes(`/car/${UUID}`), false);"],
]);

job("tests/seller/panelServerListingMedia.test.ts", [
  [
    `container.querySelector('a[href="/listing/' + SLUG + '"]')`,
    `container.querySelector('a[href="/car/' + SLUG + '"]')`,
  ],
]);

job("tests/seller/sellerListingDetailModel.test.ts", [
  ["    `/listing/${SLUG}`,", "    `/car/${SLUG}`,"],
  ["    { href: `/listing/${SLUG}`, label: \"مشاهده صفحه عمومی آگهی\" },", "    { href: `/car/${SLUG}`, label: \"مشاهده صفحه عمومی آگهی\" },"],
  ["  assert.equal(detail.publicLink?.href, `/listing/${SLUG}`);", "  assert.equal(detail.publicLink?.href, `/car/${SLUG}`);"],
  ["  assert.equal(sellerListingDetailHref(detail.id).startsWith(\"/listing/\"), false);", "  assert.equal(sellerListingDetailHref(detail.id).startsWith(\"/car/\"), false);"],
]);

const failures = [];
for (const { file, edits } of jobs) {
  const raw = readFileSync(file, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  let source = raw.split("\r\n").join("\n");

  for (const [find, replace] of edits) {
    const first = source.indexOf(find);
    const last = source.lastIndexOf(find);
    if (first === -1) {
      failures.push(`${file}: MISSING ${find.slice(0, 60).replace(/\n/g, "⏎")}`);
      continue;
    }
    if (first !== last) {
      failures.push(`${file}: DUPLICATE ${find.slice(0, 60).replace(/\n/g, "⏎")}`);
      continue;
    }
    source = source.slice(0, first) + replace + source.slice(first + find.length);
  }

  writeFileSync(file, source.split("\n").join(eol));
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`updated ${jobs.length} test files`);
