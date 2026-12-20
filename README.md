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
`cloudflare.config.ts`, validate any user-controlled paths in real applications, and
avoid proxying personalized or private responses unless you also disable shared
edge caching.

## Upstream origin

`cloudflare.config.ts` sets:

`PROXY_ORIGIN` is the public text binding `https://httpbingo.org`.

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

## zfb 10 setup

This example runs on the zfb 10.0.1 package family (`@takazudo/zfb`,
`@takazudo/zfb-runtime`, and `@takazudo/zfb-adapter-cloudflare`, pinned to one
exact version):

- **Node.js:** 26.13.1 or newer (`engines.node` `>=26.13.1`, CI
  `node-version: 26.13.1`, `mise.toml`). **pnpm:** 12.26.0 (`packageManager`,
  `mise.toml`). zfb 5.0.0 raised the packages' own `engines.node` to `>=24.0.0`.
  Local toolchain versions are managed with [mise](https://mise.jdx.dev/).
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
  10.0.0 writes static output under decoded UTF-8 paths. Route URLs keep the
  canonical percent-encoded form, but each URL segment is decoded once for its
  on-disk name. This example's pages are ASCII (`/`, `/404.html`, and the
  request-time `/proxy/` route), so the built file names stay the same. 10.0.1
  is a lockstep republish with no package-specific changes.

## Local run

Install Node.js 26.13.1 and pnpm 12.26.0 with mise (`mise install`), then in
this repo:

```sh
pnpm install
pnpm dev
pnpm build
pnpm preview
```

`pnpm dev` is useful for the static index page. Because the proxy reads
Cloudflare `env.PROXY_ORIGIN`, use `pnpm preview` or direct cf dev after
building when checking the SSR proxy path.

## Automated local proxy checks

After `pnpm build`, run `pnpm test:local` (requires `curl`). It starts cf
with `--local` on free loopback ports and overrides `PROXY_ORIGIN` with a local
mock. It checks routing, encoded paths, methods/bodies, header policy, redirects,
upstream statuses, streaming in both directions, and a dead upstream's 502.
It also verifies static CSS and the styled 404, then stops both servers. The
same command runs in CI without Cloudflare credentials or third-party requests.

## Manual cf checks

Build once, then preview from this package:

```sh
pnpm build
pnpm run preview
```

In another shell:

```sh
curl -i "http://127.0.0.1:4321/proxy/anything/reverse-proxy?via=zfb"
curl --path-as-is -i "http://127.0.0.1:4321/proxy/anything/a%2Fb?via=encoded"
curl -i "http://127.0.0.1:4321/proxy/redirect-to?url=/anything/redirect-target&status_code=302"
curl -i "http://127.0.0.1:4321/proxy/cookies/set?zfb_proxy_cookie=demo"
curl -i "http://127.0.0.1:4321/proxy/response-headers?Content-Security-Policy=default-src%20%27self%27&Strict-Transport-Security=max-age%3D31536000&X-Demo=kept"
```

Expected checks:

- `/anything/...` returns upstream JSON without buffering the body.
- `/anything/a%2Fb` is echoed with `%2F` intact rather than redirected to
  `/anything/a/b`.
- `/redirect-to...` returns `Location: /proxy/anything/redirect-target`.
- `/cookies/set...` does not return `Set-Cookie`.
- `/response-headers...` keeps `X-Demo: kept` and strips CSP and HSTS.

## Deploy

Production: <https://zfb-example-reverse-proxy.zudolab.dev/>. The previous
custom domain remains an alias. The Cloudflare config preserves selective
Worker-first routing for `/proxy/*`; static pages remain asset-first.

```sh
pnpm build
pnpm package:cloudflare
pnpm check:worker
pnpm exec cf deploy --prebuilt --mode production
```

## Continuous deployment (GitHub Actions)

Pull requests run build and Worker checks without production credentials.
On `main`, the Deploy workflow uses the existing repository credentials,
uploads the build artifact and smoke-tests the canonical hostname. See the
[Cloudflare setup guide](docs/cloudflare-setup.md).
