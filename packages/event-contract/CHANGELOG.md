# Changelog

Every published version of `@tracelog/event-contract`, and what changed for
whoever sends or receives the envelope.

**What the numbers mean.** The major changes when a batch that was accepted
stops being accepted: a field removed or renamed, a limit lowered, a schema
narrowed, or `EVENT_ENVELOPE_VERSION` moving. Everything else is a minor or a
patch.

**An envelope version is a deploy before it is a release.** What a runtime
writes is the constant; what ingestion accepts is a set. The set widens and
deploys first, then this package and the runtimes built from it publish, then
the artifacts re-pin — because a page pinned to an old runtime keeps sending
the old value for as long as somebody serves it, and there is no `latest` to
carry it forward.

This package, `@tracelog/capture-core` and `@tracelog/capture-web` carry one
number between them.

## [2.10.1](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.10.0...event-contract@2.10.1) (2026-12-24)


* **event-contract:** Synchronize tracelog-sdk versions

## [2.10.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.9.1...event-contract@2.10.0) (2026-12-12)


### Added

* **event-contract:** the custom event kind ([e99a062](https://github.com/nacorga/tracelog-sdk/commit/e99a062d58cbd343579fc713bf7bf884f24ff8da))

## [2.9.1](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.9.0...event-contract@2.9.1) (2026-12-11)


* **event-contract:** Synchronize tracelog-sdk versions

## [2.9.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.8.0...event-contract@2.9.0) (2026-12-11)


* **event-contract:** Synchronize tracelog-sdk versions

## [2.8.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.7.0...event-contract@2.8.0) (2026-11-25)


### Added

* a step carries the identifier its conversion will, and the path's attribute ([7495c40](https://github.com/nacorga/tracelog-sdk/commit/7495c40dbce90198fb5c49271ce7e42be9d52999))

## [2.7.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.6.0...event-contract@2.7.0) (2026-11-23)


### Added

* the visit a confirmation brings, visitId and TraceLog.visit() ([4af0ecf](https://github.com/nacorga/tracelog-sdk/commit/4af0ecf68ff2bf5436f01341b52feacdba14bb8b))
* the visit a confirmation brings, visitId and TraceLog.visit() ([5c27a53](https://github.com/nacorga/tracelog-sdk/commit/5c27a5308af5cec12497635bda3ee2a03a0aba15))

## [2.6.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.5.0...event-contract@2.6.0) (2026-11-20)


### Added

* write whether a Meta or Google Ads sighting carried its key ([6ceabd0](https://github.com/nacorga/tracelog-sdk/commit/6ceabd03773217cc7c785f9f91e72fa140b05621))

## [2.5.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.4.0...event-contract@2.5.0) (2026-11-19)


### Added

* **event-contract:** whether a sighting carried its platform's key ([a476bd6](https://github.com/nacorga/tracelog-sdk/commit/a476bd67e665629f83743ed9f08d89570b87da09))

## [2.4.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.3.1...event-contract@2.4.0) (2026-10-26)


### Added

* **event-contract:** whether a conversion is the person's first ([8caccf9](https://github.com/nacorga/tracelog-sdk/commit/8caccf9e6add76ed788ba0aa8e0d7f02a29bb8f7))

## [2.3.1](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.3.0...event-contract@2.3.1) (2026-10-26)


### Fixed

* **capture-web:** a deferred runtime rules out the Meta form it could not have missed ([aa0eb2b](https://github.com/nacorga/tracelog-sdk/commit/aa0eb2b3506d0ba7bfb9549e9a5f851af89b4577))

## [2.3.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.2.0...event-contract@2.3.0) (2026-10-17)


* **event-contract:** Synchronize tracelog-sdk versions

## [2.2.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.1.0...event-contract@2.2.0) (2026-10-16)


### Added

* **event-contract:** a session start says it opened on the page ([c848322](https://github.com/nacorga/tracelog-sdk/commit/c8483220757a544ff0f113efb769129bbd407f76))

## [2.1.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.0.1...event-contract@2.1.0) (2026-10-06)


### Added

* **event-contract:** items, the day a booking is for and the recurrence ([a1ef6d1](https://github.com/nacorga/tracelog-sdk/commit/a1ef6d144b265192f089baf67c367b35b6d030fd))

## [2.0.1](https://github.com/nacorga/tracelog-sdk/compare/event-contract@2.0.0...event-contract@2.0.1) (2026-10-02)


### Fixed

* a bundle that imports only the contract's limits carries no zod ([518d50e](https://github.com/nacorga/tracelog-sdk/commit/518d50ef2e1dcae1b6c8bd9e871503f3d45f5bf9))

## [2.0.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@1.3.1...event-contract@2.0.0) (2026-10-01)


* **event-contract:** Synchronize tracelog-sdk versions

## [1.3.1](https://github.com/nacorga/tracelog-sdk/compare/event-contract@1.3.0...event-contract@1.3.1) (2026-09-30)


* **event-contract:** Synchronize tracelog-sdk versions

## [1.3.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@1.2.0...event-contract@1.3.0) (2026-09-27)


### Added

* **event-contract:** a rejection class for an event past the hot window ([e834a02](https://github.com/nacorga/tracelog-sdk/commit/e834a02a6172322497a329d6ab6437049034d8bd))

## [1.2.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@1.1.0...event-contract@1.2.0) (2026-09-22)


### Added

* **event-contract:** a report may list the kinds it could not read ([8a1f3b2](https://github.com/nacorga/tracelog-sdk/commit/8a1f3b2b5b17325d4b8dff1f4f3588f164d52251))

## [1.1.0](https://github.com/nacorga/tracelog-sdk/compare/event-contract@1.0.0...event-contract@1.1.0) (2026-09-21)


### Added

* **event-contract:** define the tag sighting report a conversion carries ([f4addc4](https://github.com/nacorga/tracelog-sdk/commit/f4addc4929cc322650fb68c8dd39ef54ec2fcd53))

## 1.0.0

The first published envelope, extracted from the monorepo TraceLog was built in
and unchanged in behaviour by the extraction.

**`EVENT_ENVELOPE_VERSION` is `1`.**

**The limits**, as the endpoint enforces them: 50 events to a batch, 256 KiB to
a batch, 8 KiB of context to an event, 1 KiB to an error message, five minutes
of tolerance for a clock ahead of the server's, and seven days after which an
event is late rather than wrong.

**The schemas**, in zod, for the envelope and each event in it, with
`validateEventBatch`, which accepts a batch whole — flagging each event that
arrived late — or refuses it whole with one classification, so a refusal has a
reason the sender can read rather than a count.
