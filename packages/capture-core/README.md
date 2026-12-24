# @tracelog/capture-core

The TraceLog capture engine, with no DOM and no browser global. It is what a
platform artifact binds inside a sandbox that has neither — TraceLog's Shopify
web pixel is one — and what
[`@tracelog/capture-web`](https://www.npmjs.com/package/@tracelog/capture-web)
is built from.

**Most sites do not want this package.** A site you add a script to, or one
with its own build, installs `@tracelog/capture-web`, which carries this engine
inside it and adds the browser: its storage, its network, the page's errors and
lifecycle, the verification handshake and the clock. Reach for `capture-core`
only where there is no browser to assume.

TraceLog is conversion intelligence you can verify: it checks the conversion
path a project declares against the events TraceLog receives, watches every
declared step every day, alerts when events for one stop arriving and names the
TraceLog figures that are incomplete. <https://tracelog.io>

## Install

**Every integration names a version, exactly.** Install with `--save-exact`,
so your manifest names this version rather than a range: the version you pin
is the code you get.

<!-- x-release-please-start-version -->

```bash
npm install --save-exact @tracelog/capture-core@2.10.1
```

<!-- x-release-please-end -->

## What it expects you to supply

The engine assumes nothing about its host, so the host supplies four things, and
may supply two more:

- **storage** — `getItem`, `setItem`, `removeItem`. A sandbox with no storage
  supplies an in-memory one; a denial is one remembered key.
- **a transport** — one `send`, returning the status the endpoint answered.
- **a clock** — `now(): Date`. This package never reads the machine's, because
  in a sandbox there may not be one to read.
- **the acquisition context** — referrer, campaign, landing page, device.
- **destinations**, optionally — a `DestinationsPort` whose `read` fetches the
  project's declared link destinations; without one, no link is matched.
- **tag sightings**, optionally — a `TagSightingPort` that reports which tags
  the page requested around an instant. Without one, conversions are sent
  unheld and report none. From 1.2.0 it may also say which kinds it saw
  requested and could not read.

Consent comes first: before a consent decision the engine creates no
identifier, no storage and no traffic. A denial is remembered; a grant is not,
so the host grants on every load while consent stands.

## What the host calls

`engine` is the capture surface — `init`, `consent`, `step`, `conversion`,
`customEvent` —
and the runtime beside it carries the host's own calls. **`open()`** says this
page is a page of the visit: once consent is granted the session opens there
if none is open, and the page counts as activity either way; the host calls it
once per page. **`pageRestored()`** says the page came back from the
browser's cache and is a page of the visit again. A host that calls neither
opens its session on its first step, conversion or error, as before 2.3.0.
`flush`, `captureError`, `drops` and `circuitState` are the host's too.

**The link way.** From 2.10.0 the host calls **`linkClick(href)`** with the
resolved `href` of a click on a link; the engine reads the project's declared
destinations after consent, keeps the last good body under `__tl.d`, matches
the click and sends the custom event with the destination's label as its
attribute — never the href. `watchingLinks()` says whether a click can still
count. `matchDestination(href, destination)` and `selectDestination(href,
destinations)`, the longest match within one event, are exported for a host
that matches on its own, as Shopify's pixel does.

## The wire format

Events leave in the envelope
[`@tracelog/event-contract`](https://www.npmjs.com/package/@tracelog/event-contract)
defines, at the version this package was built against — one definition, shared
by the runtime that sends and the endpoint that receives.

## Licence

MIT. See [LICENSE](./LICENSE).
