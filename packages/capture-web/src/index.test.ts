import { describe, expect, it, vi } from "vitest";

import TraceLog from "./index.js";

interface Recorded {
  readonly storage: Map<string, string>;
  readonly requests: { url: string; body: unknown; keepalive: boolean }[];
  /** The destinations' reads: the address, the method and every header. */
  readonly reads: {
    url: string;
    method: string | undefined;
    headers: Record<string, string> | undefined;
  }[];
  /** The listeners the runtime holds on the document, by event name. */
  readonly documentOptions: Map<string, unknown>;
  /** A click whose `composedPath()` is the given nodes; true when the runtime stopped or cancelled it. */
  click(path: unknown[]): boolean;
  hidden(): Promise<void>;
  /** The browser shows the page, or restores it from its cache. */
  pageshow(persisted: boolean): void;
  /** A prerendered page is shown. */
  activated(): void;
  /** The page's own code throws, or leaves a promise rejected. */
  thrown(message: string): void;
  rejected(reason: unknown): void;
}

interface Page {
  href?: string;
  opener?: { postMessage(message: unknown): void } | null;
  /** The tab's `sessionStorage`, shared by the pages of one tab. */
  tab?: Map<string, string>;
  /** The page is inside a frame: its `top` is another window. */
  framed?: boolean;
  prerendering?: boolean;
  referrer?: string;
  /** What the destinations' read answers; a function throws or answers late. */
  destinations?: unknown | (() => Promise<unknown>);
}

function storageOf(values: Map<string, string>) {
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, item: string) => values.set(key, item),
    removeItem: (key: string) => values.delete(key),
  };
}

/** The narrow browser surface the runtime touches, and nothing more. */
function browser(page: Page = {}): Recorded {
  const listeners = new Map<string, (event: unknown) => void>();
  const documentListeners = new Map<string, (event: unknown) => void>();
  const storage = new Map<string, string>();
  const requests: { url: string; body: unknown; keepalive: boolean }[] = [];
  const reads: Recorded["reads"] = [];
  const documentOptions = new Map<string, unknown>();
  const value = {
    location: { href: page.href ?? "https://shop.example/checkout" },
    opener: page.opener ?? null,
    navigator: { userAgent: "Mozilla/5.0 (Macintosh)" },
    localStorage: storageOf(storage),
    sessionStorage: storageOf(page.tab ?? new Map<string, string>()),
    top: undefined as unknown,
    document: {
      referrer: page.referrer ?? "",
      visibilityState: "visible",
      prerendering: page.prerendering ?? false,
      addEventListener: (
        name: string,
        handler: (event: unknown) => void,
        options?: unknown,
      ) => {
        documentListeners.set(name, handler);
        documentOptions.set(name, options);
      },
      removeEventListener: (name: string) => {
        documentListeners.delete(name);
        documentOptions.delete(name);
      },
    },
    addEventListener: (name: string, handler: (event: unknown) => void) =>
      listeners.set(name, handler),
    async fetch(
      url: string,
      options: {
        method?: string;
        headers?: Record<string, string>;
        body: string;
        keepalive: boolean;
      },
    ) {
      if (options.method === "GET") {
        reads.push({
          url,
          method: options.method,
          headers: options.headers,
        });
        const answer = page.destinations ?? { v: 1, events: [] };
        const body =
          typeof answer === "function"
            ? await (answer as () => Promise<unknown>)()
            : answer;
        return { status: 200, json: async () => body };
      }
      requests.push({
        url,
        body: JSON.parse(options.body) as unknown,
        keepalive: options.keepalive,
      });
      return {
        status: 202,
        json: async () => ({ accepted: 1, rejected: [] }),
      };
    },
  };
  value.top = page.framed === true ? {} : value;
  (globalThis as { window?: unknown }).window = value;
  return {
    requests,
    reads,
    documentOptions,
    click(path) {
      let stopped = false;
      documentListeners.get("click")?.({
        composedPath: () => path,
        preventDefault: () => (stopped = true),
        stopPropagation: () => (stopped = true),
        stopImmediatePropagation: () => (stopped = true),
      });
      return stopped;
    },
    storage,
    pageshow(persisted) {
      listeners.get("pageshow")?.({ persisted });
    },
    thrown(message) {
      listeners.get("error")?.({ message });
    },
    rejected(reason) {
      listeners.get("unhandledrejection")?.({ reason });
    },
    activated() {
      value.document.prerendering = false;
      documentListeners.get("prerenderingchange")?.(undefined);
    },
    async hidden() {
      value.document.visibilityState = "hidden";
      documentListeners.get("visibilitychange")?.(undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

describe("capture-web public API", () => {
  it("exposes exactly the documented operations", () => {
    expect(Object.keys(TraceLog)).toEqual([
      "init",
      "consent",
      "step",
      "conversion",
      "customEvent",
      "visit",
    ]);
    expect(Object.keys(TraceLog.consent)).toEqual(["grant", "deny", "state"]);
    expect(TraceLog.consent.state()).toBe("unknown");
  });

  it("marks a platform artifact's declared verification mode on every event", async () => {
    const recorded = browser();

    TraceLog.init({
      key: `tl_pk_${"a".repeat(26)}`,
      endpoint: "https://api.tracelog.io/v1/events",
      mode: "verification",
    });
    TraceLog.consent.grant();
    TraceLog.conversion("purchase", {
      identifier: "wc-1042",
      value: 129.5,
      currency: "EUR",
    });
    await recorded.hidden();

    const events = recorded.requests.flatMap(
      (request) =>
        (
          request.body as {
            events: { kind: string; mode?: string; identifier?: string }[];
          }
        ).events,
    );
    expect(recorded.requests[0]?.url).toBe("https://api.tracelog.io/v1/events");
    // Every send outlives the page that started it ([spec/capture.md] § Delivery).
    expect(recorded.requests.map((request) => request.keepalive)).toEqual([
      true,
      true,
    ]);
    expect(events.map((event) => event.kind)).toEqual([
      "session_start",
      "conversion",
    ]);
    expect(events.map((event) => event.mode)).toEqual([
      "verification",
      "verification",
    ]);
    expect(
      events.find((event) => event.kind === "conversion")?.identifier,
    ).toBe("wc-1042");
  });
});

/** A page load: the module's state is the page's, so each load imports anew. */
async function load(page: Page): Promise<{
  TraceLog: typeof TraceLog;
  recorded: Recorded;
}> {
  const recorded = browser(page);
  vi.resetModules();
  return { TraceLog: (await import("./index.js")).default, recorded };
}

const key = `tl_pk_${"a".repeat(26)}`;
const endpoint = "https://api.tracelog.io/v1/events";

async function purchaseModes(
  page: Page,
): Promise<{ modes: (string | undefined)[]; diagnostics: unknown[] }> {
  const diagnostics: unknown[] = [];
  const { TraceLog: runtime, recorded } = await load({
    ...page,
    ...(page.opener === undefined
      ? {}
      : {
          opener:
            page.opener === null
              ? null
              : {
                  postMessage: (message: unknown) => diagnostics.push(message),
                },
        }),
  });
  runtime.init({ key, endpoint });
  runtime.consent.grant();
  runtime.conversion("purchase", { identifier: "wc-1042" });
  await recorded.hidden();
  const events = recorded.requests.flatMap(
    (request) => (request.body as { events: { mode?: string }[] }).events,
  );
  return { modes: events.map((event) => event.mode), diagnostics };
}

/**
 * The verification mark follows its tab once consent is granted there: to the
 * site's next pages, and back from a payment taken elsewhere
 * ([spec/capture.md] § Verification mode).
 */
describe("capture-web verification mode", () => {
  const opener = { postMessage: () => undefined };

  it("keeps the mark for the tab from the grant, and marks the tab's next page", async () => {
    const tab = new Map<string, string>();
    const { TraceLog: first } = await load({
      href: "https://shop.example/product?__tl_verify=nonce_1",
      opener,
      tab,
    });
    first.init({ key, endpoint });
    expect([...tab.keys()]).toEqual([]);
    first.consent.grant();
    expect([...tab.entries()]).toEqual([["__tl.v", "nonce_1"]]);

    // Back from the payment page, which severed the opener.
    const next = await purchaseModes({
      href: "https://shop.example/order/received",
      opener: null,
      tab,
    });
    expect(next.modes).toEqual(["verification", "verification"]);
    expect(next.diagnostics).toEqual([]);
  });

  it("marks nothing and keeps nothing for a marker without an opener", async () => {
    const tab = new Map<string, string>();
    const { modes } = await purchaseModes({
      href: "https://shop.example/checkout?__tl_verify=nonce_1",
      opener: null,
      tab,
    });
    expect(modes).toEqual([undefined, undefined]);
    expect([...tab.keys()]).toEqual([]);
  });

  it("forgets the mark on a denial", async () => {
    const tab = new Map([["__tl.v", "nonce_1"]]);
    const { TraceLog: runtime } = await load({
      href: "https://shop.example/checkout",
      tab,
    });
    runtime.init({ key, endpoint });
    runtime.consent.deny();
    expect([...tab.keys()]).toEqual([]);
  });

  it("still tells the opener when the kept mark's page has one", async () => {
    const tab = new Map([["__tl.v", "nonce_1"]]);
    const { diagnostics } = await purchaseModes({
      href: "https://shop.example/order/received",
      opener,
      tab,
    });
    expect(diagnostics).toContainEqual(
      expect.objectContaining({ type: "tracelog:diag", nonce: "nonce_1" }),
    );
  });
});

/**
 * A call made before `init` — a child component's effect, which React runs
 * before its parent's — is made once `init` has run, in order, up to 100.
 */
describe("capture-web calls before init", () => {
  it("makes them after init, in the order they were made", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    runtime.step("checkout_started");
    runtime.consent.grant();
    runtime.conversion("purchase", { identifier: "wc-1042" });
    expect(runtime.consent.state()).toBe("unknown");

    runtime.init({ key, endpoint });
    await recorded.hidden();

    expect(runtime.consent.state()).toBe("granted");
    const events = recorded.requests.flatMap(
      (request) => (request.body as { events: { kind: string }[] }).events,
    );
    expect(events.map((event) => event.kind)).toEqual([
      "session_start",
      "step",
      "conversion",
    ]);
  });

  it("holds a step's third argument and makes the step with it", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    const items = [{ id: "sku-1", name: "Linen shirt", quantity: 1 }];
    runtime.step("cart_viewed", undefined, {
      items,
      identifier: "lead-1",
      attribute: "pro",
    });
    runtime.consent.grant();

    runtime.init({ key, endpoint });
    await recorded.hidden();

    const events = recorded.requests.flatMap(
      (request) => (request.body as { events: { kind: string }[] }).events,
    );
    expect(events.find((event) => event.kind === "step")).toMatchObject({
      items,
      identifier: "lead-1",
      attribute: "pro",
    });
  });

  it("holds whether a conversion is the person's first and makes it with it", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    runtime.conversion("purchase", { identifier: "wc-1042", first: true });
    runtime.consent.grant();

    runtime.init({ key, endpoint });
    await recorded.hidden();

    const events = recorded.requests.flatMap(
      (request) => (request.body as { events: { kind: string }[] }).events,
    );
    expect(events.find((event) => event.kind === "conversion")).toMatchObject({
      first: true,
    });
  });

  it("drops the hundred and first", async () => {
    const { TraceLog: runtime } = await load({});
    for (let index = 0; index < 100; index += 1) runtime.step("cart_viewed");
    runtime.consent.grant();

    runtime.init({ key, endpoint });
    expect(runtime.consent.state()).toBe("unknown");
  });
});

type Sent = {
  kind: string;
  opening?: string;
  sessionId: string;
  message?: string;
};

function sentEvents(recorded: Recorded): Sent[] {
  return recorded.requests.flatMap(
    (request) => (request.body as { events: Sent[] }).events,
  );
}

/**
 * The first page a consenting visitor loads opens the session, at once
 * ([spec/capture.md] § The session).
 */
describe("capture-web opens the session on the page", () => {
  it("sends the page's start at the grant", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    runtime.init({ key, endpoint });
    runtime.consent.grant();

    expect(sentEvents(recorded)).toEqual([
      expect.objectContaining({ kind: "session_start", opening: "page" }),
    ]);
  });

  it("sends the start before a step held for init", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    runtime.step("checkout_started");
    runtime.consent.grant();
    runtime.init({ key, endpoint });

    const events = sentEvents(recorded);
    expect(events.map((event) => [event.kind, event.opening])).toEqual([
      ["session_start", "page"],
      ["step", undefined],
    ]);
    expect(events[1]?.sessionId).toBe(events[0]?.sessionId);
  });

  it("opens nothing inside a frame", async () => {
    const { TraceLog: runtime, recorded } = await load({ framed: true });
    runtime.init({ key, endpoint });
    runtime.consent.grant();
    await recorded.hidden();

    expect(recorded.requests).toEqual([]);
  });

  it("opens a prerendered page only once it is shown", async () => {
    const { TraceLog: runtime, recorded } = await load({ prerendering: true });
    runtime.init({ key, endpoint });
    runtime.consent.grant();
    await recorded.hidden();
    expect(recorded.requests).toEqual([]);

    recorded.activated();
    expect(sentEvents(recorded)).toEqual([
      expect.objectContaining({ kind: "session_start", opening: "page" }),
    ]);
  });

  it("tells the engine of a page restored from the cache, and of no other show", async () => {
    const restored = vi.fn();
    vi.doMock("@tracelog/capture-core", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("@tracelog/capture-core")>();
      return {
        ...actual,
        createCaptureEngine(
          ...args: Parameters<typeof actual.createCaptureEngine>
        ) {
          const engine = actual.createCaptureEngine(...args);
          return { ...engine, pageRestored: restored };
        },
      };
    });
    try {
      const { TraceLog: runtime, recorded } = await load({});
      runtime.init({ key, endpoint });

      recorded.pageshow(false);
      expect(restored).not.toHaveBeenCalled();
      recorded.pageshow(true);
      expect(restored).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock("@tracelog/capture-core");
    }
  });
});

describe("capture-web visit()", () => {
  it("is null before init and before a decision, with no storage written", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    expect(runtime.visit()).toBeNull();
    runtime.init({ key, endpoint });

    expect(runtime.visit()).toBeNull();
    expect(recorded.requests).toEqual([]);
    expect([...recorded.storage.keys()]).toEqual([]);
  });

  it("is the id of the session the page opened, and writes nothing by being read", async () => {
    const { TraceLog: runtime, recorded } = await load({});
    runtime.init({ key, endpoint });
    runtime.consent.grant();
    const events = sentEvents(recorded);
    const before = recorded.requests.length;
    const entries = [...recorded.storage.entries()];

    const id = runtime.visit();

    expect(id).toBe(events[0]?.sessionId);
    expect(recorded.requests).toHaveLength(before);
    expect([...recorded.storage.entries()]).toEqual(entries);
  });

  it("is null after a denial", async () => {
    const { TraceLog: runtime } = await load({});
    runtime.init({ key, endpoint });
    runtime.consent.grant();
    runtime.consent.deny();

    expect(runtime.visit()).toBeNull();
  });
});

/**
 * The site's own rewrite of what the runtime reads on its own: the landing
 * page, the referrer and an error's message ([spec/capture.md] § The session).
 */
describe("capture-web sanitize", () => {
  const page = {
    href: "https://shop.example/order/tok_9f3a?utm_source=news&ref=ana#paid",
    referrer: "https://mail.example/inbox/ana@example.com",
  };

  async function visit(
    sanitize: ((value: string, field: string) => string) | undefined,
  ) {
    const { TraceLog: runtime, recorded } = await load(page);
    runtime.init({ key, endpoint, ...(sanitize ? { sanitize } : {}) });
    runtime.consent.grant();
    runtime.step("checkout_started");
    recorded.thrown("Order tok_9f3a failed for ana@example.com");
    recorded.rejected(new Error("No stock for tok_9f3a"));
    recorded.rejected("tok_9f3a");
    await recorded.hidden();
    return sentEvents(recorded);
  }

  it("sends the three texts as the browser holds them when the site gives none", async () => {
    const events = await visit(undefined);

    expect(events[0]).toMatchObject({
      kind: "session_start",
      landingPage:
        "https://shop.example/order/tok_9f3a?utm_source=news&ref=ana",
      referrer: "https://mail.example/inbox/ana@example.com",
    });
    expect(
      events.filter((event) => event.kind === "error").map((e) => e.message),
    ).toEqual([
      "Order tok_9f3a failed for ana@example.com",
      "No stock for tok_9f3a",
      "tok_9f3a",
    ]);
  });

  it("hands each text with its field, once, and sends what comes back", async () => {
    const calls: [string, string][] = [];
    const events = await visit((value, field) => {
      calls.push([field, value]);
      return field === "error" ? "redacted" : `https://shop.example/${field}`;
    });

    expect(calls).toEqual([
      ["referrer", "https://mail.example/inbox/ana@example.com"],
      [
        "landingPage",
        "https://shop.example/order/tok_9f3a?utm_source=news&ref=ana",
      ],
      ["error", "Order tok_9f3a failed for ana@example.com"],
      ["error", "No stock for tok_9f3a"],
      ["error", "tok_9f3a"],
    ]);
    expect(events[0]).toMatchObject({
      landingPage: "https://shop.example/landingPage",
      referrer: "https://shop.example/referrer",
      utm: { source: "news" },
    });
    expect(
      events.filter((event) => event.kind === "error").map((e) => e.message),
    ).toEqual(["redacted", "redacted", "redacted"]);
    expect(JSON.stringify(events)).not.toMatch(/tok_9f3a|ana@example/);
  });

  it.each([
    [
      "throws",
      () => {
        throw new Error("the site's own fault");
      },
    ],
    ["returns no text", () => undefined as unknown as string],
    ["returns an empty text", () => ""],
  ])(
    "sends none of a text when the function %s: no referrer, no error, the origin alone",
    async (_case, sanitize) => {
      const events = await visit(sanitize);

      expect(events[0]).toMatchObject({
        kind: "session_start",
        landingPage: "https://shop.example",
      });
      expect(events[0]).not.toHaveProperty("referrer");
      expect(events.map((event) => event.kind)).toEqual([
        "session_start",
        "step",
      ]);
      expect(JSON.stringify(events)).not.toMatch(/tok_9f3a|ana@example/);
    },
  );

  it("asks nothing about a referrer the browser does not give", async () => {
    const fields: string[] = [];
    const { TraceLog: runtime } = await load({ href: page.href });
    runtime.init({
      key,
      endpoint,
      sanitize: (value, field) => {
        fields.push(field);
        return value;
      },
    });

    expect(fields).toEqual(["landingPage"]);
  });

  it("keeps the first call's function for the page", async () => {
    const { TraceLog: runtime, recorded } = await load(page);
    runtime.init({ key, endpoint, sanitize: () => "redacted" });
    runtime.init({ key, endpoint });
    runtime.consent.grant();
    runtime.step("checkout_started");
    recorded.thrown("Order tok_9f3a failed");
    await recorded.hidden();

    expect(
      sentEvents(recorded)
        .filter((event) => event.kind === "error")
        .map((event) => event.message),
    ).toEqual(["redacted"]);
  });
});

const publicKey = `tl_pk_${"a".repeat(26)}`;
const contactBody = {
  v: 1,
  events: [
    {
      name: "contacto_directo",
      destinations: [
        { label: "WhatsApp", match: { preset: "whatsapp" } },
        {
          label: "Contacto",
          match: { scheme: "https", host: "shop.example", path: "/contacto" },
        },
      ],
    },
  ],
};
const anchor = (href: string) => ({
  tagName: "A",
  href,
  hasAttribute: (name: string) => name === "href",
});
const span = { tagName: "SPAN", href: "https://wa.me/1" };

function customEventsOf(recorded: Recorded) {
  return recorded.requests
    .flatMap(
      (request) =>
        (request.body as { events: Record<string, unknown>[] }).events,
    )
    .filter((event) => event.kind === "custom_event");
}

describe("capture-web customEvent()", () => {
  it("is held before init and before consent, then sent with its attribute", async () => {
    const { TraceLog, recorded } = await load({});
    TraceLog.customEvent("contacto_directo", { attribute: "whatsapp" });
    TraceLog.init({ key: publicKey });
    await recorded.hidden();
    expect(recorded.requests).toEqual([]);
    expect(recorded.reads).toEqual([]);
    expect([...recorded.storage.keys()]).toEqual([]);

    TraceLog.consent.grant();
    await recorded.hidden();
    expect(customEventsOf(recorded)).toMatchObject([
      { name: "contacto_directo", attribute: "whatsapp" },
    ]);
  });
});

describe("capture-web link destinations", () => {
  async function granted(page: Page = {}) {
    const { TraceLog, recorded } = await load({
      destinations: contactBody,
      ...page,
    });
    TraceLog.init({
      key: publicKey,
      endpoint: "https://api.tracelog.io/v1/events",
    });
    TraceLog.consent.grant();
    await recorded.hidden();
    return { TraceLog, recorded };
  }

  it("reads once after consent, with the key as the only header and no If-None-Match", async () => {
    const { TraceLog, recorded } = await load({ destinations: contactBody });
    TraceLog.init({
      key: publicKey,
      endpoint: "https://api.tracelog.io/v1/events",
    });
    await recorded.hidden();
    expect(recorded.reads).toEqual([]);
    expect(recorded.storage.has("__tl.d")).toBe(false);

    TraceLog.consent.grant();
    await recorded.hidden();
    expect(recorded.reads).toEqual([
      {
        url: "https://api.tracelog.io/v1/destinations",
        method: "GET",
        headers: { Authorization: `Bearer ${publicKey}` },
      },
    ]);
    expect(JSON.parse(recorded.storage.get("__tl.d") ?? "null")).toEqual(
      contactBody,
    );
  });

  it("listens on the document, in the capture phase, passively", async () => {
    const { recorded } = await granted();
    expect(recorded.documentOptions.get("click")).toEqual({
      capture: true,
      passive: true,
    });
  });

  it("sends the label of the matched destination and never the href", async () => {
    const { recorded } = await granted();
    const stopped = recorded.click([
      span,
      anchor("https://wa.me/34600123456?text=Hola%20Ana"),
    ]);
    await recorded.hidden();

    expect(stopped).toBe(false);
    expect(customEventsOf(recorded)).toMatchObject([
      { name: "contacto_directo", attribute: "WhatsApp" },
    ]);
    expect(JSON.stringify(recorded.requests)).not.toMatch(/wa\.me|Ana/);
  });

  it("sends one for each event and destination on a page load", async () => {
    const { recorded } = await granted();
    recorded.click([anchor("https://shop.example/contacto")]);
    recorded.click([anchor("https://shop.example/contacto/gracias")]);
    recorded.click([anchor("https://wa.me/1")]);
    recorded.click([anchor("https://wa.me/2")]);
    await recorded.hidden();
    expect(customEventsOf(recorded).map((event) => event.attribute)).toEqual([
      "Contacto",
      "WhatsApp",
    ]);
  });

  it("sends nothing for a click that is no declared link", async () => {
    const { recorded } = await granted();
    recorded.click([span]);
    recorded.click([
      { tagName: "A", href: "https://wa.me/1", hasAttribute: () => false },
    ]);
    recorded.click([anchor("https://other.example/contacto")]);
    recorded.click([]);
    await recorded.hidden();
    expect(customEventsOf(recorded)).toEqual([]);
  });

  it("waits in memory for consent and for the read, then counts the click", async () => {
    let answer: (body: unknown) => void = () => undefined;
    const { TraceLog, recorded } = await load({
      destinations: () => new Promise((resolve) => (answer = resolve)),
    });
    TraceLog.init({ key: publicKey });
    recorded.click([anchor("https://wa.me/1")]);
    await recorded.hidden();
    expect(recorded.requests).toEqual([]);
    expect([...recorded.storage.keys()]).toEqual([]);

    TraceLog.consent.grant();
    await recorded.hidden();
    expect(customEventsOf(recorded)).toEqual([]);
    answer(contactBody);
    await recorded.hidden();
    expect(customEventsOf(recorded)).toMatchObject([{ attribute: "WhatsApp" }]);
  });

  it("drops a click that waited when the visitor denies", async () => {
    const { TraceLog, recorded } = await load({ destinations: contactBody });
    TraceLog.init({ key: publicKey });
    recorded.click([anchor("https://wa.me/1")]);
    TraceLog.consent.deny();
    TraceLog.consent.grant();
    await recorded.hidden();
    expect(customEventsOf(recorded)).toEqual([]);
  });

  it("deletes the stored body on a denial", async () => {
    const { TraceLog, recorded } = await granted();
    expect(recorded.storage.has("__tl.d")).toBe(true);
    TraceLog.consent.deny();
    expect(recorded.storage.has("__tl.d")).toBe(false);
  });

  it("uses the stored body only when the read fails", async () => {
    const { TraceLog, recorded } = await load({
      destinations: () => Promise.reject(new Error("offline")),
    });
    recorded.storage.set("__tl.d", JSON.stringify(contactBody));
    TraceLog.init({ key: publicKey });
    TraceLog.consent.grant();
    await recorded.hidden();
    recorded.click([anchor("https://wa.me/1")]);
    await recorded.hidden();
    expect(customEventsOf(recorded)).toMatchObject([{ attribute: "WhatsApp" }]);
  });

  it("takes the listener off the document when the project declares none", async () => {
    const { recorded } = await granted({ destinations: { v: 1, events: [] } });
    recorded.click([anchor("https://wa.me/1")]);
    expect(recorded.documentOptions.has("click")).toBe(false);
    await recorded.hidden();
    expect(customEventsOf(recorded)).toEqual([]);
  });
});
