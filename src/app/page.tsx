import { Suspense } from "react";
import HomePage from "./HomeFeed";

/**
 * The homepage reads `?q=`, `?city=` and `?sort=` in the browser, so the server
 * must render it per request.
 *
 * Why (SORT-02 navigation bug): when this route was prerendered, a hard load of
 * `/?q=…` served the shell prerendered for `/`, and the client then hydrated a
 * route entry whose canonical URL was `/?q=…`. Any later change that only
 * changes the search (`?sort=…`, header search, the logo link to `/`) reused
 * that entry and wrote the old URL back with `replaceState`: the handler ran,
 * no request was sent, and the address bar never moved. A dynamic render keeps
 * the route tied to the real request, and each search gets its own entry.
 */
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[70vh] flex items-center justify-center text-[var(--muted)] text-sm">
          در حال بارگذاری...
        </div>
      }
    >
      <HomePage />
    </Suspense>
  );
}
