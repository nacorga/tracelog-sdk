import { describe, expect, it } from "vitest";

import {
  conversionEventSchema,
  contextSchema,
  customEventSchema,
  errorMessageSchema,
  eventBatchSchema,
  eventIdSchema,
  eventNameSchema,
  eventSchema,
  EVENT_ENVELOPE_VERSION,
  occurredAtSchema,
  MAX_ITEMS_BYTES,
  MAX_TAG_SIGHTINGS,
  rejectionClassSchema,
  sessionStartEventSchema,
  TAG_SIGHTINGS_CONTEXT_KEY,
  tagSightingReportSchema,
  validateEventBatch,
} from "./index.js";

const clock = { now: () => new Date("2026-01-08T00:00:00.000Z") };

describe("event contract schemas", () => {
  it("pins event names and UTC millisecond timestamps", () => {
    expect(
      eventIdSchema.safeParse("018f0e80-7b20-7000-8000-000000000001").success,
    ).toBe(true);
    expect(
      eventIdSchema.safeParse("018f0e80-7b20-4000-8000-000000000001").success,
    ).toBe(false);
    expect(eventNameSchema.safeParse("checkout_started").success).toBe(true);
    expect(eventNameSchema.safeParse("CheckoutStarted").success).toBe(false);
    expect(occurredAtSchema.safeParse("2026-01-07T12:00:00.000Z").success).toBe(
      true,
    );
    expect(occurredAtSchema.safeParse("2026-01-07T12:00:00Z").success).toBe(
      false,
    );
    expect(
      occurredAtSchema.safeParse("2026-01-07T13:00:00.000+01:00").success,
    ).toBe(false);
  });

  it("measures context and error limits as UTF-8 bytes", () => {
    expect(contextSchema.safeParse({ value: "x".repeat(8_180) }).success).toBe(
      true,
    );
    expect(contextSchema.safeParse({ value: "x".repeat(8_181) }).success).toBe(
      false,
    );
    expect(errorMessageSchema.safeParse("é".repeat(512)).success).toBe(true);
    expect(errorMessageSchema.safeParse("é".repeat(513)).success).toBe(false);
  });

  it("rejects more than 50 events and unexpected wire fields", () => {
    const event = {
      kind: "step" as const,
      eventId: "018f0e80-7b20-7000-8000-000000000001",
      sessionId: "018f0e80-7b20-7000-8000-000000000002",
      name: "checkout_started",
      occurredAt: "2026-01-07T12:00:00.000Z",
    };

    expect(
      eventBatchSchema.safeParse({
        v: 1,
        events: Array.from({ length: 51 }, () => event),
      }).success,
    ).toBe(false);
    expect(
      eventBatchSchema.safeParse({ v: 1, events: [], extra: true }).success,
    ).toBe(false);
  });

  it("keeps server-derived country and conversion record ids off the wire", () => {
    const common = {
      eventId: "018f0e80-7b20-7000-8000-000000000001",
      sessionId: "018f0e80-7b20-7000-8000-000000000002",
      occurredAt: "2026-01-07T12:00:00.000Z",
    };

    expect(
      sessionStartEventSchema.safeParse({
        ...common,
        kind: "session_start",
        name: "session_started",
        utm: {},
        landingPage: "https://shop.example/",
        device: "mobile",
        country: "ES",
      }).success,
    ).toBe(false);
    expect(
      conversionEventSchema.safeParse({
        ...common,
        kind: "conversion",
        name: "purchase_completed",
        identifier: "order_123",
        conversionId: "018f0e80-7b20-7000-8000-000000000003",
      }).success,
    ).toBe(false);
    expect(
      conversionEventSchema.safeParse({
        ...common,
        kind: "conversion",
        name: "purchase_completed",
        identifier: "order_123",
        mode: "live",
      }).success,
    ).toBe(false);
  });

  it("uses the injected clock at the exact time boundaries", () => {
    const event = {
      kind: "step" as const,
      eventId: "018f0e80-7b20-7000-8000-000000000001",
      sessionId: "018f0e80-7b20-7000-8000-000000000002",
      name: "checkout_started",
      occurredAt: "2026-01-08T00:05:00.000Z",
    };

    expect(validateEventBatch({ v: 1, events: [event] }, clock)).toEqual({
      accepted: true,
      batch: { v: 1, events: [event] },
      flags: [],
    });
    expect(
      validateEventBatch(
        {
          v: 1,
          events: [
            {
              ...event,
              occurredAt: "2026-01-08T00:05:00.001Z",
            },
          ],
        },
        clock,
      ),
    ).toEqual({ accepted: false, classification: "future_time" });
  });

  it("flags an old event late and leaves its expiry to ingestion", () => {
    const event = {
      kind: "step" as const,
      eventId: "018f0e80-7b20-7000-8000-000000000001",
      sessionId: "018f0e80-7b20-7000-8000-000000000002",
      name: "checkout_started",
      occurredAt: "2025-01-08T00:00:00.000Z",
    };

    expect(validateEventBatch({ v: 1, events: [event] }, clock)).toEqual({
      accepted: true,
      batch: { v: 1, events: [event] },
      flags: [{ classification: "late", eventId: event.eventId }],
    });
    expect(rejectionClassSchema.safeParse("expired").success).toBe(true);
  });
});

/** Items of distinct ids whose list serializes to exactly `bytes`. */
function itemsOfBytes(
  bytes: number,
): { id: string; name: string; quantity: number }[] {
  const size = (items: unknown) =>
    new TextEncoder().encode(JSON.stringify(items)).byteLength;
  const items: { id: string; name: string; quantity: number }[] = [];
  while (size(items) < bytes) {
    items.push({
      id: `item-${items.length}`,
      name: "x".repeat(256),
      quantity: 1,
    });
  }
  for (let index = items.length - 1; size(items) > bytes; index -= 1) {
    const item = items[index]!;
    item.name = item.name.slice(
      0,
      Math.max(1, item.name.length - (size(items) - bytes)),
    );
  }
  return items;
}

/**
 * The three optional fields of 2.1.0 ([spec/data.md] § Validation): where its
 * event takes it, a malformed one is read as absent and the batch stands.
 */
describe("the items, the day and the recurrence", () => {
  const common = {
    eventId: "018f0e80-7b20-7000-8000-000000000001",
    sessionId: "018f0e80-7b20-7000-8000-000000000002",
    occurredAt: "2026-01-07T12:00:00.000Z",
  };
  const conversion = {
    ...common,
    kind: "conversion" as const,
    name: "purchase_completed",
    identifier: "order_123",
  };
  const step = { ...common, kind: "step" as const, name: "checkout_started" };
  const item = { id: "sku-1", name: "Linen shirt", quantity: 1 };
  const malformed: readonly (readonly [string, unknown])[] = [
    ["items", "sku-1"],
    ["items", []],
    [
      "items",
      Array.from({ length: 101 }, (_, index) => ({
        ...item,
        id: `sku-${index}`,
      })),
    ],
    ["items", itemsOfBytes(MAX_ITEMS_BYTES + 1)],
    ["items", [{ name: "Linen shirt", quantity: 1 }]],
    ["items", [{ id: "sku-1", quantity: 1 }]],
    ["items", [{ id: "sku-1", name: "Linen shirt" }]],
    ["items", [{ ...item, name: "" }]],
    ["items", [{ ...item, name: "x".repeat(257) }]],
    ["items", [{ ...item, quantity: 0 }]],
    ["items", [{ ...item, quantity: 1.5 }]],
    ["items", [{ ...item, quantity: 2 ** 53 }]],
    ["items", [{ ...item, price: -1 }]],
    ["items", [{ ...item, sku: "LS-1" }]],
    ["scheduledFor", "2026-02-29"],
    ["scheduledFor", "2026-13-01"],
    ["scheduledFor", "2026-10-6"],
    ["scheduledFor", "2026-10-06T00:00:00Z"],
    ["scheduledFor", 20261006],
    ["recurring", "yes"],
    ["recurring", 1],
    ["recurring", null],
  ];

  it("parses each as sent on the events that take it", () => {
    const items = [
      { id: "sku-1", name: "Linen shirt", quantity: 2 },
      {
        id: "sku-2",
        name: "Wool scarf",
        category: "Accessories",
        quantity: 1,
        price: 24.5,
      },
    ];
    for (const recurring of [true, false]) {
      const sent = {
        ...conversion,
        items,
        scheduledFor: "2028-02-29",
        recurring,
      };
      expect(conversionEventSchema.parse(sent)).toEqual(sent);
    }
    const atTheCap = { ...conversion, items: itemsOfBytes(MAX_ITEMS_BYTES) };
    expect(conversionEventSchema.parse(atTheCap)).toEqual(atTheCap);
    const shown = { ...step, items: [item] };
    expect(eventSchema.parse(shown)).toEqual(shown);
  });

  it("drops a malformed one and accepts its batch, the event without the key", () => {
    for (const [key, value] of malformed) {
      const events = [{ ...conversion, [key]: value }];
      if (key === "items") events.push({ ...step, items: value } as never);
      const result = validateEventBatch({ v: 1, events }, clock);
      expect(
        result.accepted,
        `${key}: ${JSON.stringify(value)?.slice(0, 80)}`,
      ).toBe(true);
      if (!result.accepted) continue;
      for (const event of result.batch.events) {
        expect(JSON.parse(JSON.stringify(event))).not.toHaveProperty(key);
      }
    }
  });

  it("still refuses a key the event does not name", () => {
    expect(
      validateEventBatch(
        { v: 1, events: [{ ...conversion, sku: "LS-1" }] },
        clock,
      ),
    ).toEqual({ accepted: false, classification: "invalid_schema" });
    expect(
      validateEventBatch(
        { v: 1, events: [{ ...step, scheduledFor: "2028-02-29" }] },
        clock,
      ),
    ).toEqual({ accepted: false, classification: "invalid_schema" });
  });
});

/**
 * The optional field of 2.4.0 ([spec/data.md] § Validation): whether the
 * site's records hold no earlier conversion of that kind by the same person.
 */
describe("whether a conversion is the person's first", () => {
  const common = {
    eventId: "018f0e80-7b20-7000-8000-000000000001",
    sessionId: "018f0e80-7b20-7000-8000-000000000002",
    occurredAt: "2026-01-07T12:00:00.000Z",
  };
  const conversion = {
    ...common,
    kind: "conversion" as const,
    name: "purchase_completed",
    identifier: "order_123",
  };

  it("keeps true and false as sent, beside the recurrence", () => {
    for (const first of [true, false]) {
      const sent = { ...conversion, recurring: false, first };
      expect(conversionEventSchema.parse(sent)).toEqual(sent);
      const result = validateEventBatch({ v: 1, events: [sent] }, clock);
      expect(result.accepted).toBe(true);
      if (!result.accepted) continue;
      expect(result.batch.events[0]).toMatchObject({ first });
    }
  });

  it('drops "yes", 1 and null and accepts the batch, the conversion without the key', () => {
    for (const value of ["yes", 1, null]) {
      const result = validateEventBatch(
        { v: 1, events: [{ ...conversion, first: value }] },
        clock,
      );
      expect(result.accepted, JSON.stringify(value)).toBe(true);
      if (!result.accepted) continue;
      expect(result.batch.events).toHaveLength(1);
      expect(
        JSON.parse(JSON.stringify(result.batch.events[0])),
      ).not.toHaveProperty("first");
    }
  });

  it("refuses it on a step as invalid_schema", () => {
    expect(
      validateEventBatch(
        {
          v: 1,
          events: [
            {
              ...common,
              kind: "step",
              name: "checkout_started",
              first: true,
            },
          ],
        },
        clock,
      ),
    ).toEqual({ accepted: false, classification: "invalid_schema" });
  });
});

/**
 * The report a conversion's context carries under `__tl.tags`
 * ([spec/capture.md] § Tag sightings): the runtime's output is tested against
 * it, and the platform parses with it, so both sides of the wire read one
 * shape.
 */
describe("the tag sighting report", () => {
  const ga4 = { kind: "ga4", id: "G-ABC123XYZ9", event: null } as const;
  const meta = { kind: "meta", id: "123456789012345", event: "Purchase" };
  const ads = { kind: "google_ads", id: "AW-1234567890", event: null };

  it("accepts a report complete or not, with each kind and a valid id", () => {
    for (const complete of [true, false]) {
      expect(
        tagSightingReportSchema.safeParse({
          complete,
          sightings: [ga4, meta, ads],
        }).success,
      ).toBe(true);
    }
    expect(
      tagSightingReportSchema.safeParse({ complete: true, sightings: [] })
        .success,
    ).toBe(true);
  });

  it("accepts Meta with a null or a valid event", () => {
    for (const event of [null, "PageView", "Purchase", "custom_event_1"]) {
      expect(
        tagSightingReportSchema.safeParse({
          complete: true,
          sightings: [{ ...meta, event }],
        }).success,
      ).toBe(true);
    }
  });

  it("keeps keyed true or false on Meta and Google Ads, and reads none as unknown", () => {
    for (const sighting of [meta, ads]) {
      for (const keyed of [true, false]) {
        const report = { complete: true, sightings: [{ ...sighting, keyed }] };
        const parsed = tagSightingReportSchema.safeParse(report);
        expect(parsed.success, JSON.stringify(report)).toBe(true);
        expect(parsed.data?.sightings[0]).toMatchObject({ keyed });
      }
      const parsed = tagSightingReportSchema.safeParse({
        complete: true,
        sightings: [sighting],
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data?.sightings[0]).not.toHaveProperty("keyed");
    }
  });

  it("refuses keyed on GA4 and keyed that is not a boolean", () => {
    for (const sighting of [
      { ...ga4, keyed: true },
      { ...meta, keyed: "yes" },
      { ...ads, keyed: 1 },
      { ...meta, keyed: null },
    ]) {
      expect(
        tagSightingReportSchema.safeParse({
          complete: true,
          sightings: [sighting],
        }).success,
        JSON.stringify(sighting),
      ).toBe(false);
    }
  });

  it("accepts Google Ads with and without a conversion label", () => {
    for (const id of ["AW-1234567890", "AW-1234567890/AbC-12_xyz"]) {
      expect(
        tagSightingReportSchema.safeParse({
          complete: true,
          sightings: [{ ...ads, id }],
        }).success,
      ).toBe(true);
    }
  });

  it("refuses what the report does not name", () => {
    const refused: unknown[] = [
      // an unknown kind
      {
        complete: true,
        sightings: [{ kind: "tiktok", id: "123456", event: null }],
      },
      // an id of another kind's shape
      { complete: true, sightings: [{ ...ga4, id: "123456789012345" }] },
      { complete: true, sightings: [{ ...meta, id: "G-ABC123XYZ9" }] },
      { complete: true, sightings: [{ ...ads, id: "G-ABC123XYZ9" }] },
      // a GA4 or Google Ads sighting with an event
      { complete: true, sightings: [{ ...ga4, event: "purchase" }] },
      { complete: true, sightings: [{ ...ads, event: "conversion" }] },
      // an event with a space
      { complete: true, sightings: [{ ...meta, event: "Add To Cart" }] },
      // a seventeenth sighting
      {
        complete: false,
        sightings: Array.from({ length: MAX_TAG_SIGHTINGS + 1 }, () => meta),
      },
      // a report without `complete`
      { sightings: [meta] },
      // a key it does not name
      {
        complete: true,
        sightings: [meta],
        url: "https://www.facebook.com/tr/",
      },
      { complete: true, sightings: [{ ...meta, url: "https://x" }] },
    ];

    for (const report of refused) {
      expect(
        tagSightingReportSchema.safeParse(report).success,
        JSON.stringify(report),
      ).toBe(false);
    }
  });

  it("accepts a report without the kinds it could not read, or with them, each once", () => {
    for (const unread of [
      undefined,
      [],
      ["meta"],
      ["ga4", "meta", "google_ads"],
    ]) {
      expect(
        tagSightingReportSchema.safeParse({
          complete: true,
          sightings: [ga4],
          ...(unread === undefined ? {} : { unread }),
        }).success,
        JSON.stringify(unread),
      ).toBe(true);
    }
  });

  it("refuses a list of unread kinds that is not one of each at most", () => {
    for (const unread of [
      // an unknown kind
      ["tiktok"],
      // a kind twice
      ["meta", "meta"],
      // four entries
      ["ga4", "meta", "google_ads", "meta"],
      // a value that is not an array
      "meta",
    ]) {
      expect(
        tagSightingReportSchema.safeParse({
          complete: true,
          sightings: [meta],
          unread,
        }).success,
        JSON.stringify(unread),
      ).toBe(false);
    }
  });

  it("travels inside the free-form context the envelope already accepts", () => {
    const context = {
      [TAG_SIGHTINGS_CONTEXT_KEY]: { complete: true, sightings: [meta, ga4] },
    };
    expect(TAG_SIGHTINGS_CONTEXT_KEY).toBe("__tl.tags");
    expect(contextSchema.safeParse(context).success).toBe(true);
    expect(
      conversionEventSchema.safeParse({
        kind: "conversion",
        eventId: "018f0e80-7b20-7000-8000-000000000001",
        sessionId: "018f0e80-7b20-7000-8000-000000000002",
        name: "purchase_completed",
        occurredAt: "2026-01-07T12:00:00.000Z",
        identifier: "order_123",
        context,
      }).success,
    ).toBe(true);
  });
});

describe("the opening", () => {
  const common = {
    eventId: "018f0e80-7b20-7000-8000-000000000001",
    sessionId: "018f0e80-7b20-7000-8000-000000000002",
    occurredAt: "2026-01-07T12:00:00.000Z",
  };
  const start = {
    ...common,
    kind: "session_start" as const,
    name: "session_started",
    utm: {},
    landingPage: "https://shop.example/",
    device: "desktop" as const,
  };
  const batch = (...events: unknown[]) => ({ v: 1, events });

  it("parses a session start with the opening and without it, as sent", () => {
    expect(
      sessionStartEventSchema.parse({ ...start, opening: "page" }),
    ).toEqual({ ...start, opening: "page" });
    expect(sessionStartEventSchema.parse(start)).toEqual(start);
    const both = batch(
      { ...start, opening: "page" },
      { ...start, eventId: "018f0e80-7b20-7000-8000-000000000003" },
    );
    expect(validateEventBatch(both, clock)).toEqual({
      accepted: true,
      batch: both,
      flags: [],
    });
  });

  it("refuses any other value of the opening", () => {
    for (const opening of ["event", "PAGE", "", true, null]) {
      expect(validateEventBatch(batch({ ...start, opening }), clock)).toEqual({
        accepted: false,
        classification: "invalid_schema",
      });
    }
  });

  it("refuses the opening on a step, a conversion and an error", () => {
    const others = [
      { ...common, kind: "step", name: "checkout_started" },
      {
        ...common,
        kind: "conversion",
        name: "purchase_completed",
        identifier: "order_123",
      },
      {
        ...common,
        kind: "error",
        name: "checkout_error",
        message: "failed",
        stepName: "checkout_started",
      },
    ];
    for (const event of others) {
      expect(validateEventBatch(batch(event), clock).accepted).toBe(true);
      expect(
        validateEventBatch(batch({ ...event, opening: "page" }), clock),
      ).toEqual({ accepted: false, classification: "invalid_schema" });
    }
  });
});

describe("the visit a conversion brings", () => {
  const common = {
    eventId: "018f0e80-7b20-7000-8000-000000000001",
    sessionId: "018f0e80-7b20-7000-8000-000000000002",
    occurredAt: "2026-01-07T12:00:00.000Z",
  };
  const conversion = {
    ...common,
    kind: "conversion" as const,
    name: "purchase_completed",
    identifier: "order_123",
  };
  const visitId = "018f0e80-7b20-7000-8000-000000000003";

  it("keeps a visitId of 1 to 64 characters and leaves sessionId alone", () => {
    for (const value of [visitId, "a", "a".repeat(64)]) {
      const sent = { ...conversion, visitId: value };
      expect(conversionEventSchema.parse(sent)).toEqual(sent);
      const result = validateEventBatch({ v: 1, events: [sent] }, clock);
      expect(result.accepted).toBe(true);
    }
  });

  it("drops a malformed one and keeps the event", () => {
    for (const value of [1, null, "", "a".repeat(65), {}, true]) {
      const result = validateEventBatch(
        { v: 1, events: [{ ...conversion, visitId: value }] },
        clock,
      );
      expect(result.accepted, JSON.stringify(value)).toBe(true);
      if (!result.accepted) continue;
      expect(
        JSON.parse(JSON.stringify(result.batch.events[0])),
      ).not.toHaveProperty("visitId");
    }
  });

  it("still requires sessionId", () => {
    const without: Record<string, unknown> = { ...conversion, visitId };
    delete without.sessionId;
    expect(validateEventBatch({ v: 1, events: [without] }, clock)).toEqual({
      accepted: false,
      classification: "invalid_schema",
    });
  });

  it("refuses it on an error and a session start as invalid_schema", () => {
    const others = [
      {
        ...common,
        kind: "error",
        name: "capture_error",
        message: "x",
        stepName: "checkout_started",
      },
      {
        ...common,
        kind: "session_start",
        utm: {},
        landingPage: "https://shop.example/",
        device: "desktop",
      },
    ];
    for (const event of others) {
      expect(
        validateEventBatch({ v: 1, events: [{ ...event, visitId }] }, clock),
        event.kind,
      ).toEqual({ accepted: false, classification: "invalid_schema" });
    }
  });
});

describe("the identifier a step carries", () => {
  const common = {
    eventId: "018f0e80-7b20-7000-8000-000000000001",
    sessionId: "018f0e80-7b20-7000-8000-000000000002",
    occurredAt: "2026-01-07T12:00:00.000Z",
  };
  const step = { ...common, kind: "step" as const, name: "form_submitted" };
  const visitId = "018f0e80-7b20-7000-8000-000000000003";
  const wellFormed = {
    identifier: ["lead_123", "a", "a".repeat(256)],
    attribute: ["pro", "a", "a".repeat(64)],
    visitId: [visitId, "a", "a".repeat(64)],
  } as const;
  const malformed = {
    identifier: [1, null, "", "a".repeat(257), {}, true],
    attribute: [1, null, "", "a".repeat(65), {}, true],
    visitId: [1, null, "", "a".repeat(65), {}, true],
  } as const;

  it("keeps an identifier, an attribute and a visitId of their lengths", () => {
    for (const [key, values] of Object.entries(wellFormed)) {
      for (const value of values) {
        const sent = { ...step, [key]: value };
        const result = validateEventBatch({ v: 1, events: [sent] }, clock);
        expect(result.accepted, `${key} ${value.length}`).toBe(true);
        if (result.accepted) expect(result.batch.events[0]).toEqual(sent);
      }
    }
    const whole = {
      ...step,
      identifier: "lead_123",
      attribute: "pro",
      visitId,
    };
    expect(eventSchema.parse(whole)).toEqual(whole);
  });

  it("drops each malformed one and keeps the step and the others", () => {
    for (const [key, values] of Object.entries(malformed)) {
      for (const value of values) {
        const result = validateEventBatch(
          {
            v: 1,
            events: [
              {
                ...step,
                identifier: "lead_123",
                attribute: "pro",
                [key]: value,
              },
            ],
          },
          clock,
        );
        expect(result.accepted, `${key} ${JSON.stringify(value)}`).toBe(true);
        if (!result.accepted) continue;
        const event = JSON.parse(JSON.stringify(result.batch.events[0]));
        expect(event).not.toHaveProperty(key);
        for (const other of ["identifier", "attribute"].filter(
          (name) => name !== key,
        )) {
          expect(event).toHaveProperty(other);
        }
      }
    }
  });

  it("refuses an attribute on every other kind as invalid_schema", () => {
    const others = [
      { ...common, kind: "conversion", name: "lead", identifier: "lead_123" },
      {
        ...common,
        kind: "error",
        name: "capture_error",
        message: "x",
        stepName: "form_submitted",
      },
      {
        ...common,
        kind: "session_start",
        utm: {},
        landingPage: "https://site.example/",
        device: "desktop",
      },
    ];
    for (const event of others) {
      expect(
        validateEventBatch(
          { v: 1, events: [{ ...event, attribute: "pro" }] },
          clock,
        ),
        event.kind,
      ).toEqual({ accepted: false, classification: "invalid_schema" });
    }
  });

  it("refuses an identifier on an error and a session start", () => {
    const others = [
      {
        ...common,
        kind: "error",
        name: "capture_error",
        message: "x",
        stepName: "form_submitted",
      },
      {
        ...common,
        kind: "session_start",
        utm: {},
        landingPage: "https://site.example/",
        device: "desktop",
      },
    ];
    for (const event of others) {
      expect(
        validateEventBatch(
          { v: 1, events: [{ ...event, identifier: "lead_123" }] },
          clock,
        ),
        event.kind,
      ).toEqual({ accepted: false, classification: "invalid_schema" });
    }
  });

  it("still requires a conversion's identifier", () => {
    expect(
      conversionEventSchema.safeParse({
        ...common,
        kind: "conversion",
        name: "lead",
      }).success,
    ).toBe(false);
  });
});

describe("the custom event", () => {
  const custom = {
    kind: "custom_event" as const,
    eventId: "018f0e80-7b20-7000-8000-000000000001",
    sessionId: "018f0e80-7b20-7000-8000-000000000002",
    name: "contacto_directo",
    occurredAt: "2026-01-07T12:00:00.000Z",
  };

  it("accepts the common fields, an attribute and the tag sighting", () => {
    const sent = {
      ...custom,
      mode: "verification",
      attribute: "WhatsApp",
      context: {
        [TAG_SIGHTINGS_CONTEXT_KEY]: { complete: true, sightings: [] },
      },
    };
    expect(customEventSchema.parse(sent)).toEqual(sent);
    expect(validateEventBatch({ v: 1, events: [sent] }, clock)).toEqual({
      accepted: true,
      batch: { v: 1, events: [sent] },
      flags: [],
    });
    expect(eventSchema.parse(custom)).toEqual(custom);
  });

  it("reads an attribute of 1 to 64 characters and drops any other", () => {
    for (const attribute of ["a", "a".repeat(64)]) {
      const sent = { ...custom, attribute };
      expect(customEventSchema.parse(sent)).toEqual(sent);
    }
    for (const attribute of ["", "a".repeat(65), 1, null, {}, true]) {
      const result = validateEventBatch(
        { v: 1, events: [{ ...custom, attribute }] },
        clock,
      );
      expect(result.accepted, JSON.stringify(attribute)).toBe(true);
      if (!result.accepted) continue;
      const event = JSON.parse(JSON.stringify(result.batch.events[0]));
      expect(event).toEqual(custom);
      expect(event).not.toHaveProperty("attribute");
    }
  });

  it("refuses the batch on a key the contract does not name", () => {
    for (const [key, value] of [
      ["identifier", "lead_123"],
      ["value", 1],
      ["currency", "EUR"],
      ["items", []],
      ["visitId", "x"],
      ["scheduledFor", "2028-02-29"],
      ["recurring", true],
      ["first", true],
      ["href", "https://example.com/contacto"],
    ] as const) {
      expect(
        validateEventBatch(
          { v: 1, events: [{ ...custom, [key]: value }] },
          clock,
        ),
        key,
      ).toEqual({ accepted: false, classification: "invalid_schema" });
    }
  });

  it("keeps the envelope's version", () => {
    expect(EVENT_ENVELOPE_VERSION).toBe(1);
    expect(validateEventBatch({ v: 2, events: [custom] }, clock)).toEqual({
      accepted: false,
      classification: "unknown_version",
    });
  });
});
