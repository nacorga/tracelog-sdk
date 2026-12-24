# Changelog

Every published version of `@tracelog/capture-core`, and what changed for the
artifact that binds it.

Nothing here is an alias: there is no `latest`, so every integration names a
version and needs somewhere to read what moving costs. Entries are written for
whoever decides whether to change that version, not for whoever wrote the
commit.

**What the numbers mean.** The major changes when working code stops working: a
removed or renamed export, a changed meaning for an argument, a new required
option on what the host supplies, or a wire format the ingestion endpoint of
the same release no longer accepts. Everything else is a minor or a patch.

This package, `@tracelog/capture-web` and `@tracelog/event-contract` carry one
number between them: the browser runtime's published bytes are this engine's
bytes, so no version of one is not also a version of the others.

## [2.10.1](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.10.0...capture-core@2.10.1) (2026-12-24)


### Fixed

* **capture-core:** store nothing when a send is answered after a denial ([6d4a4b0](https://github.com/nacorga/tracelog-sdk/commit/6d4a4b05313c989ce3fb01585b82dadc480e7eef))

## [2.10.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.9.1...capture-core@2.10.0) (2026-12-12)


### Added

* **capture-core:** the custom event and its link destinations ([3a51ee0](https://github.com/nacorga/tracelog-sdk/commit/3a51ee005392776af8f95e0503d6152876d32f2e))


### Fixed

* **capture-core:** no link counts when the endpoint has no destinations route ([2207c7e](https://github.com/nacorga/tracelog-sdk/commit/2207c7e03c71e7eb09b411240c8249b53c080257))

## [2.9.1](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.9.0...capture-core@2.9.1) (2026-12-11)


* **capture-core:** Synchronize tracelog-sdk versions

## [2.9.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.8.0...capture-core@2.9.0) (2026-12-11)


* **capture-core:** Synchronize tracelog-sdk versions

## [2.8.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.7.0...capture-core@2.8.0) (2026-11-25)


### Added

* a step carries the identifier its conversion will, and the path's attribute ([7495c40](https://github.com/nacorga/tracelog-sdk/commit/7495c40dbce90198fb5c49271ce7e42be9d52999))

## [2.7.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.6.0...capture-core@2.7.0) (2026-11-23)


### Added

* the visit a confirmation brings, visitId and TraceLog.visit() ([4af0ecf](https://github.com/nacorga/tracelog-sdk/commit/4af0ecf68ff2bf5436f01341b52feacdba14bb8b))
* the visit a confirmation brings, visitId and TraceLog.visit() ([5c27a53](https://github.com/nacorga/tracelog-sdk/commit/5c27a5308af5cec12497635bda3ee2a03a0aba15))

## [2.6.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.5.0...capture-core@2.6.0) (2026-11-20)


* **capture-core:** Synchronize tracelog-sdk versions

## [2.5.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.4.0...capture-core@2.5.0) (2026-11-19)


* **capture-core:** Synchronize tracelog-sdk versions

## [2.4.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.3.1...capture-core@2.4.0) (2026-10-26)


### Added

* **capture-core:** a conversion says whether it is the person's first ([efb63a6](https://github.com/nacorga/tracelog-sdk/commit/efb63a61316b3c62c300b48dfc371be79a83ce7c))

## [2.3.1](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.3.0...capture-core@2.3.1) (2026-10-26)


### Fixed

* **capture-web:** a deferred runtime rules out the Meta form it could not have missed ([aa0eb2b](https://github.com/nacorga/tracelog-sdk/commit/aa0eb2b3506d0ba7bfb9549e9a5f851af89b4577))

## [2.3.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.2.0...capture-core@2.3.0) (2026-10-17)


### Added

* **capture-core:** the session opens on the page ([67ffb16](https://github.com/nacorga/tracelog-sdk/commit/67ffb16f3802338f820984a0e76c12a71d579631))

## [2.2.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.1.0...capture-core@2.2.0) (2026-10-16)


* **capture-core:** Synchronize tracelog-sdk versions

## [2.1.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.0.1...capture-core@2.1.0) (2026-10-06)


### Added

* **capture-core:** a conversion's items, day and recurrence, and a step's items ([98a5dd6](https://github.com/nacorga/tracelog-sdk/commit/98a5dd6daa131cbc92ddf8ad271a53bc243d4e72))

## [2.0.1](https://github.com/nacorga/tracelog-sdk/compare/capture-core@2.0.0...capture-core@2.0.1) (2026-10-02)


* **capture-core:** Synchronize tracelog-sdk versions

## [2.0.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@1.3.1...capture-core@2.0.0) (2026-10-01)


### ⚠ BREAKING CHANGES

* **capture-core:** call TraceLog.consent.grant() on every load while the visitor's consent stands, not only when they accept.

### Fixed

* **capture-core:** a grant is not remembered across loads ([75d4cac](https://github.com/nacorga/tracelog-sdk/commit/75d4cac28055007553e36b97d4eef0dbabf27103))

## [1.3.1](https://github.com/nacorga/tracelog-sdk/compare/capture-core@1.3.0...capture-core@1.3.1) (2026-09-30)


### Fixed

* **capture-core:** a send outlives the page that started it ([86faf5f](https://github.com/nacorga/tracelog-sdk/commit/86faf5f479a76d69f6413f9db82daae1482492df))

## [1.3.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@1.2.0...capture-core@1.3.0) (2026-09-27)


* **capture-core:** Synchronize tracelog-sdk versions

## [1.2.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@1.1.0...capture-core@1.2.0) (2026-09-22)


### Added

* **capture-core:** report the kinds the port saw and could not read ([0103132](https://github.com/nacorga/tracelog-sdk/commit/01031320fd465d3df0d50cad78095b69c0a8cfa9))

## [1.1.0](https://github.com/nacorga/tracelog-sdk/compare/capture-core@1.0.0...capture-core@1.1.0) (2026-09-21)


### Added

* **capture-core:** hold a conversion for its tag sighting window ([8f4bd89](https://github.com/nacorga/tracelog-sdk/commit/8f4bd89e6745cb4e170e4efa108fc14815801244))

## 1.0.0

The first published engine, extracted from the monorepo TraceLog was built in
and unchanged in behaviour by the extraction.

**The surface.** `createCaptureEngine(ports, acquisition)`, which returns a
`CaptureRuntime` whose `engine` takes `init`, the consent calls, `step` and
`conversion`; `PRE_CONSENT_CAP`, how many events wait in memory before
consent; the `Clock` port; and the types that describe the rest —
`CapturePorts`, `CaptureStorage`, `CaptureTransport`, `TransportRequest`,
`TransportResponse`, `AcquisitionContext`, `InitOptions`, `ConversionOptions`,
`ConsentState`, `CaptureEngine`, `DropCount`, `CircuitState`, and the
envelope's `Event` and `EventBatch`. That is all of it, and it is what the
major number protects.

**No DOM and no browser global.** The package compiles without the DOM library
and lint refuses `window` and `document` inside it, because it is what runs in
sandboxes that have neither. That is the property the major number protects.

**It reads no clock.** The host supplies one. A sandbox may not have a
`Date` worth reading, and a test must be able to hand over a fixed instant.
