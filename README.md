# zfb-example-reverse-proxy

Catch-all SSR reverse proxy example for zfb on Cloudflare Workers Static
Assets. Requests under `/proxy/...` are forwarded to `PROXY_ORIGIN`, with
method, path remainder, query string, and request body streamed to the
upstream origin.

## When to use this pattern

Use this when a zfb site needs to expose a small, trusted HTTP surface below
its own domain, such as a documentation mirror, a same-company API facade, or
an origin that must share the site's deployment boundary.

Do not use this as an open proxy. Keep the target origin fixed in
`wrangler.toml`, validate any user-controlled paths in real applications, and
avoid proxying personalized or private responses unless you also disable shared
edge caching.

## Upstream origin

`wrangler.toml` sets:

```toml
[vars]
PROXY_ORIGIN = "https://httpbingo.org"
```

`httpbingo.org` is a deterministic, httpbin-compatible origin with endpoints
that exercise the behaviors this example needs:

- `/anything/...` echoes the forwarded method, URL, query, and headers.
- `/redirect-to?url=/anything/redirect-target&status_code=302` emits a
  same-origin `Location` header for redirect rewriting.
- `/cookies/set?zfb_proxy_cookie=demo` emits `Set-Cookie`.
- `/response-headers?...` emits CSP, HSTS, and ordinary headers in one
  response.

## Route shape

The proxy route is `pages/proxy/[...path].tsx` and exports the required literal:

```tsx
export const prerender = false;
```

The catch-all route receives the path remainder after `/proxy/`. The helper
derives the upstream URL from the original request URL so percent-encoded path
segments and the query string are preserved exactly when forwarding.

Cloudflare Static Assets normally canonicalizes encoded slashes before a
dynamic route sees them. This example therefore uses selective Worker-first
routing for `/proxy/*` and a small route-aware entrypoint at
`cloudflare/worker-entry.mjs`. The entrypoint delegates to the current
adapter-generated Worker, masking its `ASSETS` binding only for proxy requests.
Ordinary files remain asset-first, and unmatched non-proxy requests still use
the adapter's styled-404 fallback.

## Header policy

`lib/proxy.ts` strips hop-by-hop headers on both sides:

- `connection`
- `keep-alive`
- `te`
- `trailer`
- `transfer-encoding`
- `upgrade`
- `proxy-*`

The response also strips `Set-Cookie`, `Content-Security-Policy`,
`Content-Security-Policy-Report-Only`, and `Strict-Transport-Security`.
That prevents the upstream from setting cookies for the proxy host or applying
security policies that were authored for a different origin. The trade-off is
that upstream sessions and upstream browser security policy are intentionally
not preserved by this example.

Same-origin upstream `Location` redirect targets are rewritten back under
`/proxy/`, so a redirect to `https://httpbingo.org/anything/target` becomes
`/proxy/anything/target`.

The proxy fetch uses:

```ts
fetch(upstreamRequest, { cf: { cacheEverything: true } });
```

On Cloudflare, this asks the edge cache to treat GET and HEAD upstream
responses as cacheable content beyond the default cached file types, while
still respecting origin cache headers. The cache is shared at the edge, so do
not use this setting for user-specific responses without adding a stricter
cache policy.

## zfb 8 setup

This example runs on the zfb 8.1.4 package family (`@takazudo/zfb`,
`@takazudo/zfb-runtime`, and `@takazudo/zfb-adapter-cloudflare`, pinned to one
exact version):

- **Node.js:** 24 or newer. zfb 5.0.0 raised `engines.node` to `>=24.0.0`
  (`package.json` `engines` and CI both use that floor).
- **Bundler:** zfb 6 and later bundle with the embedded Rolldown bundler. This
  example does not set `ZFB_BUNDLER`, `ZFB_ROLLDOWN_PROTOTYPE`, or
  `ZFB_ESBUILD_BIN`.
- **JSX:** pages compile with zfb's owned `zudo-react` runtime
  (`jsxImportSource: "@takazudo/zfb/zudo-react"`); there is no Preact dependency.
  Intrinsic elements use HTML attribute spellings (`charset`, `class`).
- **CSS:** `styles/global.css` is plain authored CSS. `zfb.config.ts` enables
  zudo-wind only for its reset (`wind: { spec: 1, reset: "owned-v1" }`); no
  utility classes or tokens are used. A small parity block restores the two
  Tailwind-preflight details the zfb 2.x build relied on (tap highlight and the
  full monospace stack).
- **Routing:** the proxy route still returns a raw `Response`, and
  `cloudflare/worker-entry.mjs` still wraps the adapter's generated
  `dist/_worker.js`. The `defineConfig` fields this example sets (`adapter`,
  `wind.spec`, `wind.reset`) and `getCloudflareContext()` are unchanged from
  6.0.1. 8.0.0 removes the global content helpers (`getCollection`, `getEntry`,
  snapshot types, `CollectionEntry`) and the `@takazudo/zfb-runtime`
  `./snapshot` subpath; pages that read collections use `ctx.content` instead.
  This example has no content collections and does not call `createPageRouter`
  or `getStaticProps`, so that migration does not apply. It does not set
  `trailingSlash`. The proxy route still sets `prerender = false`.
  8.1.0 adds `injectHeadAssets = false` so a request-time page can skip the
  automatic stylesheet and islands tags
  ([zudo-front-builder#4914](https://github.com/Takazudo/zudo-front-builder/issues/4914),
  closed by that opt-out). This example does not export it and never worked
  around the injection: the index and 404 are prerendered, and the proxy route
  returns a raw `Response`, which the router leaves untouched. 8.1.1 and 8.1.2
  fix dev and SSR routing for injected `prerender: false` routes, `.well-known`
  pages, and prerendered-vs-SSR priority; none of those shapes exist here.
  8.1.4 preserves rendered output when copying public files and fixes
  CommonMark reference links, soft breaks, and root-relative links in Markdown.
  This example has no Markdown pages and no `public/` files, so those fixes do
  not change its build.

## Local run

In this repo:

```sh
pnpm install
pnpm dev
pnpm build
pnpm preview
```

`pnpm dev` is useful for the static index page. Because the proxy reads
Cloudflare `env.PROXY_ORIGIN`, use `pnpm preview` or direct Wrangler dev after
building when checking the SSR proxy path.

## Automated local proxy checks

After `pnpm build`, run `pnpm test:local` (requires `curl`). It starts Wrangler
with `--local` on free loopback ports and overrides `PROXY_ORIGIN` with a local
mock. It checks routing, encoded paths, methods/bodies, header policy, redirects,
upstream statuses, streaming in both directions, and a dead upstream's 502.
It also verifies static CSS and the styled 404, then stops both servers. The
same command runs in CI without Cloudflare credentials or third-party requests.

## Manual Wrangler checks

Build once, then run Wrangler from this package:

```sh
pnpm build
pnpm exec wrangler dev --port 8788
```

In another shell:

```sh
curl -i "http://127.0.0.1:8788/proxy/anything/reverse-proxy?via=zfb"
curl --path-as-is -i "http://127.0.0.1:8788/proxy/anything/a%2Fb?via=encoded"
curl -i "http://127.0.0.1:8788/proxy/redirect-to?url=/anything/redirect-target&status_code=302"
curl -i "http://127.0.0.1:8788/proxy/cookies/set?zfb_proxy_cookie=demo"
curl -i "http://127.0.0.1:8788/proxy/response-headers?Content-Security-Policy=default-src%20%27self%27&Strict-Transport-Security=max-age%3D31536000&X-Demo=kept"
```

Expected checks:

- `/anything/...` returns upstream JSON without buffering the body.
- `/anything/a%2Fb` is echoed with `%2F` intact rather than redirected to
  `/anything/a/b`.
- `/redirect-to...` returns `Location: /proxy/anything/redirect-target`.
- `/cookies/set...` does not return `Set-Cookie`.
- `/response-headers...` keeps `X-Demo: kept` and strips CSP and HSTS.

## Deploy

Production is served on the custom domain declared in `wrangler.toml`:

```
https://zfb-example-reverse-proxy.takazudomodular.com
```

The Worker also keeps its `*.workers.dev` host
(`zfb-example-reverse-proxy.takazudo.workers.dev`), because `wrangler.toml` sets
`workers_dev = true` and `preview_urls = true` explicitly — `preview_urls`
defaults to *match* `workers_dev`, so leaving it implicit would silently take
per-deploy preview URLs down with any later `workers_dev = false`.

No extra Cloudflare resources are required. After `pnpm build`, deploy with:

```sh
pnpm exec wrangler deploy
```

To validate the route-aware entrypoint and `wrangler.toml` without credentials
— including that the top-level keys are not accidentally scoped into
`[assets]` — use:

```sh
pnpm build
pnpm check:worker
```

A misplaced key does not fail the command; it prints
`Unexpected fields found in assets field` and is then silently ignored, so read
the output rather than just the exit code.

## Continuous deployment (GitHub Actions)

For an ordered, from-zero walkthrough of wiring this repo up to Cloudflare, see
[`docs/cloudflare-setup.md`](docs/cloudflare-setup.md).

This repo ships `.github/workflows/deploy.yml`:

- **build** runs on every push and PR — install, typecheck, route-aware dispatch
  tests, `pnpm build`, the local mock-upstream matrix, and a Wrangler dry-run. It needs no Cloudflare
  credentials, so CI is green immediately.
- **deploy** runs on push to `main` and calls `wrangler deploy`. It self-skips
  until the secrets below are set, so a fresh repo never shows a red deploy.
- **smoke test** runs after a successful deploy — `pnpm smoke`, which is
  `scripts/smoke.mjs`. See below.

Add these under **Settings → Secrets and variables → Actions**:

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API token with Account · Workers Scripts: Edit **and** Zone · Workers Routes: Edit |
| `CLOUDFLARE_ACCOUNT_ID` | target Cloudflare account id |

No secrets or resource ids to provision; `PROXY_ORIGIN` is a public `[vars]` value in `wrangler.toml`.

### Post-deploy smoke test

`wrangler deploy` exiting 0 says the Worker uploaded — it says nothing about
whether the custom domain actually routes to it. `scripts/smoke.mjs` is the
check that confirms it, and it asserts three things against the live host:

1. `GET /` returns 200 HTML containing this site's content marker.
2. `GET /proxy/anything/reverse-proxy?via=zfb` returns JSON that demonstrably
   came from `httpbingo.org` — the echoed `method`, `args.via`, and upstream
   `url`. This is the load-bearing assertion: the static asset layer could
   never produce that body, so it proves the Worker itself ran on the domain.
3. `GET /proxy/anything/a%2Fb?via=encoded` reaches the upstream without a
   redirect and the echoed URL still contains `/anything/a%2Fb`, guarding the
   selective Worker-first and route-aware dispatch behavior.

Run it by hand against any host:

```sh
pnpm smoke                                    # the live custom domain
pnpm smoke http://127.0.0.1:8788              # a local `wrangler dev`
SMOKE_BASE_URL=https://... pnpm smoke
SMOKE_REQUIRE_LIVE=1 pnpm smoke               # no "not live yet" excuses
```

It sorts failures into three buckets so that CI only goes red when this repo is
genuinely broken:

| Outcome | Meaning |
| --- | --- |
| exit 0 + `::notice::` | The domain does not resolve yet, resolves to Cloudflare with nothing bound, its certificate is still provisioning, or only its `AAAA` record has propagated. Not wired up — nothing is broken. |
| exit 0 + `::warning::` | `httpbingo.org` is down, rate-limiting, or unreachable. A 502 `Upstream fetch failed` from our own Worker lands here too — it proves the Worker *is* running on the domain; only the upstream leg failed. |
| exit 1 + `::error::` | Genuinely broken: the asset layer answered `/proxy/` instead of the Worker, `PROXY_ORIGIN` is missing from the deployment, the wrong site is on the domain, or the proxy returned a body that did not come from the upstream. Also any *unrecognised* network or TLS error — notably an expired certificate, which a live domain can only reach by breaking — and a malformed base URL. |

Only errors explicitly recognised as "not provisioned yet" or "transient" are
allowed to exit 0; anything unrecognised fails, so a new failure mode can never
silently produce a green run.

The upstream is a third-party service, so requests get a bounded retry (3
attempts with backoff) before any verdict is reached.

#### `SMOKE_REQUIRE_LIVE` — retiring the first bucket

The first bucket is a grace period, and grace periods should end. Once the
custom domain is attached and serving, "not reachable yet" stops being a
plausible state and becomes the exact regression this script exists to catch,
so the deploy workflow sets `SMOKE_REQUIRE_LIVE: "1"` on the smoke step: every
row-one condition becomes exit 1 instead of a green skip.

It deliberately does **not** touch the second bucket. `httpbingo.org` is
somebody else's server; its outage is never evidence that this repo's deploy is
broken, so an upstream failure still degrades to a `::warning::` with the flag
set. A genuinely broken proxy — the Worker not running, the asset layer
answering `/proxy/`, `PROXY_ORIGIN` missing — is unaffected and still fails.

The skip path stays in the code so the script remains usable against a domain
that is *not* yet live (a fresh fork, a new custom domain mid-attach). Leave the
flag unset there.

##### The IPv6 propagation window

When `wrangler deploy` attaches a custom domain, Cloudflare publishes the
`AAAA` record before the `A` record, and GitHub-hosted runners have no IPv6
route. For those few minutes a runner resolves the host, gets only an IPv6
address, and fails with `ENETUNREACH` — a working site that simply cannot be
reached from that runner yet. Both `ENETUNREACH` and `EHOSTUNREACH` are
therefore first-bucket conditions.

`fetch` reports them awkwardly: with several candidate addresses, Happy Eyeballs
wraps the per-address failures in an `AggregateError` that carries no `code` of
its own, so reading `err.cause.code` yields `undefined` and the error would fall
through to the unrecognised-error hard failure. The script walks the whole error
graph — `cause` chains *and* `AggregateError.errors[]` — to find the real code.

### Cloudflare API token permissions

The `CLOUDFLARE_API_TOKEN` repo secret is a custom token (Cloudflare dashboard →
My Profile → API Tokens → Create Custom Token) with these permissions:

| Type | Resource | Level |
| --- | --- | --- |
| Account | Workers Scripts | Edit |
| Account | Account Settings | Read |
| Zone | Workers Routes | Edit |

Set **Account Resources → Include → (your account)** and **Zone Resources →
Include → takazudomodular.com**.

**Zone · Workers Routes · Edit is required** because this repo serves production
on a custom domain (the `[[routes]]` block in `wrangler.toml`). Without it,
`wrangler deploy` still uploads the Worker successfully and then fails on the
route-creation step — so the deploy job goes red while the Worker itself is
fine. A single token can be shared across all `zfb-example-*` repos if it
carries the union of every repo's permissions.
