import { eventSchema, type Event } from "@tracelog/event-contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCaptureEngine,
  matchDestination,
  normalizeHref,
  parseDestinations,
  PRE_CONSENT_CAP,
  selectDestination,
  TAG_SIGHTING_AFTER_MS,
  type CaptureStorage,
  type Clock,
  type Destination,
  type DestinationMatch,
  type DestinationsRequest,
  type TagSighting,
  type TagSightingPort,
  type TransportRequest,
} from "./index.js";

const whatsapp: DestinationMatch = { preset: "whatsapp" };
const web = (path: string, host = "example.com"): DestinationMatch => ({
  scheme: "https",
  host,
  path,
});

/** The cases of step 137 § The runtime: the same table the platform's docs pin. */
describe("matching a clicked href to a declared destination", () => {
  const rows: [string, DestinationMatch, string, boolean][] = [
    ["WhatsApp", whatsapp, "https://wa.me/34600123456?text=Hola", true],
    [
      "WhatsApp",
      whatsapp,
      "https://api.whatsapp.com/send?phone=3460123456",
      true,
    ],
    ["WhatsApp", whatsapp, "whatsapp://send?phone=34600123456", true],
    ["WhatsApp", whatsapp, "https://api.whatsapp.com/about", false],
    [
      "https://example.com/contacto",
      web("/contacto"),
      "http://www.example.com/contacto#form",
      true,
    ],
    [
      "https://example.com/contacto",
      web("/contacto"),
      "https://example.com/contacto/gracias?x=1",
      true,
    ],
    [
      "https://example.com/contacto",
      web("/contacto"),
      "https://example.com/contactos",
      false,
    ],
    ["https://example.com", web(""), "https://shop.example.com/", false],
    [
      "tel:+34600123456",
      { scheme: "tel", value: "+34600123456" },
      "tel:+34 600-123-456",
      true,
    ],
    [
      "tel:+34600123456",
      { scheme: "tel", value: "+34600123456" },
      "tel:600123456",
      false,
    ],
    [
      "mailto:hola@example.com",
      { scheme: "mailto", value: "hola@example.com" },
      "mailto:Hola@Example.com?subject=Hi",
      true,
    ],
  ];

  it.each(rows)("%s against %s: %s", (_declared, match, href, expected) => {
    expect(matchDestination(href, { match })).toBe(expected);
  });

  it("holds an empty path to every page of the host, www or not, in any case", () => {
    for (const href of [
      "https://example.com/",
      "http://WWW.Example.COM/a/b/c?x=1#y",
    ]) {
      expect(matchDestination(href, web(""))).toBe(true);
    }
    expect(
      matchDestination("https://example.com/a", web("", "www.example.com")),
    ).toBe(true);
  });

  it("compares the host and the path, never the query or the fragment", () => {
    expect(
      matchDestination(
        "https://example.com/other?next=/contacto",
        web("/contacto"),
      ),
    ).toBe(false);
    expect(
      matchDestination("https://example.com/other#/contacto", web("/contacto")),
    ).toBe(false);
    expect(
      matchDestination("https://example.com:8080/contacto", web("/contacto")),
    ).toBe(false);
  });

  it("matches nothing for a scheme no destination names", () => {
    for (const href of [
      "javascript:void(0)",
      "ftp://example.com/",
      "#top",
      "/contacto",
      "",
    ]) {
      expect(matchDestination(href, web(""))).toBe(false);
      expect(matchDestination(href, whatsapp)).toBe(false);
    }
  });

  it("normalises what it compares", () => {
    expect(normalizeHref("tel:+34 600-123-456")).toBe("+34600123456");
    expect(normalizeHref("tel:(+34) 600.123.456")).toBe("+34600123456");
    expect(normalizeHref("mailto:Hola@Example.com?subject=Hi")).toBe(
      "hola@example.com",
    );
    expect(normalizeHref("mailto:hola%40example.com")).toBe("hola@example.com");
    expect(normalizeHref("HTTP://WWW.Example.com/Contacto/")).toBe(
      "https://example.com/contacto",
    );
    expect(normalizeHref("https://example.com/?a=1#b")).toBe(
      "https://example.com",
    );
    expect(normalizeHref("#top")).toBeNull();
  });
});

describe("the destination one event counts a click under", () => {
  const destination = (
    label: string,
    match: DestinationMatch,
  ): Destination => ({
    label,
    match,
  });

  it("takes the longest path, whatever the order", () => {
    const home = destination("Home", web(""));
    const contact = destination("Contacto", web("/contacto"));
    const href = "https://example.com/contacto/gracias";
    expect(selectDestination(href, [home, contact])).toBe("Contacto");
    expect(selectDestination(href, [contact, home])).toBe("Contacto");
    expect(selectDestination("https://example.com/otra", [contact, home])).toBe(
      "Home",
    );
  });

  it("takes the first of a tie, in the plan's order", () => {
    const first = destination("Primero", web("/contacto"));
    const second = destination("Segundo", web("/contacto", "www.example.com"));
    expect(
      selectDestination("https://example.com/contacto", [first, second]),
    ).toBe("Primero");
    expect(
      selectDestination("https://example.com/contacto", [second, first]),
    ).toBe("Segundo");
  });

  it("takes a preset, a phone or an address before a web address", () => {
    const site = destination("Sitio", web("/a/b/c", "wa.me"));
    const preset = destination("WhatsApp", whatsapp);
    expect(selectDestination("https://wa.me/a/b/c", [site, preset])).toBe(
      "WhatsApp",
    );
    expect(
      selectDestination("tel:+34600123456", [
        destination("Sitio", web("")),
        destination("Teléfono", { scheme: "tel", value: "+34600123456" }),
      ]),
    ).toBe("Teléfono");
  });

  it("is null when none matches", () => {
    expect(
      selectDestination("https://other.example/", [
        destination("Home", web("")),
      ]),
    ).toBeNull();
    expect(selectDestination("https://example.com/", [])).toBeNull();
  });
});

describe("reading the destinations' body", () => {
  it("keeps what is well formed and refuses a body that is not one", () => {
    const good = {
      v: 1,
      events: [
        {
          name: "contacto_directo",
          destinations: [
            { label: "WhatsApp", match: whatsapp },
            { label: "Mal", match: { scheme: 3 } },
            { label: "", match: whatsapp },
          ],
        },
        { name: "Mal Nombre", destinations: [{ label: "x", match: whatsapp }] },
      ],
    };
    expect(parseDestinations(good)).toEqual([
      {
        name: "contacto_directo",
        destinations: [{ label: "WhatsApp", match: whatsapp }],
      },
    ]);
    for (const body of [null, "x", [], { v: 2, events: [] }, { v: 1 }]) {
      expect(parseDestinations(body)).toBeNull();
    }
  });
});

class MemoryStorage implements CaptureStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

class MutableClock implements Clock {
  constructor(private instant = new Date("2026-01-08T00:00:00.000Z")) {}
  now(): Date {
    return new Date(this.instant);
  }
  advance(milliseconds: number): void {
    this.instant = new Date(this.instant.getTime() + milliseconds);
  }
}

const validKey = `tl_pk_${"a".repeat(26)}`;
const acquisition = {
  utm: {},
  landingPage: "https://shop.example/",
  device: "desktop" as const,
};

const declaredBody = {
  v: 1,
  events: [
    {
      name: "contacto_directo",
      destinations: [
        { label: "WhatsApp", match: whatsapp },
        { label: "Teléfono", match: { scheme: "tel", value: "+34600123456" } },
        { label: "Sitio", match: web("") },
        { label: "Contacto", match: web("/contacto") },
      ],
    },
    {
      name: "visita_web",
      destinations: [{ label: "Sitio", match: web("") }],
    },
  ],
};

function setup(
  options: {
    read?: (request: DestinationsRequest) => Promise<unknown>;
    sightings?: TagSightingPort;
    storage?: MemoryStorage;
  } = {},
) {
  const clock = new MutableClock();
  const storage = options.storage ?? new MemoryStorage();
  const requests: TransportRequest[] = [];
  const reads: DestinationsRequest[] = [];
  const read = options.read ?? (() => Promise.resolve(declaredBody));
  const runtime = createCaptureEngine(
    {
      clock,
      storage,
      transport: {
        async send(request) {
          requests.push(request);
          return { status: 202 };
        },
      },
      destinations: {
        read(request) {
          reads.push(request);
          return read(request);
        },
      },
      ...(options.sightings === undefined
        ? {}
        : { sightings: options.sightings }),
    },
    acquisition,
  );
  runtime.engine.init({ key: validKey });
  sentBy.set(storage, requests);
  return { runtime, clock, storage, requests, reads };
}

type CustomEventRow = Extract<Event, { kind: "custom_event" }>;

function customEvents(requests: TransportRequest[]): CustomEventRow[] {
  return requests
    .flatMap((request) => request.batch.events)
    .filter((event): event is CustomEventRow => event.kind === "custom_event");
}

const sentBy = new WeakMap<MemoryStorage, TransportRequest[]>();

/** Every custom event the runtime has taken: sent, or still queued. */
function queued(storage: MemoryStorage): CustomEventRow[] {
  const stored = storage.values.get("__tl.q");
  const events = [
    ...(sentBy.get(storage) ?? []).flatMap((request) => request.batch.events),
    ...(stored === undefined
      ? []
      : (JSON.parse(stored) as { events: Event[] }).events),
  ].filter((event): event is CustomEventRow => event.kind === "custom_event");
  return events.filter(
    (event, index) =>
      events.findIndex((other) => other.eventId === event.eventId) === index,
  );
}

describe("the custom event call", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is held before consent: no storage, no traffic, no read", async () => {
    const { runtime, storage, requests, reads } = setup();
    runtime.engine.customEvent("contacto_directo", { attribute: "whatsapp" });
    await vi.advanceTimersByTimeAsync(60_000);

    expect([...storage.values.keys()]).toEqual([]);
    expect(requests).toEqual([]);
    expect(reads).toEqual([]);
  });

  it("is sent once consent is granted, as a custom_event the contract accepts", async () => {
    const { runtime, storage, requests } = setup();
    runtime.engine.customEvent("contacto_directo", { attribute: "whatsapp" });
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);

    const [event] = queued(storage);
    expect(event).toMatchObject({
      kind: "custom_event",
      name: "contacto_directo",
      attribute: "whatsapp",
    });
    expect(eventSchema.safeParse(event).success).toBe(true);
    for (const key of ["identifier", "value", "items", "visitId"]) {
      expect(event).not.toHaveProperty(key);
    }
    expect(requests.length).toBeGreaterThan(0);
  });

  it("drops an invalid name and a malformed attribute, keeping the event", () => {
    const { runtime, storage } = setup();
    runtime.engine.consent.grant();
    runtime.engine.customEvent("Not A Name");
    runtime.engine.customEvent("contacto_directo", {
      attribute: "a".repeat(65),
    });
    const [event] = queued(storage);
    expect(queued(storage)).toHaveLength(1);
    expect(event).not.toHaveProperty("attribute");
    expect(runtime.drops()).toEqual([{ reason: "invalid_event", count: 1 }]);
  });

  it("holds at most 100 calls before consent, with the others", () => {
    const { runtime, storage } = setup();
    for (let index = 0; index < 60; index += 1) {
      runtime.engine.step("checkout_started");
    }
    for (let index = 0; index < 60; index += 1) {
      runtime.engine.customEvent("contacto_directo");
    }
    runtime.engine.consent.grant();
    expect(queued(storage)).toHaveLength(PRE_CONSENT_CAP - 60);
  });

  it("is forgotten on a denial", () => {
    const { runtime, storage } = setup();
    runtime.engine.customEvent("contacto_directo");
    runtime.engine.consent.deny();
    runtime.engine.consent.grant();
    expect(queued(storage)).toEqual([]);
  });

  it("waits ten seconds for its tag sighting as a conversion does", async () => {
    const sighting: TagSighting = {
      kind: "ga4",
      id: "G-ABCD1234",
      event: null,
    };
    const port: TagSightingPort = {
      start() {},
      stop() {},
      observing: () => true,
      around: () => [sighting],
    };
    const { runtime, clock, requests } = setup({ sightings: port });
    runtime.engine.consent.grant();
    runtime.engine.customEvent("contacto_directo");

    await vi.advanceTimersByTimeAsync(0);
    expect(customEvents(requests)).toEqual([]);

    clock.advance(TAG_SIGHTING_AFTER_MS);
    await vi.advanceTimersByTimeAsync(TAG_SIGHTING_AFTER_MS);
    const [event] = customEvents(requests);
    expect(event?.context).toEqual({
      "__tl.tags": { complete: true, sightings: [sighting] },
    });
  });

  it("is released at once by a hidden page", async () => {
    const port: TagSightingPort = {
      start() {},
      stop() {},
      observing: () => true,
      around: () => [],
    };
    const { runtime, requests } = setup({ sightings: port });
    runtime.engine.consent.grant();
    runtime.engine.customEvent("contacto_directo");
    await runtime.flush(true);
    expect(customEvents(requests)).toHaveLength(1);
  });
});

describe("the destinations' read", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is made after consent, once, at the route derived from the endpoint", async () => {
    const { runtime, reads } = setup();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads).toEqual([]);

    runtime.engine.consent.grant();
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toEqual([{ endpoint: "/v1/destinations", key: validKey }]);
  });

  it("replaces the last segment of an absolute endpoint, whatever its host", async () => {
    const reads: DestinationsRequest[] = [];
    const runtime = createCaptureEngine(
      {
        clock: new MutableClock(),
        storage: new MemoryStorage(),
        transport: { send: () => Promise.resolve({ status: 202 }) },
        destinations: {
          read(request) {
            reads.push(request);
            return Promise.resolve(declaredBody);
          },
        },
      },
      acquisition,
    );
    runtime.engine.init({
      key: validKey,
      endpoint: "https://api.tracelog.io/v1/events",
    });
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads[0]?.endpoint).toBe("https://api.tracelog.io/v1/destinations");
  });

  it("keeps the last good body under __tl.d only after the grant", async () => {
    const { runtime, storage } = setup();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(storage.values.has("__tl.d")).toBe(false);

    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.parse(storage.values.get("__tl.d")!)).toEqual(declaredBody);
  });

  it("uses the stored copy only when the read fails", async () => {
    const storage = new MemoryStorage();
    const stored = {
      v: 1,
      events: [
        {
          name: "contacto_directo",
          destinations: [
            { label: "Viejo", match: web("/viejo", "old.example.com") },
          ],
        },
      ],
    };
    storage.setItem("__tl.d", JSON.stringify(stored));

    const answered = setup({ storage });
    answered.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    answered.runtime.linkClick("https://old.example.com/viejo");
    expect(queued(storage)).toEqual([]);
    expect(JSON.parse(storage.values.get("__tl.d")!)).toEqual(declaredBody);

    const failing = new MemoryStorage();
    failing.setItem("__tl.d", JSON.stringify(stored));
    const failed = setup({
      storage: failing,
      read: () => Promise.reject(new Error("offline")),
    });
    failed.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    failed.runtime.linkClick("https://old.example.com/viejo");
    expect(queued(failing).map((event) => event.attribute)).toEqual(["Viejo"]);
    expect(JSON.parse(failing.values.get("__tl.d")!)).toEqual(stored);
  });

  it("is a failure when the body is not one, and never throws or blocks other events", async () => {
    const { runtime, storage, requests } = setup({
      read: () => Promise.resolve({ v: 9 }),
    });
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");
    await vi.advanceTimersByTimeAsync(0);
    runtime.linkClick("https://example.com/contacto");
    expect(queued(storage)).toEqual([]);
    expect(runtime.watchingLinks()).toBe(false);
    expect(
      requests
        .flatMap((request) => request.batch.events)
        .some((event) => event.kind === "step"),
    ).toBe(true);
    expect(storage.values.has("__tl.d")).toBe(false);
  });

  it("is deleted by a denial, and an answer that arrives after it is ignored", async () => {
    let answer: (body: unknown) => void = () => undefined;
    const { runtime, storage } = setup({
      read: () => new Promise((resolve) => (answer = resolve)),
    });
    runtime.engine.consent.grant();
    runtime.engine.consent.deny();
    answer(declaredBody);
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.values.has("__tl.d")).toBe(false);
    expect(runtime.watchingLinks()).toBe(false);

    const granted = setup();
    granted.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(granted.storage.values.has("__tl.d")).toBe(true);
    granted.runtime.engine.consent.deny();
    expect(granted.storage.values.has("__tl.d")).toBe(false);
    expect([...granted.storage.values.keys()]).toEqual(["__tl.c"]);
  });

  it("reads nothing, uses no stored copy and counts no link when the endpoint does not end in /events", async () => {
    const reads: DestinationsRequest[] = [];
    const storage = new MemoryStorage();
    storage.setItem("__tl.d", JSON.stringify(declaredBody));
    const runtime = createCaptureEngine(
      {
        clock: new MutableClock(),
        storage,
        transport: { send: () => Promise.resolve({ status: 202 }) },
        destinations: {
          read(request) {
            reads.push(request);
            return Promise.resolve(declaredBody);
          },
        },
      },
      acquisition,
    );
    runtime.engine.init({
      key: validKey,
      endpoint: "https://x.example/ingest",
    });
    expect(runtime.watchingLinks()).toBe(false);
    runtime.linkClick("https://wa.me/1");
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    runtime.linkClick("https://wa.me/1");
    expect(reads).toEqual([]);
    expect(runtime.watchingLinks()).toBe(false);
    expect(
      (
        JSON.parse(storage.values.get("__tl.q") ?? "{}") as { events?: Event[] }
      ).events?.filter((event) => event.kind === "custom_event") ?? [],
    ).toEqual([]);
  });

  it("does not read with a key that is not a public key", async () => {
    const reads: DestinationsRequest[] = [];
    const runtime = createCaptureEngine(
      {
        clock: new MutableClock(),
        storage: new MemoryStorage(),
        transport: { send: () => Promise.resolve({ status: 202 }) },
        destinations: {
          read(request) {
            reads.push(request);
            return Promise.resolve(declaredBody);
          },
        },
      },
      acquisition,
    );
    runtime.engine.init({ key: "" });
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toEqual([]);
  });
});

describe("a click on a declared link", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function granted(options: Parameters<typeof setup>[0] = {}) {
    const harness = setup(options);
    harness.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    return harness;
  }

  it("sends the event with the destination's label, never the href", async () => {
    const { runtime, storage, requests } = await granted();
    runtime.linkClick("https://wa.me/34600123456?text=Hola%20soy%20Ana");
    await vi.advanceTimersByTimeAsync(0);

    const [event] = queued(storage);
    expect(event).toMatchObject({
      kind: "custom_event",
      name: "contacto_directo",
      attribute: "WhatsApp",
    });
    expect(eventSchema.safeParse(event).success).toBe(true);
    const everything = JSON.stringify([storage.values.get("__tl.q"), requests]);
    expect(everything).not.toContain("wa.me");
    expect(everything).not.toContain("Ana");
  });

  it("sends nothing for a click that matches no destination", async () => {
    const { runtime, storage, requests } = await granted();
    runtime.linkClick("https://other.example/contacto");
    runtime.linkClick("mailto:nadie@example.com");
    runtime.linkClick("#top");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(queued(storage)).toEqual([]);
    expect(customEvents(requests)).toEqual([]);
  });

  it("sends once for each event and destination on a page load, under the longest match", async () => {
    const { runtime, storage } = await granted();
    runtime.linkClick("https://example.com/contacto/gracias");
    runtime.linkClick("https://example.com/contacto");
    runtime.linkClick("https://www.example.com/contacto?x=1");
    expect(
      queued(storage).map((event) => [event.name, event.attribute]),
    ).toEqual([
      ["contacto_directo", "Contacto"],
      ["visita_web", "Sitio"],
    ]);

    runtime.linkClick("https://example.com/otra");
    expect(
      queued(storage).map((event) => [event.name, event.attribute]),
    ).toEqual([
      ["contacto_directo", "Contacto"],
      ["visita_web", "Sitio"],
      ["contacto_directo", "Sitio"],
    ]);
  });

  it("sends each custom event the click matches its own", async () => {
    const body = {
      v: 1,
      events: [
        {
          name: "primero",
          destinations: [{ label: "Raiz", match: web("") }],
        },
        {
          name: "segundo",
          destinations: [{ label: "Contacto", match: web("/contacto") }],
        },
      ],
    };
    const { runtime, storage } = await granted({
      read: () => Promise.resolve(body),
    });
    runtime.linkClick("https://example.com/contacto");
    expect(
      queued(storage).map((event) => [event.name, event.attribute]),
    ).toEqual([
      ["primero", "Raiz"],
      ["segundo", "Contacto"],
    ]);
  });

  it("waits for consent and for the read, and counts at the instant of the click", async () => {
    let answer: (body: unknown) => void = () => undefined;
    const { runtime, clock, storage, requests } = setup({
      read: () => new Promise((resolve) => (answer = resolve)),
    });
    const clicked = clock.now();
    runtime.linkClick("https://wa.me/34600123456");
    expect([...storage.values.keys()]).toEqual([]);
    expect(requests).toEqual([]);

    clock.advance(1_000);
    runtime.engine.consent.grant();
    clock.advance(1_000);
    runtime.linkClick("tel:+34600123456");
    clock.advance(1_000);
    expect(queued(storage)).toEqual([]);

    answer(declaredBody);
    await vi.advanceTimersByTimeAsync(0);
    const events = queued(storage);
    expect(events.map((event) => event.attribute)).toEqual([
      "WhatsApp",
      "Teléfono",
    ]);
    expect(events[0]?.occurredAt).toBe(clicked.toISOString());
    expect(events[1]?.occurredAt).toBe(
      new Date(clicked.getTime() + 2_000).toISOString(),
    );
  });

  it("drops what waited when the visitor denies", async () => {
    let answer: (body: unknown) => void = () => undefined;
    const { runtime, storage } = setup({
      read: () => new Promise((resolve) => (answer = resolve)),
    });
    runtime.linkClick("https://wa.me/34600123456");
    runtime.engine.consent.grant();
    runtime.linkClick("tel:+34600123456");
    runtime.engine.consent.deny();
    answer(declaredBody);
    await vi.advanceTimersByTimeAsync(0);
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(queued(storage)).toEqual([]);
  });

  it("holds clicks under the cap of 100 shared with the calls, dropping the rest", async () => {
    let answer: (body: unknown) => void = () => undefined;
    const { runtime, storage } = setup({
      read: () => new Promise((resolve) => (answer = resolve)),
    });
    for (let index = 0; index < 40; index += 1) {
      runtime.engine.step("checkout_started");
    }
    for (let index = 0; index < 100; index += 1) {
      runtime.linkClick(`https://example.com/p${index}`);
    }
    runtime.engine.consent.grant();
    answer({
      v: 1,
      events: [
        {
          name: "visita_web",
          destinations: Array.from({ length: 100 }, (_, index) => ({
            label: `P${index}`,
            match: web(`/p${index}`),
          })),
        },
      ],
    });
    await vi.advanceTimersByTimeAsync(0);
    // 40 steps held, so 60 of the 100 clicks fit beside them.
    expect(queued(storage).map((event) => event.attribute)).toEqual(
      Array.from({ length: 60 }, (_, index) => `P${index}`),
    );
  });

  it("counts nothing when the read answers no destination", async () => {
    const { runtime, storage } = await granted({
      read: () => Promise.resolve({ v: 1, events: [] }),
    });
    expect(runtime.watchingLinks()).toBe(false);
    runtime.linkClick("https://wa.me/34600123456");
    expect(queued(storage)).toEqual([]);
  });

  it("watches while it may still count something", async () => {
    const { runtime } = setup();
    expect(runtime.watchingLinks()).toBe(true);
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.watchingLinks()).toBe(true);
    runtime.engine.consent.deny();
    expect(runtime.watchingLinks()).toBe(false);
  });
});
