# @tracelog/event-contract

The TraceLog event envelope: one definition of the wire format, its limits and
its schemas. The capture runtime is built from it and TraceLog's ingestion
validates every batch against it, so a field means the same thing on both sides
of the wire. Two definitions of one wire format drift, and drift at the wire is
silent data loss.

**This package is published so that the SDK's source can be read**, which
wordpress.org requires of the plugin bundle, and so that anything sending
TraceLog events from a runtime of its own can be checked against the same
schemas rather than a copy of them. Sites installing TraceLog do not need it:
`@tracelog/capture-web` carries the limits it uses inside its bundle.

<https://tracelog.io>

## Install

<!-- x-release-please-start-version -->

```bash
npm install --save-exact @tracelog/event-contract@2.10.1
```

<!-- x-release-please-end -->

## What it holds

- **`EVENT_ENVELOPE_VERSION`** — the `v` a batch carries. What a runtime writes
  is this constant; what ingestion accepts is a set, which only ever grows, so
  a page pinned to an old runtime keeps being accepted.
- **The limits** — batch events, batch bytes, context bytes, error-message
  bytes, the tolerance for a clock ahead of the server, and when an event is
  late rather than wrong.
- **The schemas** — zod, for the envelope and every event in it, plus
  `validateEventBatch`, which accepts a batch whole — flagging each event that
  arrived late — or refuses it whole, with one classification the sender can
  read.
- **The tag sighting** — `tagSightingReportSchema`, the report a conversion's
  context carries under `TAG_SIGHTINGS_CONTEXT_KEY` — the tags sighted,
  whether the report is complete, from 1.2.0 the kinds it saw requested
  and could not read, and from 2.5.0 `keyed` on a Meta or Google Ads
  sighting, whether its requests carried the platform's deduplication key —
  and the patterns its ids and events are held
  to, as strings the runtime inlines. The envelope does not validate it; the
  platform reads it, and a value that fails it is no report.
- **The items** — `itemSchema` and `itemsSchema`, `scheduledForSchema` and
  their limits. Where its event takes it, a malformed one is read as absent
  and the event stands.
- **The first** — `first`, a boolean on a conversion: whether the site's
  records hold no earlier conversion of that kind by the same person.
  Malformed, it is read as absent and the event stands.
- **The visit** — `visitId`, a string of 1 to 64 characters on a conversion,
  and from 2.8.0 on a step: the id `TraceLog.visit()` gave the site's page,
  which its backend sends back with what it sends. The runtime never writes
  it. Malformed, it is read as absent and the event stands; on any other kind
  the batch is refused.
- **The identifier a step carries** — from 2.8.0, on a step, `identifier`,
  the value its conversion will carry, a string of 1 to 256 characters as
  the conversion's own (`identifierSchema`), and `attribute`, the value of
  the one attribute the tracking plan declares for the path, 1 to 64
  characters (`attributeSchema`). Malformed, each is read as absent and the
  step stands; `attribute` on any other kind, and `identifier` on an error or
  a session start, refuse the batch.
- **The custom event** — from 2.10.0, `customEventSchema`, `kind:
"custom_event"`: the common fields, the declared event's `name` and an
  optional `attribute` of 1 to 64 characters (`attributeSchema`), read as absent
  when malformed. The tag sighting rides `context` as a conversion's does. It
  carries no identifier, value, items, visit or schedule: a key the contract
  does not name refuses the batch. The envelope's version stays 1.
- **The opening** — `opening: "page"` on a `session_start` the runtime sent
  because a page loaded; absent, the session opened on an event.

## Licence

MIT. See [LICENSE](./LICENSE).
