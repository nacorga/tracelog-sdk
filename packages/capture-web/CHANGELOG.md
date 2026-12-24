# Changelog

Every published version of `@tracelog/capture-web`, and what changed for the
site that embeds it.

This file exists because nothing here is an alias. There is no `latest` on npm
and no `v/latest/` on the CDN — every integration names a version, so every
integration needs somewhere to read what moving costs. Entries are written for
whoever has to decide whether to change the version in their script tag, not
for whoever wrote the commit.

**What the numbers mean** — the major changes when working code stops
working: a removed or renamed method on the `TraceLog` object, a changed
meaning for an argument, a new required option, or a wire format the ingestion
endpoint of the same release no longer accepts. Everything else is a minor or a
patch, and neither requires reading your code.

Entries after 1.0.0 are drafted from the commits that touched this package and
edited before release.

## [2.10.1](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.10.0...capture-web@2.10.1) (2026-12-24)


* **capture-web:** Synchronize tracelog-sdk versions

## [2.10.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.9.1...capture-web@2.10.0) (2026-12-12)


### Added

* **capture-web:** the customEvent call and the link way ([6cd9cbb](https://github.com/nacorga/tracelog-sdk/commit/6cd9cbbe894a5f53dc4b04b5dedcc8153390daf3))

## [2.9.1](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.9.0...capture-web@2.9.1) (2026-12-11)


### Fixed

* **capture-web:** the published types declare sanitize ([f10d106](https://github.com/nacorga/tracelog-sdk/commit/f10d1068d12a3190e01c6acbef36ad5121fd6b0c))

## [2.9.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.8.0...capture-web@2.9.0) (2026-12-11)


### Added

* **capture-web:** the site may rewrite what the runtime reads on its own ([e88e0dc](https://github.com/nacorga/tracelog-sdk/commit/e88e0dc19dad3e004f5c9a15ca7224ae02dcbd1b))

## [2.8.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.7.0...capture-web@2.8.0) (2026-11-25)


### Added

* a step carries the identifier its conversion will, and the path's attribute ([7495c40](https://github.com/nacorga/tracelog-sdk/commit/7495c40dbce90198fb5c49271ce7e42be9d52999))

## [2.7.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.6.0...capture-web@2.7.0) (2026-11-23)


### Added

* the visit a confirmation brings, visitId and TraceLog.visit() ([4af0ecf](https://github.com/nacorga/tracelog-sdk/commit/4af0ecf68ff2bf5436f01341b52feacdba14bb8b))
* the visit a confirmation brings, visitId and TraceLog.visit() ([5c27a53](https://github.com/nacorga/tracelog-sdk/commit/5c27a5308af5cec12497635bda3ee2a03a0aba15))

## [2.6.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.5.0...capture-web@2.6.0) (2026-11-20)


### Added

* write whether a Meta or Google Ads sighting carried its key ([6ceabd0](https://github.com/nacorga/tracelog-sdk/commit/6ceabd03773217cc7c785f9f91e72fa140b05621))

## [2.5.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.4.0...capture-web@2.5.0) (2026-11-19)


* **capture-web:** Synchronize tracelog-sdk versions

## [2.4.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.3.1...capture-web@2.4.0) (2026-10-26)


### Added

* **capture-web:** the first in the published types ([154032e](https://github.com/nacorga/tracelog-sdk/commit/154032e137540c007771a3e60ad1657494b975af))

## [2.3.1](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.3.0...capture-web@2.3.1) (2026-10-26)


### Fixed

* **capture-web:** a deferred runtime rules out the Meta form it could not have missed ([aa0eb2b](https://github.com/nacorga/tracelog-sdk/commit/aa0eb2b3506d0ba7bfb9549e9a5f851af89b4577))

## [2.3.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.2.0...capture-web@2.3.0) (2026-10-17)


### Added

* **capture-web:** the page it loads on opens the session ([259cad7](https://github.com/nacorga/tracelog-sdk/commit/259cad70dc2f4bc14c0b1827b80c870fe443bd93))

## [2.2.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.1.0...capture-web@2.2.0) (2026-10-16)


* **capture-web:** Synchronize tracelog-sdk versions

## [2.1.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.0.1...capture-web@2.1.0) (2026-10-06)


### Added

* **capture-core:** a conversion's items, day and recurrence, and a step's items ([98a5dd6](https://github.com/nacorga/tracelog-sdk/commit/98a5dd6daa131cbc92ddf8ad271a53bc243d4e72))
* **capture-web:** step takes its items as a third argument ([32eddbf](https://github.com/nacorga/tracelog-sdk/commit/32eddbfa4023eaff4dfb24e4b80c081266b3dd50))


### Fixed

* **capture-web:** the bundle carries no comments ([da8d145](https://github.com/nacorga/tracelog-sdk/commit/da8d145e9bb8ac5bece5e9a59fb0f1e47bc212e3))

## [2.0.1](https://github.com/nacorga/tracelog-sdk/compare/capture-web@2.0.0...capture-web@2.0.1) (2026-10-02)


* **capture-web:** Synchronize tracelog-sdk versions

## [2.0.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@1.3.1...capture-web@2.0.0) (2026-10-01)


### ⚠ BREAKING CHANGES

* **capture-core:** call TraceLog.consent.grant() on every load while the visitor's consent stands, not only when they accept.

### Added

* **capture-web:** calls before init are held ([b8d4fe5](https://github.com/nacorga/tracelog-sdk/commit/b8d4fe5e4bb104c2343aeceeb1b17f70d8cc697a))


### Fixed

* **capture-core:** a grant is not remembered across loads ([75d4cac](https://github.com/nacorga/tracelog-sdk/commit/75d4cac28055007553e36b97d4eef0dbabf27103))
* **capture-web:** the verification mark follows its tab ([9653074](https://github.com/nacorga/tracelog-sdk/commit/9653074fb57ef5523a43a7fa6bc681f8b8a8814f))

## [1.3.1](https://github.com/nacorga/tracelog-sdk/compare/capture-web@1.3.0...capture-web@1.3.1) (2026-09-30)


### Fixed

* **capture-core:** a send outlives the page that started it ([86faf5f](https://github.com/nacorga/tracelog-sdk/commit/86faf5f479a76d69f6413f9db82daae1482492df))

## [1.3.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@1.2.0...capture-web@1.3.0) (2026-09-27)


* **capture-web:** Synchronize tracelog-sdk versions

## [1.2.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@1.1.0...capture-web@1.2.0) (2026-09-22)


### Added

* **capture-web:** read Meta's form and report its beacon as unread ([bd78f98](https://github.com/nacorga/tracelog-sdk/commit/bd78f98a9c478b863399d9e86090b31a906743c5))

## [1.1.0](https://github.com/nacorga/tracelog-sdk/compare/capture-web@1.0.0...capture-web@1.1.0) (2026-09-21)


### Added

* **capture-web:** read the page's tag requests through Resource Timing ([3de9b5c](https://github.com/nacorga/tracelog-sdk/commit/3de9b5ccea21ed82f198b9885c1d6143f7ca71c1))

## 1.0.0

The first published runtime.

**The surface.** `TraceLog.init(options)`, `TraceLog.consent.grant()`,
`.deny()`, `.state()`, `TraceLog.step(name, context?)` and
`TraceLog.conversion(name, options)`. That is all of it, and it is what the
major number protects.

**Consent comes first, and it is not a setting.** Before consent is granted the
runtime creates no identifier, writes no storage, and sends no request — none,
not a reduced set. A site that never calls `consent.grant()` captures nothing
and costs its visitors nothing.

**What it captures** is the declared conversion path: the conversions you
declare and the steps preceding them, with their context. Not page views, not
clicks, not scroll, not keystrokes.

**Where it runs.** The browsers named in
[`tools/sdk-browser-targets.mjs`](../../tools/sdk-browser-targets.mjs), which
the reference application's end-to-end suite runs against on Chromium, WebKit
and Firefox before any release.

**How to pin it.**

```html
<script src="https://cdn.tracelog.io/v/1.0.0/tracelog.js"></script>
```

or `npm install @tracelog/capture-web@1.0.0`. Both are immutable: the version
you pin is the bytes you get, for as long as they are served.
