import {
  eventBatchSchema,
  eventSchema,
  MAX_BATCH_BYTES,
  MAX_CONTEXT_BYTES,
  MAX_ITEMS_BYTES,
  TAG_SIGHTINGS_CONTEXT_KEY,
  tagSightingReportSchema,
} from "@tracelog/event-contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCaptureEngine,
  TAG_SIGHTING_AFTER_MS,
  type AcquisitionContext,
  type CaptureStorage,
  type CaptureTransport,
  type DropCount,
  type TagSighting,
  type TagSightingKind,
  type TagSightingPort,
  type TransportResponse,
  type Clock,
} from "./index.js";
import type { Event } from "@tracelog/event-contract";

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

const acquisition: AcquisitionContext = {
  referrer: "https://search.example/",
  utm: { source: "search", medium: "organic", campaign: "winter_launch" },
  landingPage: "https://shop.example/checkout",
  device: "desktop",
};

const validKey = `tl_pk_${"a".repeat(26)}`;

interface StoredQueueForTest {
  events: Event[];
  drops: Partial<Record<DropCount["reason"], number>>;
}

function queue(storage: MemoryStorage): StoredQueueForTest {
  return JSON.parse(
    storage.values.get("__tl.q") ?? '{"events":[],"drops":{}}',
  ) as StoredQueueForTest;
}

function setup(
  responses: Array<TransportResponse | Error> = [],
  captureAcquisition = acquisition,
  sightings?: TagSightingPort,
  storage = new MemoryStorage(),
) {
  const clock = new MutableClock();
  const requests: Parameters<CaptureTransport["send"]>[0][] = [];
  const transport: CaptureTransport = {
    async send(request) {
      requests.push(request);
      const response = responses.shift() ?? { status: 202 };
      if (response instanceof Error) throw response;
      return response;
    },
  };
  const runtime = createCaptureEngine(
    {
      transport,
      storage,
      clock,
      ...(sightings === undefined ? {} : { sightings }),
    },
    captureAcquisition,
  );
  runtime.engine.init({ key: validKey });
  return { runtime, storage, clock, requests };
}

describe("capture engine", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("creates no storage, identifier, or request before consent and caps memory at 100", async () => {
    const { runtime, storage, requests } = setup();

    for (let index = 0; index < 101; index += 1) {
      runtime.engine.step("checkout_started", { index });
    }
    await vi.advanceTimersByTimeAsync(60_000);

    expect([...storage.values.keys()]).toEqual([]);
    expect(requests).toEqual([]);

    runtime.engine.consent.grant();
    expect(queue(storage).events).toHaveLength(101);
  });

  it("denial clears buffered and persisted capture state", () => {
    const { runtime, storage } = setup();
    runtime.engine.step("checkout_started");
    runtime.engine.consent.grant();
    runtime.engine.consent.deny();

    expect([...storage.values.entries()]).toEqual([["__tl.c", "denied"]]);
    expect(runtime.engine.consent.state()).toBe("denied");
  });

  it.each([202, 400])(
    "stores nothing when a send that left before the denial is answered %i",
    async (status) => {
      const storage = new MemoryStorage();
      const answers: ((response: TransportResponse) => void)[] = [];
      const runtime = createCaptureEngine(
        {
          transport: {
            send: () => new Promise((answer) => answers.push(answer)),
          },
          storage,
          clock: new MutableClock(),
        },
        acquisition,
      );
      runtime.engine.init({ key: validKey });
      runtime.engine.consent.grant();
      runtime.engine.step("checkout_started");
      expect(answers.length).toBeGreaterThan(0);

      runtime.engine.consent.deny();
      for (const answer of answers) answer({ status });
      await vi.advanceTimersByTimeAsync(60_000);

      expect([...storage.values.entries()]).toEqual([["__tl.c", "denied"]]);
    },
  );

  /**
   * A refusal is the one thing remembered before any grant: one key, no
   * identifier, nothing else, so the visitor who refused is not asked again by
   * the runtime on the next load ([spec/capture.md] § Consent first).
   */
  it("remembers a denial before any grant as one key and nothing else", () => {
    const { runtime, storage, requests } = setup();
    runtime.engine.step("checkout_started");
    runtime.engine.consent.deny();

    expect([...storage.values.entries()]).toEqual([["__tl.c", "denied"]]);
    expect(requests).toEqual([]);

    const next = createCaptureEngine(
      {
        transport: { send: async () => ({ status: 202 }) },
        storage,
        clock: new MutableClock(),
      },
      acquisition,
    );
    next.engine.init({ key: validKey });
    next.engine.step("checkout_started");
    expect(next.engine.consent.state()).toBe("denied");
    expect([...storage.values.entries()]).toEqual([["__tl.c", "denied"]]);
  });

  /**
   * A grant lasts the page it was given on: the integrator grants on every load
   * while consent stands, so a grant never outlives the banner that gave it
   * ([spec/capture.md] § Consent first).
   */
  it("does not remember a grant, and deletes one an earlier runtime stored", async () => {
    const { runtime, storage } = setup();
    runtime.engine.consent.grant();
    expect(storage.values.has("__tl.c")).toBe(false);

    const legacy = new MemoryStorage();
    legacy.setItem("__tl.c", "granted");
    const next = setup([], acquisition, undefined, legacy);
    next.runtime.engine.step("checkout_started");
    await vi.advanceTimersByTimeAsync(60_000);

    expect(next.runtime.engine.consent.state()).toBe("unknown");
    expect([...legacy.values.keys()]).toEqual([]);
    expect(next.requests).toEqual([]);
  });

  it("keeps this page's grant through a second init", () => {
    const { runtime, storage } = setup();
    runtime.engine.consent.grant();
    runtime.engine.init({ key: validKey });

    expect(runtime.engine.consent.state()).toBe("granted");
    runtime.engine.step("checkout_started");
    expect(queue(storage).events.map((event) => event.kind)).toEqual([
      "session_start",
      "step",
    ]);
  });

  it("deletes a remembered denial when the visitor grants", () => {
    const refused = new MemoryStorage();
    refused.setItem("__tl.c", "denied");
    const { runtime } = setup([], acquisition, undefined, refused);
    expect(runtime.engine.consent.state()).toBe("denied");

    runtime.engine.consent.grant();
    expect(refused.values.has("__tl.c")).toBe(false);
    expect(runtime.engine.consent.state()).toBe("granted");
  });

  it("rotates a UUIDv7 session at 30 minutes and emits session_start first", () => {
    const { runtime, storage, clock } = setup();
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");
    const firstSession = storage.values.get("__tl.s");

    clock.advance(30 * 60 * 1000);
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      value: 99.95,
      currency: "EUR",
    });

    const events = queue(storage).events;
    const secondSession = storage.values.get("__tl.s");
    expect(firstSession).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(secondSession).not.toBe(firstSession);
    expect(events.map((event) => event.kind)).toEqual([
      "session_start",
      "step",
      "session_start",
      "conversion",
    ]);
    expect(events[2]?.sessionId).toBe(secondSession);
  });

  it("keeps 200 queued events FIFO, drops oldest, and counts overflow", () => {
    const { runtime, storage } = setup();
    runtime.engine.consent.grant();
    for (let index = 0; index < 201; index += 1) {
      runtime.engine.step("checkout_started", { index });
    }

    const stored = queue(storage);
    expect(stored.events).toHaveLength(200);
    expect(stored.events[0]).toMatchObject({
      kind: "step",
      context: { index: 1 },
    });
    expect(stored.drops).toEqual({ queue_overflow: 2 });
  });

  it("keeps the bodies in flight within the keepalive budget together", async () => {
    const { runtime, requests } = setup();
    runtime.engine.consent.grant();
    for (let index = 0; index < 80; index += 1) {
      runtime.engine.step("checkout_started", {
        index,
        padding: "x".repeat(7_500),
      });
    }

    // Nothing has settled yet, so every send so far is in flight at once.
    const bytes = requests.map(
      (request) =>
        new TextEncoder().encode(JSON.stringify(request.batch)).byteLength,
    );
    expect(requests.length).toBeGreaterThan(1);
    expect(bytes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(
      64 * 1024,
    );
    expect(requests.every((request) => request.keepalive)).toBe(true);

    await vi.advanceTimersByTimeAsync(0);
    await runtime.flush();
    const batch = requests[requests.length - 1]?.batch;
    expect(batch).toBeDefined();
    expect(eventBatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.events.length).toBeLessThanOrEqual(50);
    expect(
      new TextEncoder().encode(JSON.stringify(batch)).byteLength,
    ).toBeLessThanOrEqual(64 * 1024);
  });

  /**
   * No batch can carry an event over the budget on its own, so left at the
   * head of the queue it would hold everything behind it until overflow shifted
   * it out. It is dropped and counted instead, and the queue moves.
   */
  it("drops an event no batch can carry as invalid and keeps delivering", async () => {
    const { runtime, storage, requests } = setup([], {
      ...acquisition,
      landingPage: `https://shop.example/?q=${"x".repeat(MAX_BATCH_BYTES)}`,
    });
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");
    await vi.advanceTimersByTimeAsync(0);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.batch.events.map((event) => event.kind)).toEqual([
      "step",
    ]);
    expect(queue(storage)).toEqual({ events: [], drops: { invalid_event: 1 } });
    expect(runtime.drops()).toEqual([{ reason: "invalid_event", count: 1 }]);
  });

  it("marks verification traffic and preserves keepalive delivery", async () => {
    const { runtime, requests } = setup([], {
      ...acquisition,
      mode: "verification",
    });
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    await runtime.flush(true);

    expect(requests[0]?.keepalive).toBe(true);
    expect(
      requests[0]?.batch.events.every((event) => event.mode === "verification"),
    ).toBe(true);
  });

  it("uses deterministic exponential retry delays", async () => {
    const { runtime, requests, clock } = setup([
      new Error("offline"),
      new Error("offline"),
      { status: 202 },
    ]);
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    await runtime.flush();
    expect(requests).toHaveLength(1);
    clock.advance(999);
    await vi.advanceTimersByTimeAsync(999);
    expect(requests).toHaveLength(1);
    clock.advance(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(2);
    clock.advance(1_999);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(requests).toHaveLength(2);
    clock.advance(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(3);
  });

  it("opens after five failures and admits one half-open probe after 60 seconds", async () => {
    const { runtime, requests, clock } = setup([
      new Error("offline"),
      new Error("offline"),
      { status: 503 },
      { status: 500 },
      new Error("offline"),
      { status: 202 },
    ]);
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    await runtime.flush();
    for (const delay of [1_000, 2_000, 4_000, 8_000]) {
      clock.advance(delay);
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(requests).toHaveLength(5);
    expect(runtime.circuitState()).toBe("open");

    clock.advance(59_999);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(requests).toHaveLength(5);
    clock.advance(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(requests).toHaveLength(6);
    expect(runtime.circuitState()).toBe("closed");
  });

  /**
   * A click that navigates to another site may fire no hide event at all, and
   * a send started by the click itself is the one that arrives, so a step
   * leaves when it is taken — beside a send still in flight, with keepalive
   * ([spec/capture.md] § Delivery).
   */
  it("sends a step when it is taken, beside a send still in flight", () => {
    const storage = new MemoryStorage();
    const requests: Parameters<CaptureTransport["send"]>[0][] = [];
    const runtime = createCaptureEngine(
      {
        transport: {
          send(request) {
            requests.push(request);
            return new Promise<TransportResponse>(() => undefined);
          },
        },
        storage,
        clock: new MutableClock(),
      },
      acquisition,
    );
    runtime.engine.init({ key: validKey });
    runtime.engine.consent.grant();

    runtime.engine.step("pricing_viewed");
    runtime.engine.step("signup_started");

    expect(
      requests.map((request) =>
        request.batch.events.map((event) => event.name),
      ),
    ).toEqual([["session_started", "pricing_viewed"], ["signup_started"]]);
    expect(requests.every((request) => request.keepalive)).toBe(true);
  });

  it("sends at page hide while the circuit is open, and not when a step is taken", async () => {
    const { runtime, requests, clock } = setup([
      new Error("offline"),
      new Error("offline"),
      new Error("offline"),
      new Error("offline"),
      new Error("offline"),
    ]);
    runtime.engine.consent.grant();
    runtime.engine.step("pricing_viewed");
    await vi.advanceTimersByTimeAsync(0);
    for (const delay of [1_000, 2_000, 4_000, 8_000]) {
      clock.advance(delay);
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(runtime.circuitState()).toBe("open");
    expect(requests).toHaveLength(5);

    runtime.engine.step("signup_started");
    expect(requests).toHaveLength(5);

    await runtime.flush(true);
    expect(requests).toHaveLength(6);
    expect(requests[5]?.keepalive).toBe(true);
    expect(requests[5]?.batch.events.map((event) => event.name)).toEqual([
      "session_started",
      "pricing_viewed",
      "signup_started",
    ]);
  });

  it("does not retry 4xx batches and counts every rejected event", async () => {
    const { runtime, storage, requests } = setup([{ status: 403 }]);
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    await runtime.flush();
    expect(requests).toHaveLength(1);
    expect(queue(storage)).toEqual({
      events: [],
      drops: { server_rejected: 2 },
    });
  });

  /**
   * The one 4xx that is transient by construction: the ingestion limit is per
   * public key, so a busy minute refuses sound events. They are kept and
   * retried, never counted as rejected ([spec/capture.md] § Delivery).
   */
  it("keeps a rate-limited batch and retries it", async () => {
    const { runtime, storage, requests } = setup([
      { status: 429 },
      { status: 202 },
    ]);
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    await runtime.flush();
    expect(requests).toHaveLength(1);
    expect(queue(storage).events).toHaveLength(2);
    expect(queue(storage).drops).toEqual({});

    await vi.advanceTimersByTimeAsync(1000);
    expect(requests).toHaveLength(2);
    expect(queue(storage)).toEqual({ events: [], drops: {} });
  });

  it("captures errors only after a declared event and attaches the latest name", () => {
    const { runtime, storage } = setup();
    runtime.engine.consent.grant();
    runtime.captureError("outside the path");
    runtime.engine.step("checkout_started");
    runtime.captureError("é".repeat(600));

    const errors = queue(storage).events.filter(
      (event) => event.kind === "error",
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      name: "capture_error",
      stepName: "checkout_started",
    });
    expect(new TextEncoder().encode(errors[0]!.message).byteLength).toBe(1024);
  });
});

/**
 * A port the test drives: whether it observes, and what it answers. The one
 * that reads the page is `capture-web`'s; the engine only asks.
 */
class FakeSightingPort implements TagSightingPort {
  started = 0;
  stopped = 0;
  supported = true;
  answer: TagSighting[] | null = [];
  readonly asked: Date[] = [];
  private active = false;

  start(): void {
    this.started += 1;
    this.active = this.supported;
  }

  stop(): void {
    this.stopped += 1;
    this.active = false;
  }

  observing(): boolean {
    return this.active;
  }

  around(at: Date): TagSighting[] | null {
    this.asked.push(at);
    return this.answer;
  }
}

/** A port that can also say which kinds it saw requested and could not read. */
class FakeUnreadPort extends FakeSightingPort {
  unread: TagSightingKind[] | null = [];
  readonly askedUnread: Date[] = [];

  unreadAround(at: Date): TagSightingKind[] | null {
    this.askedUnread.push(at);
    return this.unread;
  }
}

const metaPurchase: TagSighting = {
  kind: "meta",
  id: "123456789012345",
  event: "Purchase",
};
const ga4: TagSighting = { kind: "ga4", id: "G-ABC123XYZ9", event: null };

/** The engine's clock and its timers move together, a tenth of a second at a time. */
async function elapse(clock: MutableClock, milliseconds: number) {
  for (let passed = 0; passed < milliseconds; passed += 100) {
    clock.advance(100);
    await vi.advanceTimersByTimeAsync(100);
  }
}

function sent(requests: Parameters<CaptureTransport["send"]>[0][]): Event[] {
  return requests.flatMap((request) => request.batch.events);
}

function conversionsSent(
  requests: Parameters<CaptureTransport["send"]>[0][],
): Event[] {
  return sent(requests).filter((event) => event.kind === "conversion");
}

function reportOf(event: Event | undefined) {
  return event?.context?.[TAG_SIGHTINGS_CONTEXT_KEY];
}

/** [spec/capture.md] § Tag sightings */
describe("tag sightings", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("holds a conversion ten seconds, then sends exactly what the port saw around it, complete", async () => {
    const port = new FakeSightingPort();
    port.answer = [metaPurchase, ga4];
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    const at = clock.now();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });

    await elapse(clock, TAG_SIGHTING_AFTER_MS - 100);
    expect(sent(requests).map((event) => event.kind)).toEqual([
      "session_start",
    ]);

    await elapse(clock, 100);
    const [conversion] = conversionsSent(requests);
    expect(conversion?.context).toEqual({
      [TAG_SIGHTINGS_CONTEXT_KEY]: {
        complete: true,
        sightings: [metaPurchase, ga4],
      },
    });
    expect(
      tagSightingReportSchema.safeParse(reportOf(conversion)).success,
    ).toBe(true);
    expect(port.asked).toEqual([at]);
  });

  it("carries the kinds the port could not read after the sightings, and only when it answers them", async () => {
    async function reportFrom(port: TagSightingPort, hideAfter?: number) {
      const { runtime, clock, requests } = setup([], acquisition, port);
      runtime.engine.consent.grant();
      runtime.engine.conversion("purchase_completed", {
        identifier: "order_123",
      });
      if (hideAfter === undefined) {
        await elapse(clock, TAG_SIGHTING_AFTER_MS);
      } else {
        clock.advance(hideAfter);
        await runtime.flush(true);
      }
      return { requests };
    }

    const unread = new FakeUnreadPort();
    unread.answer = [ga4];
    unread.unread = ["meta"];
    const withMeta = await reportFrom(unread);
    const reported = reportOf(conversionsSent(withMeta.requests)[0]);
    expect(reported).toEqual({
      complete: true,
      sightings: [ga4],
      unread: ["meta"],
    });
    expect(Object.keys(reported as object)).toEqual([
      "complete",
      "sightings",
      "unread",
    ]);
    expect(tagSightingReportSchema.safeParse(reported).success).toBe(true);
    expect(unread.askedUnread).toEqual(unread.asked);

    const none = new FakeUnreadPort();
    none.answer = [ga4];
    none.unread = [];
    expect(
      reportOf(conversionsSent((await reportFrom(none)).requests)[0]),
    ).toEqual({ complete: true, sightings: [ga4], unread: [] });

    const unanswered = new FakeUnreadPort();
    unanswered.answer = [ga4];
    unanswered.unread = null;
    const without = new FakeSightingPort();
    without.answer = [ga4];
    for (const port of [unanswered, without]) {
      const report = reportOf(
        conversionsSent((await reportFrom(port)).requests)[0],
      );
      expect(report).toEqual({ complete: true, sightings: [ga4] });
      expect(Object.keys(report as object)).not.toContain("unread");
    }

    // `complete` does not read the list: cut short with it and without it.
    const cutWith = new FakeUnreadPort();
    cutWith.answer = [ga4];
    cutWith.unread = ["meta"];
    const cutWithout = new FakeSightingPort();
    cutWithout.answer = [ga4];
    expect(
      reportOf(conversionsSent((await reportFrom(cutWith, 3_000)).requests)[0]),
    ).toEqual({ complete: false, sightings: [ga4], unread: ["meta"] });
    expect(
      reportOf(
        conversionsSent((await reportFrom(cutWithout, 3_000)).requests)[0],
      ),
    ).toEqual({ complete: false, sightings: [ga4] });
  });

  it("releases every held conversion at page hide: cut short before ten seconds, complete after them", async () => {
    const early = new FakeSightingPort();
    early.answer = [metaPurchase];
    const before = setup([], acquisition, early);
    before.runtime.engine.consent.grant();
    before.runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    before.clock.advance(3_000);
    await before.runtime.flush(true);

    expect(before.requests[0]?.keepalive).toBe(true);
    expect(reportOf(conversionsSent(before.requests)[0])).toEqual({
      complete: false,
      sightings: [metaPurchase],
    });

    const late = new FakeSightingPort();
    late.answer = [metaPurchase];
    const after = setup([], acquisition, late);
    after.runtime.engine.consent.grant();
    after.runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    after.clock.advance(TAG_SIGHTING_AFTER_MS);
    await after.runtime.flush(true);

    expect(reportOf(conversionsSent(after.requests)[0])).toEqual({
      complete: true,
      sightings: [metaPurchase],
    });
  });

  it("cuts an answer of seventeen to the first sixteen, and says it was cut", async () => {
    const port = new FakeSightingPort();
    port.answer = Array.from({ length: 17 }, (_, index) => ({
      kind: "meta" as const,
      id: String(100_000 + index),
      event: null,
    }));
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    await elapse(clock, TAG_SIGHTING_AFTER_MS);

    const report = reportOf(conversionsSent(requests)[0]);
    expect(report).toEqual({
      complete: false,
      sightings: port.answer.slice(0, 16),
    });
    expect(tagSightingReportSchema.safeParse(report).success).toBe(true);
  });

  it("sends no key when the port cannot answer, and keeps the customer's context", async () => {
    const port = new FakeSightingPort();
    port.answer = null;
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      context: { checkoutVersion: "v2" },
    });
    await elapse(clock, TAG_SIGHTING_AFTER_MS);

    expect(conversionsSent(requests)[0]?.context).toEqual({
      checkoutVersion: "v2",
    });
    expect(port.asked).toHaveLength(1);
  });

  it("holds nothing while the port is not observing", async () => {
    const port = new FakeSightingPort();
    port.supported = false;
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    await elapse(clock, 5_000);

    expect(sent(requests).map((event) => event.kind)).toEqual([
      "session_start",
      "conversion",
    ]);
    expect(conversionsSent(requests)[0]?.context).toBeUndefined();
    expect(port.asked).toEqual([]);
  });

  it("holds nothing in verification mode and sends no key", async () => {
    const port = new FakeSightingPort();
    port.answer = [metaPurchase];
    const { runtime, clock, requests } = setup(
      [],
      { ...acquisition, mode: "verification" },
      port,
    );
    runtime.engine.consent.grant();
    expect(port.observing()).toBe(true);
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    await elapse(clock, 5_000);

    const [conversion] = conversionsSent(requests);
    expect(conversion?.mode).toBe("verification");
    expect(conversion?.context).toBeUndefined();
    expect(port.asked).toEqual([]);
  });

  it("stops the port on deny and forgets every held conversion", async () => {
    const port = new FakeSightingPort();
    port.answer = [metaPurchase];
    const { runtime, storage, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    const sentBeforeDeny = requests.length;
    runtime.engine.consent.deny();

    expect(port.stopped).toBe(1);
    expect(port.observing()).toBe(false);
    expect([...storage.values.entries()]).toEqual([["__tl.c", "denied"]]);

    runtime.engine.consent.grant();
    await runtime.flush(true);
    expect(port.asked).toEqual([]);
    expect(requests).toHaveLength(sentBeforeDeny);
    expect(conversionsSent(requests)).toEqual([]);
  });

  it("removes a customer's __tl. keys from a step's and a conversion's context, and keeps the rest", () => {
    const port = new FakeSightingPort();
    const { runtime, storage } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started", {
      "__tl.tags": { complete: true, sightings: [] },
      "__tl.c": "granted",
      __tlx: 1,
      cartItems: 2,
    });
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      context: { "__tl.tags": "forged", checkoutVersion: "v2" },
    });

    const [step, conversion] = queue(storage).events.filter(
      (event) => event.kind !== "session_start",
    );
    expect(step?.context).toEqual({ __tlx: 1, cartItems: 2 });
    expect(conversion?.context).toEqual({ checkoutVersion: "v2" });
  });

  it("leaves an oversized result as the customer's context, with no key", async () => {
    const port = new FakeSightingPort();
    port.answer = [metaPurchase, ga4];
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    const context = { padding: "x".repeat(MAX_CONTEXT_BYTES - 40) };
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      context,
    });
    await elapse(clock, TAG_SIGHTING_AFTER_MS);

    expect(conversionsSent(requests)[0]?.context).toEqual(context);
  });

  it("never holds a step, a session start or an error", async () => {
    const port = new FakeSightingPort();
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");
    runtime.captureError("payment widget failed");
    await elapse(clock, 5_000);

    expect(sent(requests).map((event) => event.kind)).toEqual([
      "session_start",
      "step",
      "error",
    ]);
    expect(port.asked).toEqual([]);
  });

  it("sends a conversion an earlier page left in the queue as it is", async () => {
    const earlier = new MemoryStorage();
    const left = setup([new Error("offline")], acquisition, undefined, earlier);
    left.runtime.engine.consent.grant();
    left.runtime.engine.conversion("purchase_completed", {
      identifier: "order_122",
      context: { checkoutVersion: "v1" },
    });
    const queued = queue(earlier).events.find(
      (event) => event.kind === "conversion",
    );
    // Its send failed; the earlier page is gone, and its timers with it.
    await vi.advanceTimersByTimeAsync(0);
    vi.clearAllTimers();

    const port = new FakeSightingPort();
    port.answer = [metaPurchase];
    const { runtime, clock, requests } = setup([], acquisition, port, earlier);
    await elapse(clock, 5_000);
    // Nothing leaves until this page's own grant: a grant is not remembered.
    expect(requests).toEqual([]);

    runtime.engine.consent.grant();
    await elapse(clock, 5_000);

    expect(conversionsSent(requests)).toEqual([queued]);
    expect(port.asked).toEqual([]);
  });

  it("starts the port on a grant, and never before it or on a stored one", () => {
    const port = new FakeSightingPort();
    const { runtime } = setup([], acquisition, port);
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    expect(port.started).toBe(0);
    runtime.engine.consent.grant();
    expect(port.started).toBe(1);

    const remembered = new MemoryStorage();
    remembered.setItem("__tl.c", "granted");
    const rememberedPort = new FakeSightingPort();
    setup([], acquisition, rememberedPort, remembered);
    expect(rememberedPort.started).toBe(0);

    const refused = new MemoryStorage();
    refused.setItem("__tl.c", "denied");
    const refusedPort = new FakeSightingPort();
    setup([], acquisition, refusedPort, refused);
    expect(refusedPort.started).toBe(0);
  });

  it("places a conversion buffered before the grant at the grant, and never calls its report complete", async () => {
    const port = new FakeSightingPort();
    port.answer = [metaPurchase];
    const { runtime, clock, requests } = setup([], acquisition, port);
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });
    clock.advance(20_000);
    const grantedAt = clock.now();
    runtime.engine.consent.grant();

    await elapse(clock, TAG_SIGHTING_AFTER_MS - 100);
    expect(conversionsSent(requests)).toEqual([]);
    await elapse(clock, 100);

    expect(reportOf(conversionsSent(requests)[0])).toEqual({
      complete: false,
      sightings: [metaPurchase],
    });
    expect(port.asked).toEqual([grantedAt]);
  });

  it("sends at page hide without waiting for a send in flight, and neither send removes what the other delivered", async () => {
    const port = new FakeSightingPort();
    port.answer = [metaPurchase];
    const storage = new MemoryStorage();
    const clock = new MutableClock();
    const requests: Parameters<CaptureTransport["send"]>[0][] = [];
    let settleFirst: (response: TransportResponse) => void = () => undefined;
    const runtime = createCaptureEngine(
      {
        transport: {
          send(request) {
            requests.push(request);
            if (requests.length > 1) return Promise.resolve({ status: 202 });
            return new Promise((resolve) => {
              settleFirst = resolve;
            });
          },
        },
        storage,
        clock,
        sightings: port,
      },
      acquisition,
    );
    runtime.engine.init({ key: validKey });
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
    });

    const first = runtime.flush();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.batch.events.map((event) => event.kind)).toEqual([
      "session_start",
      "step",
    ]);

    clock.advance(2_000);
    await runtime.flush(true);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.keepalive).toBe(true);
    expect(requests[1]?.batch.events.map((event) => event.kind)).toEqual([
      "conversion",
    ]);
    expect(reportOf(requests[1]?.batch.events[0])).toEqual({
      complete: false,
      sightings: [metaPurchase],
    });
    expect(queue(storage).events.map((event) => event.kind)).toEqual([
      "session_start",
      "step",
    ]);

    settleFirst({ status: 202 });
    await first;
    expect(queue(storage).events).toEqual([]);
    expect(runtime.circuitState()).toBe("closed");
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
 * The three optional fields of 2.1.0 ([spec/capture.md] § The conversion
 * path): what the contract would keep is sent, and a malformed one is left
 * out while its event still goes, counted as nothing.
 */
describe("the items, the day and the recurrence", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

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
  const sound: readonly (readonly [string, unknown])[] = [
    ["items", [item]],
    ["items", itemsOfBytes(MAX_ITEMS_BYTES)],
    ["scheduledFor", "2028-02-29"],
    ["recurring", true],
    ["recurring", false],
  ];

  /** The one case the runtime keeps by cutting: an item carrying another key. */
  function isNotCut([, value]: readonly [string, unknown]): boolean {
    return !(
      Array.isArray(value) && value.some((line) => "sku" in Object(line))
    );
  }

  function sent(requests: ReturnType<typeof setup>["requests"]): Event[] {
    return requests.flatMap((request) => request.batch.events);
  }

  it("sends the three as given, and a step's items through its third argument", () => {
    const { runtime, requests } = setup();
    runtime.engine.consent.grant();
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
    runtime.engine.step("cart_viewed", undefined, { items: [item] });
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      items,
      scheduledFor: "2028-02-29",
      recurring: false,
    });

    const [, step, conversion] = sent(requests);
    expect(step).toMatchObject({ kind: "step", items: [item] });
    expect(step).not.toHaveProperty("context");
    expect(conversion).toMatchObject({
      kind: "conversion",
      items,
      scheduledFor: "2028-02-29",
      recurring: false,
    });
  });

  it("leaves a malformed one out, sends its event, and counts no drop", () => {
    for (const [key, value] of malformed.filter(isNotCut)) {
      const { runtime, requests } = setup();
      runtime.engine.consent.grant();
      runtime.engine.conversion("purchase_completed", {
        identifier: "order_123",
        [key]: value,
      });
      if (key === "items")
        runtime.engine.step("cart_viewed", undefined, {
          items: value as never,
        });

      const events = sent(requests).filter(
        (event) => event.kind !== "session_start",
      );
      expect(
        events,
        `${key}: ${JSON.stringify(value).slice(0, 80)}`,
      ).toHaveLength(key === "items" ? 2 : 1);
      for (const event of events) expect(event).not.toHaveProperty(key);
      expect(runtime.drops()).toEqual([]);
    }
  });

  it("keeps an item and leaves out its other keys", () => {
    const { runtime, requests } = setup();
    runtime.engine.consent.grant();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      items: [{ ...item, sku: "LS-1", colour: "white" } as never],
    });

    const conversion = sent(requests)[1];
    expect(conversion?.kind === "conversion" && conversion.items).toEqual([
      item,
    ]);
  });

  it("sends a field exactly when the contract keeps it, and every event parses", () => {
    const cases = [...malformed, ...sound].filter(isNotCut);
    for (const [key, value] of cases) {
      const { runtime, requests } = setup();
      runtime.engine.consent.grant();
      runtime.engine.conversion("purchase_completed", {
        identifier: "order_123",
        [key]: value,
      });
      const [, conversion] = sent(requests);
      const kept = eventSchema.parse({ ...conversion, [key]: value });
      expect(
        conversion !== undefined && key in conversion,
        `${key}: ${JSON.stringify(value).slice(0, 80)}`,
      ).toBe(key in JSON.parse(JSON.stringify(kept)));
      for (const event of sent(requests)) {
        expect(eventSchema.safeParse(event).success).toBe(true);
      }
    }
  });

  it("keeps a step's items when it is buffered before the grant", () => {
    const { runtime, requests } = setup();
    runtime.engine.step("cart_viewed", undefined, { items: [item] });
    expect(requests).toEqual([]);
    runtime.engine.consent.grant();

    expect(sent(requests)[1]).toMatchObject({ kind: "step", items: [item] });
  });

  it("sends a second conversion at every cap beside a first one in flight", () => {
    const storage = new MemoryStorage();
    const requests: Parameters<CaptureTransport["send"]>[0][] = [];
    const runtime = createCaptureEngine(
      {
        transport: {
          send(request) {
            requests.push(request);
            return new Promise<TransportResponse>(() => undefined);
          },
        },
        storage,
        clock: new MutableClock(),
      },
      acquisition,
    );
    runtime.engine.init({ key: validKey });
    runtime.engine.consent.grant();
    const atEveryCap = (identifier: string) => ({
      identifier: identifier.padEnd(256, "x"),
      value: 1_000_000,
      currency: "EUR",
      context: { padding: "x".repeat(MAX_CONTEXT_BYTES - 14) },
      items: itemsOfBytes(MAX_ITEMS_BYTES),
      scheduledFor: "2028-02-29",
      recurring: true,
      first: true,
    });

    runtime.engine.conversion(`a${"x".repeat(63)}`, atEveryCap("order_1"));
    runtime.engine.conversion(`b${"x".repeat(63)}`, atEveryCap("order_2"));

    expect(requests).toHaveLength(2);
    expect(
      requests[1]?.batch.events.map((event) =>
        event.kind === "conversion" ? event.identifier.slice(0, 7) : event.kind,
      ),
    ).toEqual(["order_2"]);
    expect(requests[1]?.batch.events[0]).toMatchObject({
      items: itemsOfBytes(MAX_ITEMS_BYTES),
    });
  });
});

/**
 * The optional field of 2.4.0 ([spec/capture.md] § The conversion path):
 * whether the site's records hold no earlier conversion of this kind by the
 * same person, written as given after the recurrence, and left out, counted as
 * nothing, when it is not a boolean.
 */
describe("whether a conversion is the person's first", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function conversions(
    requests: ReturnType<typeof setup>["requests"],
  ): Event[] {
    return requests
      .flatMap((request) => request.batch.events)
      .filter((event) => event.kind === "conversion");
  }

  it("writes true and false as given, after the recurrence", () => {
    for (const first of [true, false]) {
      const { runtime, requests } = setup();
      runtime.engine.consent.grant();
      runtime.engine.conversion("purchase_completed", {
        identifier: "order_123",
        recurring: false,
        first,
      });

      const [conversion] = conversions(requests);
      expect(conversion).toMatchObject({ recurring: false, first });
      const keys = Object.keys(conversion ?? {});
      expect(keys.indexOf("first")).toBe(keys.indexOf("recurring") + 1);
      expect(eventSchema.parse(conversion)).toEqual(conversion);
      expect(runtime.drops()).toEqual([]);
    }
  });

  it('leaves out "yes", 1 and null, sends the conversion, and counts no drop', () => {
    for (const value of ["yes", 1, null]) {
      const { runtime, requests } = setup();
      runtime.engine.consent.grant();
      runtime.engine.conversion("purchase_completed", {
        identifier: "order_123",
        first: value as never,
      });

      const sent = conversions(requests);
      expect(sent, JSON.stringify(value)).toHaveLength(1);
      expect(sent[0]).not.toHaveProperty("first");
      expect(eventSchema.safeParse(sent[0]).success).toBe(true);
      expect(runtime.drops()).toEqual([]);
    }
  });

  it("keeps it on a conversion buffered before the grant", () => {
    const { runtime, requests } = setup();
    runtime.engine.conversion("purchase_completed", {
      identifier: "order_123",
      first: true,
    });
    expect(requests).toEqual([]);
    runtime.engine.consent.grant();

    expect(conversions(requests)).toEqual([
      expect.objectContaining({ kind: "conversion", first: true }),
    ]);
  });
});

/**
 * A session is one record per visit, opened on the first page the visitor
 * loads once consent is granted, and every consented page keeps it open
 * ([spec/capture.md] § The session).
 */
describe("the session opens on the page", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const MINUTE = 60 * 1000;

  function sent(requests: ReturnType<typeof setup>["requests"]): Event[] {
    return requests.flatMap((request) => request.batch.events);
  }

  function starts(requests: ReturnType<typeof setup>["requests"]): Event[] {
    return sent(requests).filter((event) => event.kind === "session_start");
  }

  /** Another page of the visit: a new engine on the same storage, later. */
  function nextPage(storage: MemoryStorage, after: number) {
    const page = setup([], acquisition, undefined, storage);
    page.clock.advance(after);
    return page;
  }

  it("writes nothing and sends nothing before a decision", async () => {
    const { runtime, storage, requests } = setup();

    runtime.open();
    await vi.advanceTimersByTimeAsync(60_000);

    expect([...storage.values.keys()]).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("sends the page's start at the grant, ahead of what was held", () => {
    const { runtime, requests } = setup();

    runtime.engine.step("checkout_started");
    runtime.open();
    runtime.engine.consent.grant();

    expect(requests[0]?.batch.events).toEqual([
      expect.objectContaining({
        kind: "session_start",
        opening: "page",
        landingPage: acquisition.landingPage,
        referrer: acquisition.referrer,
      }),
    ]);
    const events = sent(requests);
    expect(events.map((event) => event.kind)).toEqual([
      "session_start",
      "step",
    ]);
    expect(events[1]?.sessionId).toBe(events[0]?.sessionId);
  });

  it("sends one start however often the page grants and opens", async () => {
    const { runtime, requests } = setup();

    runtime.open();
    runtime.engine.consent.grant();
    runtime.engine.consent.grant();
    runtime.open();
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(starts(requests)).toHaveLength(1);
  });

  it("keeps the visit open on its later pages, each one moving its activity", async () => {
    const first = setup();
    first.runtime.open();
    first.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);

    const second = nextPage(first.storage, 20 * MINUTE);
    second.runtime.open();
    second.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(starts(second.requests)).toEqual([]);
    expect(first.storage.values.get("__tl.a")).toBe(
      String(second.clock.now().getTime()),
    );

    const third = nextPage(first.storage, 40 * MINUTE);
    third.runtime.open();
    third.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(starts(third.requests)).toEqual([]);
  });

  it("opens a new session on a page loaded after thirty idle minutes", async () => {
    const first = setup();
    first.runtime.open();
    first.runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);

    const later = nextPage(first.storage, 30 * MINUTE);
    later.runtime.open();
    later.runtime.engine.consent.grant();

    const [start] = starts(later.requests);
    expect(start).toMatchObject({ opening: "page" });
    expect(start?.sessionId).not.toBe(starts(first.requests)[0]?.sessionId);
  });

  it("opens a new session on a grant after a denial on the same page", async () => {
    const { runtime, requests } = setup();

    runtime.open();
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    runtime.engine.consent.deny();
    runtime.engine.consent.grant();

    const [first, second] = starts(requests);
    expect(second).toMatchObject({ opening: "page" });
    expect(second?.sessionId).not.toBe(first?.sessionId);
  });

  it("opens the next session where a step happens once the page's expired, without saying it opened on the page", async () => {
    const { runtime, clock, requests } = setup();

    runtime.open();
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(0);
    clock.advance(31 * MINUTE);
    runtime.engine.step("checkout_started");

    const [, second] = starts(requests);
    expect(second).toBeDefined();
    expect(second).not.toHaveProperty("opening");
  });

  it("sends its start without an opening at the first step of an engine never opened", () => {
    const { runtime, requests } = setup();

    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    const [start] = starts(requests);
    expect(start).toBeDefined();
    expect(start).not.toHaveProperty("opening");
  });

  it("counts a page restored from the cache as a page of the visit", async () => {
    const { runtime, storage, clock, requests } = setup();

    runtime.engine.consent.grant();
    runtime.pageRestored();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requests).toEqual([]);
    expect(storage.values.has("__tl.a")).toBe(false);

    runtime.open();
    await vi.advanceTimersByTimeAsync(0);
    clock.advance(10 * MINUTE);
    runtime.pageRestored();
    await vi.advanceTimersByTimeAsync(0);
    expect(starts(requests)).toHaveLength(1);
    expect(storage.values.get("__tl.a")).toBe(String(clock.now().getTime()));

    clock.advance(31 * MINUTE);
    runtime.pageRestored();
    const restored = starts(requests);
    expect(restored).toHaveLength(2);
    expect(restored[1]).toMatchObject({ opening: "page" });
    expect(restored[1]?.sessionId).not.toBe(restored[0]?.sessionId);
  });

  it("marks a verification tab's start with its mode and its opening", () => {
    const { runtime, requests } = setup([], {
      ...acquisition,
      mode: "verification",
    });

    runtime.open();
    runtime.engine.consent.grant();

    const [start] = starts(requests);
    expect(start).toMatchObject({ mode: "verification", opening: "page" });
    expect(eventSchema.safeParse(start).success).toBe(true);
  });

  it("keeps open() inert behind a remembered denial", async () => {
    const storage = new MemoryStorage();
    storage.values.set("__tl.c", "denied");
    const { runtime, requests } = setup([], acquisition, undefined, storage);

    runtime.open();
    await vi.advanceTimersByTimeAsync(60_000);

    expect([...storage.values.entries()]).toEqual([["__tl.c", "denied"]]);
    expect(requests).toEqual([]);
  });
});

describe("the visit the runtime last opened", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const UUID_V7 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it("is null before a decision, writing nothing and sending nothing", async () => {
    const { runtime, storage, requests } = setup();

    runtime.open();
    expect(runtime.visit()).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);

    expect([...storage.values.keys()]).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("is null while no session is open, though consent is granted", () => {
    const { runtime } = setup();

    runtime.engine.consent.grant();

    expect(runtime.visit()).toBeNull();
  });

  it("is the session the page opened, a UUID v7, and creates no storage key", async () => {
    const { runtime, storage, requests } = setup();
    runtime.open();
    runtime.engine.consent.grant();
    await vi.advanceTimersByTimeAsync(60_000);

    const keys = [...storage.values.entries()];
    const requestCount = requests.length;
    const id = runtime.visit();
    runtime.visit();

    expect(id).toMatch(UUID_V7);
    expect(id).toBe(requests[0]?.batch.events[0]?.sessionId);
    expect([...storage.values.entries()]).toEqual(keys);
    expect(requests).toHaveLength(requestCount);
  });

  it("is still returned after the session closed by inactivity, until the next opens", () => {
    const { runtime, clock } = setup();
    runtime.open();
    runtime.engine.consent.grant();
    const first = runtime.visit();

    clock.advance(31 * 60 * 1000);
    expect(runtime.visit()).toBe(first);

    runtime.engine.step("checkout_started");
    expect(runtime.visit()).toMatch(UUID_V7);
    expect(runtime.visit()).not.toBe(first);
  });

  it("is null after a denial, and after a grant is withdrawn by one", () => {
    const { runtime, storage } = setup();
    runtime.open();
    runtime.engine.consent.grant();
    expect(runtime.visit()).not.toBeNull();

    runtime.engine.consent.deny();

    expect(runtime.visit()).toBeNull();
    expect([...storage.values.keys()]).toEqual(["__tl.c"]);
  });

  it("is null when consent was denied from the first", () => {
    const { runtime } = setup();
    runtime.open();
    runtime.engine.consent.deny();

    expect(runtime.visit()).toBeNull();
  });
});

describe("the identifier a step carries", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function steps(requests: ReturnType<typeof setup>["requests"]): Event[] {
    return requests
      .flatMap((request) => request.batch.events)
      .filter((event) => event.kind === "step");
  }

  it("sends the identifier and the attribute as given, at their longest too", () => {
    for (const [identifier, attribute] of [
      ["lead_123", "pro"],
      ["a".repeat(256), "a".repeat(64)],
    ] as const) {
      const { runtime, requests } = setup();
      runtime.engine.consent.grant();
      runtime.engine.step(
        "form_submitted",
        { form: "contact" },
        { identifier, attribute },
      );

      const [step] = steps(requests);
      expect(step).toMatchObject({
        kind: "step",
        name: "form_submitted",
        context: { form: "contact" },
        identifier,
        attribute,
      });
      expect(step).not.toHaveProperty("visitId");
      expect(eventSchema.parse(step)).toEqual(step);
      expect(runtime.drops()).toEqual([]);
    }
  });

  it("leaves out a malformed one, sends the step with the other, and counts no drop", () => {
    const cases: [string, unknown][] = [
      ["identifier", ""],
      ["identifier", "a".repeat(257)],
      ["identifier", 123],
      ["identifier", null],
      ["attribute", ""],
      ["attribute", "a".repeat(65)],
      ["attribute", true],
      ["attribute", null],
    ];
    for (const [key, value] of cases) {
      const { runtime, requests } = setup();
      runtime.engine.consent.grant();
      runtime.engine.step("form_submitted", undefined, {
        identifier: "lead_123",
        attribute: "pro",
        [key]: value as never,
      });

      const sent = steps(requests);
      expect(sent, `${key} ${JSON.stringify(value)}`).toHaveLength(1);
      expect(sent[0]).not.toHaveProperty(key);
      expect(sent[0]).toHaveProperty(
        key === "identifier" ? "attribute" : "identifier",
      );
      expect(eventSchema.safeParse(sent[0]).success).toBe(true);
      expect(runtime.drops()).toEqual([]);
    }
  });

  it("writes neither on a step that names none", () => {
    const { runtime, requests } = setup();
    runtime.engine.consent.grant();
    runtime.engine.step("checkout_started");

    const [step] = steps(requests);
    expect(step).not.toHaveProperty("identifier");
    expect(step).not.toHaveProperty("attribute");
  });

  it("keeps both on a step buffered before the grant", () => {
    const { runtime, requests } = setup();
    runtime.engine.step("form_submitted", undefined, {
      identifier: "lead_123",
      attribute: "pro",
    });
    expect(requests).toEqual([]);
    runtime.engine.consent.grant();

    expect(steps(requests)).toEqual([
      expect.objectContaining({ identifier: "lead_123", attribute: "pro" }),
    ]);
  });
});
