import {
  EVENT_ENVELOPE_VERSION,
  MAX_BATCH_EVENTS,
  MAX_CONTEXT_BYTES,
  MAX_ERROR_MESSAGE_BYTES,
  MAX_ITEM_TEXT_LENGTH,
  MAX_ITEMS,
  MAX_ITEMS_BYTES,
  MAX_TAG_SIGHTINGS,
  TAG_SIGHTINGS_CONTEXT_KEY,
  type Event,
  type EventBatch,
  type EventContext,
  type Item,
  type SessionStartEvent,
  type TagSighting,
  type TagSightingKind,
  type TagSightingReport,
} from "@tracelog/event-contract";

export type {
  Event,
  EventBatch,
  Item,
  TagSighting,
  TagSightingKind,
} from "@tracelog/event-contract";

/**
 * Time is injected, and this package never reads it: it runs inside sandboxes
 * with no ambient clock, so it declares the port and the caller supplies one.
 * `capture-web` supplies the browser's; a platform artifact supplies its
 * host's.
 */
export interface Clock {
  now(): Date;
}

const CONSENT_KEY = "__tl.c";
const SESSION_KEY = "__tl.s";
const ACTIVITY_KEY = "__tl.a";
const QUEUE_KEY = "__tl.q";
/** The last good body of the destinations' read ([spec/capture.md] § The custom event). */
const DESTINATIONS_KEY = "__tl.d";
/** The namespace the runtime owns, in storage and in an event's context. */
const RUNTIME_KEY_PREFIX = "__tl.";
/**
 * How many events wait in memory before consent. A platform artifact that
 * buffers its own platform's events ahead of this engine holds the same line,
 * so the number is exported rather than mirrored.
 */
export const PRE_CONSENT_CAP = 100;
const QUEUE_CAP = 200;
const SESSION_INACTIVITY_MS = 30 * 60 * 1000;
const FLUSH_INTERVAL_MS = 5 * 1000;
const RETRY_BASE_MS = 1000;
const RETRY_CAP_MS = 60 * 1000;
const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_PROBE_MS = 60 * 1000;
/**
 * What the browser lets `keepalive` bodies in flight add up to. Every send
 * uses `keepalive`, so no navigation cancels one, and every send fits what is
 * left of this beside the sends already in flight ([spec/capture.md]
 * § Delivery). It is below the contract's `MAX_BATCH_BYTES`, so it is the
 * batch budget too.
 */
const KEEPALIVE_BUDGET_BYTES = 64 * 1024;
const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const PUBLIC_KEY_PATTERN = /^tl_pk_[a-z2-7]{26}$/;
/**
 * The contract states these inside its schemas (`identifierSchema`,
 * `attributeSchema`, `currencySchema`) and exports no constant for them; the
 * schemas themselves are not imported because zod is not part of the runtime
 * a visitor loads.
 */
const MAX_IDENTIFIER_LENGTH = 256;
const MAX_ATTRIBUTE_LENGTH = 64;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const textEncoder = new TextEncoder();

/**
 * The tag sighting window around a conversion ([spec/capture.md] § Tag
 * sightings). Ten seconds after is almost twice the longest hold measured:
 * GA4 was measured holding a purchase 5.0 to 5.6 seconds.
 */
export const TAG_SIGHTING_BEFORE_MS = 30_000;
export const TAG_SIGHTING_AFTER_MS = 10_000;

export interface TagSightingPort {
  /** Begin observing. Called once consent is granted; idempotent while started. */
  start(): void;
  /** Stop observing and forget what was seen; idempotent. */
  stop(): void;
  /** Whether the page's requests are being observed right now. */
  observing(): boolean;
  /**
   * Every tag the page requested from `TAG_SIGHTING_BEFORE_MS` before `at` to
   * `TAG_SIGHTING_AFTER_MS` after it, deduplicated by kind, id and event, in
   * the order of each one's first request in that window — the engine cuts it
   * to fit; null when it cannot answer, or its memory no longer reaches back
   * to the window's start.
   */
  around(at: Date): TagSighting[] | null;
  /**
   * Each kind the page requested from `TAG_SIGHTING_BEFORE_MS` before `at` to
   * `TAG_SIGHTING_AFTER_MS` after it whose tag the port could not read, once,
   * in `tagSightingKinds` order; null when `around` is, and when the window
   * does not rule out a form the port did not see. A port without it reports
   * no `unread`, as 1.1.0 did.
   */
  unreadAround?(at: Date): TagSightingKind[] | null;
}

export type ConsentState = "unknown" | "granted" | "denied";

export interface InitOptions {
  key: string;
  endpoint?: string;
}

export interface StepOptions {
  items?: Item[];
  /**
   * The outcome's stable identifier, the value its conversion will carry, from
   * the step where the site first knows it.
   */
  identifier?: string;
  /** The value of the one attribute the tracking plan declares for the path. */
  attribute?: string;
}

export interface CustomEventOptions {
  /** The one detail the tracking plan declares for the event, 1 to 64 characters. */
  attribute?: string;
}

export interface ConversionOptions {
  identifier: string;
  value?: number;
  currency?: string;
  context?: object;
  items?: Item[];
  /** The day a booking is for, YYYY-MM-DD. */
  scheduledFor?: string;
  recurring?: boolean;
  /**
   * Whether the site's records hold no earlier conversion of this kind by the
   * same person.
   */
  first?: boolean;
}

export interface CaptureEngine {
  init(options: InitOptions): void;
  consent: {
    grant(): void;
    deny(): void;
    state(): ConsentState;
  };
  step(name: string, context?: object, options?: StepOptions): void;
  conversion(name: string, options: ConversionOptions): void;
  customEvent(name: string, options?: CustomEventOptions): void;
}

export interface CaptureStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TransportRequest {
  endpoint: string;
  key: string;
  batch: EventBatch;
  /** Always true: a send outlives the page that started it. */
  keepalive: boolean;
}

export interface TransportResponse {
  status: number;
  rejected?: number;
}

export interface CaptureTransport {
  send(request: TransportRequest): Promise<TransportResponse>;
}

export interface DestinationsRequest {
  /** The route the read goes to, derived from the ingestion endpoint. */
  endpoint: string;
  key: string;
}

/**
 * The read of the project's declared link destinations, which the host makes
 * on its own transport. It resolves with the parsed body and rejects when the
 * read fails; the engine never calls it before consent.
 */
export interface DestinationsPort {
  read(request: DestinationsRequest): Promise<unknown>;
}

export interface AcquisitionContext {
  referrer?: string;
  utm: {
    source?: string;
    medium?: string;
    campaign?: string;
    term?: string;
    content?: string;
  };
  landingPage: string;
  device: "desktop" | "mobile" | "tablet";
  mode?: "verification";
}

export interface CapturePorts {
  transport: CaptureTransport;
  storage: CaptureStorage;
  clock: Clock;
  /** Absent where the host cannot see the page's requests: nothing is held. */
  sightings?: TagSightingPort;
  /** Absent where the host reads no destinations: no link is matched. */
  destinations?: DestinationsPort;
}

export interface DropCount {
  reason: "queue_overflow" | "server_rejected" | "invalid_event";
  count: number;
}

export type CircuitState = "closed" | "open" | "half_open";

export interface CaptureRuntime {
  engine: CaptureEngine;
  /** `hidden` is a page being hidden: it sends at once, whatever is in flight. */
  flush(hidden?: boolean): Promise<void>;
  captureError(message: string): void;
  /**
   * This page is a page of the visit ([spec/capture.md] § The session): once
   * consent is granted, the session opens here if none is open, and the
   * page counts as activity either way. Called once per page by the host.
   */
  open(): void;
  /** The page came back from the browser's cache: a page of the visit again. */
  pageRestored(): void;
  drops(): DropCount[];
  /**
   * The session this page load's visit last opened, a UUID v7; null before a
   * consent decision, after a denial and while none is open. A session that
   * closed by inactivity is still returned until the next one opens. Reads
   * memory only: it writes no storage and sends nothing.
   */
  visit(): string | null;
  circuitState(): CircuitState;
  /**
   * The host saw a click on a link: its resolved `href`. Matched against the
   * declared destinations once they are known; before consent or before the
   * read has answered it waits in memory with the instant of the click, and
   * a denial forgets it. The href never leaves the runtime.
   */
  linkClick(href: string): void;
  /** False once no link click can count: a denial, or a read that declared none. */
  watchingLinks(): boolean;
}

type PendingEvent =
  | { kind: "step"; name: string; context?: object; options?: StepOptions }
  | { kind: "conversion"; name: string; options: ConversionOptions }
  | {
      kind: "custom_event";
      name: string;
      options?: CustomEventOptions;
    };

interface StoredQueue {
  events: Event[];
  drops: Partial<Record<DropCount["reason"], number>>;
}

function safeGet(storage: CaptureStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: CaptureStorage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Capture must never break the host page when storage is unavailable.
  }
}

function safeRemove(storage: CaptureStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Capture must never break the host page when storage is unavailable.
  }
}

function emptyQueue(): StoredQueue {
  return { events: [], drops: {} };
}

function readQueue(storage: CaptureStorage): StoredQueue {
  const serialized = safeGet(storage, QUEUE_KEY);
  if (serialized === null) return emptyQueue();

  try {
    const value = JSON.parse(serialized) as unknown;
    if (typeof value !== "object" || value === null) return emptyQueue();
    const candidate = value as Partial<StoredQueue>;
    if (!Array.isArray(candidate.events)) return emptyQueue();
    return {
      events: candidate.events as Event[],
      drops:
        typeof candidate.drops === "object" && candidate.drops !== null
          ? candidate.drops
          : {},
    };
  } catch {
    return emptyQueue();
  }
}

function writeQueue(storage: CaptureStorage, queue: StoredQueue): void {
  safeSet(storage, QUEUE_KEY, JSON.stringify(queue));
}

function addDrop(
  queue: StoredQueue,
  reason: DropCount["reason"],
  count = 1,
): void {
  queue.drops[reason] = (queue.drops[reason] ?? 0) + count;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoSource = (
    globalThis as typeof globalThis & {
      crypto?: { getRandomValues<T extends ArrayBufferView>(array: T): T };
    }
  ).crypto;

  if (cryptoSource !== undefined) return cryptoSource.getRandomValues(bytes);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

function uuidv7(at: Date): string {
  const bytes = randomBytes(16);
  let timestamp = at.getTime();
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = timestamp % 256;
    timestamp = Math.floor(timestamp / 256);
  }
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

function jsonContext(value: object | undefined): EventContext | undefined {
  if (value === undefined) return undefined;
  try {
    const serialized = JSON.stringify(value);
    if (textEncoder.encode(serialized).byteLength > MAX_CONTEXT_BYTES)
      return undefined;
    const parsed = JSON.parse(serialized) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return undefined;
    }
    const context = parsed as EventContext;
    for (const key of Object.keys(context)) {
      if (key.startsWith(RUNTIME_KEY_PREFIX)) delete context[key];
    }
    return context;
  } catch {
    return undefined;
  }
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (textEncoder.encode(value).byteLength <= maxBytes) return value;
  let low = 0;
  let high = value.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (textEncoder.encode(value.slice(0, middle)).byteLength <= maxBytes) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return value.slice(0, low);
}

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isConversionValid(options: ConversionOptions): boolean {
  return (
    options.identifier.length >= 1 &&
    options.identifier.length <= MAX_IDENTIFIER_LENGTH &&
    (options.value === undefined || isAmount(options.value)) &&
    (options.currency === undefined || CURRENCY_PATTERN.test(options.currency))
  );
}

function isItemText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= MAX_ITEM_TEXT_LENGTH
  );
}

/** The list `itemsSchema` accepts, each item cut to its five keys, or nothing. */
function itemsOf(value: unknown): Item[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ITEMS)
    return undefined;
  const items: Item[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null) return undefined;
    const { id, name, category, quantity, price } = item as Record<
      string,
      unknown
    >;
    if (
      !isItemText(id) ||
      !isItemText(name) ||
      (category !== undefined && !isItemText(category)) ||
      !Number.isSafeInteger(quantity) ||
      (quantity as number) < 1 ||
      (price !== undefined && !isAmount(price))
    )
      return undefined;
    items.push({
      id,
      name,
      ...(category === undefined ? {} : { category }),
      quantity: quantity as number,
      ...(price === undefined ? {} : { price }),
    });
  }
  return serializedBytes(items) <= MAX_ITEMS_BYTES ? items : undefined;
}

/** A string of 1 to `max` characters, as given, or nothing. */
function textOf(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length >= 1 && value.length <= max
    ? value
    : undefined;
}

/** What `scheduledForSchema` accepts: a real calendar day. */
function scheduledForOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !DAY_PATTERN.test(value)) return undefined;
  const day = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value)
    ? value
    : undefined;
}

function serializedBytes(value: unknown): number {
  return textEncoder.encode(JSON.stringify(value)).byteLength;
}

interface BatchSelection {
  batch: EventBatch;
  /**
   * Events that exceed the batch budget on their own. No batch can ever carry
   * one, so leaving it at the head of the queue would hold every event behind
   * it until overflow shifted it out — silently, and for as long as it took.
   * The caller drops them as `invalid_event`, which is what they are.
   */
  unsendable: Event[];
}

/**
 * As many events as fit `room`, oldest first. An event that alone exceeds the
 * whole keepalive budget can never be sent; one that only exceeds what the
 * sends in flight leave waits for them.
 */
function batchFrom(events: Event[], room: number): BatchSelection {
  const selected: Event[] = [];
  const unsendable: Event[] = [];
  for (const event of events) {
    if (selected.length >= MAX_BATCH_EVENTS) break;
    const candidate: EventBatch = {
      v: EVENT_ENVELOPE_VERSION,
      events: [...selected, event],
    };
    const bytes = serializedBytes(candidate);
    if (bytes > room) {
      if (selected.length === 0 && bytes > KEEPALIVE_BUDGET_BYTES) {
        unsendable.push(event);
        continue;
      }
      break;
    }
    selected.push(event);
  }
  return { batch: { v: EVENT_ENVELOPE_VERSION, events: selected }, unsendable };
}

/**
 * A link destination a project declares for a custom event, as the
 * destinations' read states it ([spec/capture.md] § The custom event):
 * `host` without `www.` and lowercase, `path` without a trailing slash and
 * `""` for every page of the host, `tel` and `mailto` by their normalised
 * value, and a preset for the one destination that has several addresses.
 */
export type DestinationMatch =
  | { preset: "whatsapp" }
  | { scheme: string; host: string; path: string }
  | { scheme: "tel" | "mailto"; value: string };

export interface Destination {
  label: string;
  match: DestinationMatch;
}

export interface DeclaredCustomEvent {
  name: string;
  destinations: Destination[];
}

/** What a click's href is, once normalised; null for a scheme nothing matches. */
type Target =
  | { kind: "web"; scheme: string; host: string; segments: string[] }
  | { kind: "tel" | "mailto"; value: string };

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function pathSegments(path: string): string[] {
  return path
    .toLowerCase()
    .split("/")
    .filter((segment) => segment.length > 0);
}

function withoutWww(host: string): string {
  const lower = host.toLowerCase();
  return lower.startsWith("www.") ? lower.slice(4) : lower;
}

function targetOf(href: string): Target | null {
  const parsed = /^\s*([a-z][a-z0-9+.-]*):([\s\S]*)$/i.exec(href);
  if (parsed === null) return null;
  const scheme = parsed[1]!.toLowerCase();
  const rest = parsed[2]!;
  if (scheme === "tel") {
    const value = decoded(rest.split(/[?#]/, 1)[0]!).replace(/[\s.\-()]/g, "");
    return value.length === 0 ? null : { kind: "tel", value };
  }
  if (scheme === "mailto") {
    const value = decoded(rest.split("?", 1)[0]!).trim().toLowerCase();
    return value.length === 0 ? null : { kind: "mailto", value };
  }
  const authority = /^\/\/([^/?#]*)([^?#]*)/.exec(rest);
  if (authority === null) {
    return scheme === "whatsapp"
      ? { kind: "web", scheme, host: "", segments: [] }
      : null;
  }
  const host = withoutWww(
    authority[1]!.slice(authority[1]!.lastIndexOf("@") + 1),
  );
  if (host.length === 0 && scheme !== "whatsapp") return null;
  return {
    kind: "web",
    scheme: scheme === "http" ? "https" : scheme,
    host,
    segments: pathSegments(authority[2]!),
  };
}

/**
 * The form a click's href is compared in: a phone by its `+` and digits, an
 * address by its lowercased text before any `?`, a web address as `https`, the
 * host without `www.` and the lowercased path without a trailing slash, its
 * query and fragment gone. Null where the href is not an address a
 * destination can name.
 */
export function normalizeHref(href: string): string | null {
  const target = targetOf(href);
  if (target === null) return null;
  if (target.kind !== "web") return target.value;
  return `${target.scheme}://${target.host}${target.segments.map((segment) => `/${segment}`).join("")}`;
}

/** A whole match — a preset, a phone, an address — outranks any web address. */
const WHOLE_MATCH_RANK = Number.MAX_SAFE_INTEGER;

/** How long a destination's match is for this target; 0 when it does not match. */
function rankOf(target: Target, match: DestinationMatch): number {
  if ("preset" in match) {
    if (match.preset !== "whatsapp" || target.kind !== "web") return 0;
    const first = target.segments[0];
    const covered =
      target.scheme === "whatsapp" ||
      (target.scheme === "https" &&
        (target.host === "wa.me" ||
          (target.host === "api.whatsapp.com" && first === "send")));
    return covered ? WHOLE_MATCH_RANK : 0;
  }
  if (match.scheme === "tel" || match.scheme === "mailto") {
    if (!("value" in match) || target.kind !== match.scheme) return 0;
    const declared = targetOf(`${match.scheme}:${match.value}`);
    return declared !== null &&
      declared.kind !== "web" &&
      declared.value === target.value
      ? WHOLE_MATCH_RANK
      : 0;
  }
  if (!("host" in match) || target.kind !== "web") return 0;
  const scheme = match.scheme.toLowerCase();
  if (scheme !== "http" && scheme !== "https") return 0;
  if (target.scheme !== "https" || target.host !== withoutWww(match.host)) {
    return 0;
  }
  const declared = pathSegments(match.path);
  const holds = declared.every(
    (segment, index) => target.segments[index] === segment,
  );
  // An empty path holds every page; it ranks below any path with a segment.
  return holds ? declared.length + 1 : 0;
}

/**
 * Whether a click's resolved `href` matches a declared destination: scheme,
 * host and path, query and fragment ignored; `http` and `https` one scheme; a
 * host with or without `www.`; a path at a segment ([spec/capture.md] § The
 * custom event). Shared by the web runtime and Shopify's pixel.
 */
export function matchDestination(
  href: string,
  destination: Pick<Destination, "match"> | DestinationMatch,
): boolean {
  const target = targetOf(href);
  if (target === null) return false;
  const match = "match" in destination ? destination.match : destination;
  return rankOf(target, match) > 0;
}

/**
 * The label of the destination one event's click is counted under: a preset, a
 * phone or an address — which match whole — before a web address, a web
 * address by the segments of its path, the declared order breaking a tie; null
 * when none matches.
 */
export function selectDestination(
  href: string,
  destinations: readonly Destination[],
): string | null {
  const target = targetOf(href);
  if (target === null) return null;
  let winner: string | null = null;
  let best = 0;
  for (const destination of destinations) {
    const rank = rankOf(target, destination.match);
    if (rank > best) {
      best = rank;
      winner = destination.label;
    }
  }
  return winner;
}

const DESTINATIONS_VERSION = 1;

function isDestinationMatch(value: unknown): value is DestinationMatch {
  if (typeof value !== "object" || value === null) return false;
  const match = value as Record<string, unknown>;
  if ("preset" in match) return match.preset === "whatsapp";
  if (typeof match.scheme !== "string") return false;
  return "host" in match
    ? typeof match.host === "string" && typeof match.path === "string"
    : typeof match.value === "string";
}

/**
 * The declared events of a destinations' body, or null when the body is not
 * one: a body of another version, or not an object, is a failed read. A
 * destination or an event that is malformed is left out and the rest kept.
 */
export function parseDestinations(body: unknown): DeclaredCustomEvent[] | null {
  if (typeof body !== "object" || body === null) return null;
  const { v, events } = body as { v?: unknown; events?: unknown };
  if (v !== DESTINATIONS_VERSION || !Array.isArray(events)) return null;
  const declared: DeclaredCustomEvent[] = [];
  for (const event of events as unknown[]) {
    if (typeof event !== "object" || event === null) continue;
    const { name, destinations } = event as Record<string, unknown>;
    if (
      typeof name !== "string" ||
      !EVENT_NAME_PATTERN.test(name) ||
      !Array.isArray(destinations)
    ) {
      continue;
    }
    const kept: Destination[] = [];
    for (const destination of destinations as unknown[]) {
      if (typeof destination !== "object" || destination === null) continue;
      const { label, match } = destination as Record<string, unknown>;
      if (
        typeof label === "string" &&
        label.length > 0 &&
        isDestinationMatch(match)
      ) {
        kept.push({ label, match });
      }
    }
    if (kept.length > 0) declared.push({ name, destinations: kept });
  }
  return declared;
}

/** `/v1/events` is read at `/v1/destinations`: the last segment replaced. */
function destinationsEndpoint(endpoint: string): string | null {
  const parts = /^([^?#]*)\/events([?#].*)?$/.exec(endpoint);
  return parts === null ? null : `${parts[1]}/destinations${parts[2] ?? ""}`;
}

export function createCaptureEngine(
  ports: CapturePorts,
  acquisition: AcquisitionContext,
): CaptureRuntime {
  let consentState: ConsentState = "unknown";
  let initialized = false;
  let config: Required<InitOptions> = { key: "", endpoint: "/v1/events" };
  let pending: PendingEvent[] = [];
  let lastDeclaredName: string | undefined;
  /**
   * Every send in flight, by count, by bytes and by the union of their event
   * ids: a step taken and a page hide send beside one rather than wait for
   * it, so there can be several, each must leave the others' events alone,
   * and together they stay within the keepalive budget.
   */
  let sendsInFlight = 0;
  let bytesInFlight = 0;
  const inFlight = new Set<string>();
  /**
   * The conversions this page emitted and holds for their tag sighting
   * window: the instant each was emitted, and whether its report can be
   * complete. In memory only — a held conversion is in the stored queue like
   * any other, and a reload sends it as it is.
   */
  const held = new Map<string, { at: number; whole: boolean }>();
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let consecutiveFailures = 0;
  let circuit: CircuitState = "closed";
  let nextProbeAt = 0;
  /** The host called `open()`: this is a page of the visit. */
  let pageOpen = false;
  /** This page has opened, or touched, the session. */
  let opened = false;
  /** The session this runtime last opened or touched; forgotten on a denial. */
  let lastSessionId: string | undefined;
  /**
   * The link destinations the project declares, once the read has answered or
   * failed over to the stored copy; undefined until then, and after a denial.
   */
  let declared: DeclaredCustomEvent[] | undefined;
  /** The read began on this consent; a denial lets the next grant read again. */
  let readStarted = false;
  /** A denial ends the read in flight: its answer finds a newer number. */
  let readGeneration = 0;
  /** Clicks that wait for consent or for the read, in memory only. */
  let clicks: { href: string; at: Date }[] = [];
  /** The event and destination pairs this page load has already sent. */
  const linkSent = new Set<string>();

  function scheduleFlush(delay: number): void {
    if (flushTimer !== undefined) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      flushTimer = undefined;
      void flush(false);
    }, delay);
  }

  function persistEvent(event: Event): void {
    const queue = readQueue(ports.storage);
    queue.events.push(event);
    while (queue.events.length > QUEUE_CAP) {
      queue.events.shift();
      addDrop(queue, "queue_overflow");
    }
    writeQueue(ports.storage, queue);
  }

  function sessionFor(now: Date): { id: string; started: boolean } {
    const storedId = safeGet(ports.storage, SESSION_KEY);
    const activityValue = safeGet(ports.storage, ACTIVITY_KEY);
    const lastActivity =
      activityValue === null ? Number.NaN : Number(activityValue);
    const rotated =
      storedId === null ||
      !Number.isFinite(lastActivity) ||
      now.getTime() - lastActivity >= SESSION_INACTIVITY_MS;
    const id = rotated ? uuidv7(now) : storedId;

    if (rotated) safeSet(ports.storage, SESSION_KEY, id);
    safeSet(ports.storage, ACTIVITY_KEY, String(now.getTime()));
    lastSessionId = id;
    return { id, started: rotated };
  }

  function baseEvent(now: Date, sessionId: string, occurredAt = now) {
    return {
      eventId: uuidv7(now),
      sessionId,
      occurredAt: occurredAt.toISOString(),
      ...(acquisition.mode === undefined ? {} : { mode: acquisition.mode }),
    };
  }

  function sessionStart(now: Date, sessionId: string): SessionStartEvent {
    return {
      ...baseEvent(now, sessionId),
      kind: "session_start",
      name: "session_started",
      ...(acquisition.referrer === undefined
        ? {}
        : { referrer: acquisition.referrer }),
      utm: acquisition.utm,
      landingPage: acquisition.landingPage,
      device: acquisition.device,
    };
  }

  /**
   * The page opens the session, or touches the one open, and a start it
   * opened leaves at once, as a step does ([spec/capture.md] § Delivery).
   */
  function openNow(): void {
    opened = true;
    const now = ports.clock.now();
    const session = sessionFor(now);
    if (session.started) {
      persistEvent({ ...sessionStart(now, session.id), opening: "page" });
      sendTaken();
    }
  }

  function recordInvalidEvent(): void {
    const queue = readQueue(ports.storage);
    addDrop(queue, "invalid_event");
    writeQueue(ports.storage, queue);
  }

  /**
   * `buffered` is a conversion made before consent was granted and emitted
   * at the grant: its window is placed there, after the conversion itself,
   * so its report is never complete. `at` is the instant of a link click
   * matched after it happened: the event's `occurredAt`, and where its window
   * is placed.
   */
  function emit(pendingEvent: PendingEvent, buffered = false, at?: Date): void {
    if (!EVENT_NAME_PATTERN.test(pendingEvent.name)) {
      recordInvalidEvent();
      return;
    }
    if (
      pendingEvent.kind === "conversion" &&
      !isConversionValid(pendingEvent.options)
    ) {
      recordInvalidEvent();
      return;
    }

    const now = ports.clock.now();
    const session = sessionFor(now);
    if (session.started) persistEvent(sessionStart(now, session.id));

    if (pendingEvent.kind === "step") {
      const context = jsonContext(pendingEvent.context);
      const items = itemsOf(pendingEvent.options?.items);
      const identifier = textOf(
        pendingEvent.options?.identifier,
        MAX_IDENTIFIER_LENGTH,
      );
      const attribute = textOf(
        pendingEvent.options?.attribute,
        MAX_ATTRIBUTE_LENGTH,
      );
      persistEvent({
        ...baseEvent(now, session.id),
        kind: "step",
        name: pendingEvent.name,
        ...(context === undefined ? {} : { context }),
        ...(items === undefined ? {} : { items }),
        ...(identifier === undefined ? {} : { identifier }),
        ...(attribute === undefined ? {} : { attribute }),
      });
    } else if (pendingEvent.kind === "custom_event") {
      const attribute = textOf(
        pendingEvent.options?.attribute,
        MAX_ATTRIBUTE_LENGTH,
      );
      const base = baseEvent(now, session.id, at);
      holdForSighting(base.eventId, at ?? now, buffered);
      persistEvent({
        ...base,
        kind: "custom_event",
        name: pendingEvent.name,
        ...(attribute === undefined ? {} : { attribute }),
      });
    } else {
      const options = pendingEvent.options;
      const context = jsonContext(options.context);
      const items = itemsOf(options.items);
      const scheduledFor = scheduledForOf(options.scheduledFor);
      const base = baseEvent(now, session.id);
      holdForSighting(base.eventId, now, buffered);
      persistEvent({
        ...base,
        kind: "conversion",
        name: pendingEvent.name,
        identifier: options.identifier,
        ...(options.value === undefined ? {} : { value: options.value }),
        ...(options.currency === undefined
          ? {}
          : { currency: options.currency }),
        ...(context === undefined ? {} : { context }),
        ...(items === undefined ? {} : { items }),
        ...(scheduledFor === undefined ? {} : { scheduledFor }),
        ...(typeof options.recurring === "boolean"
          ? { recurring: options.recurring }
          : {}),
        ...(typeof options.first === "boolean" ? { first: options.first } : {}),
      });
    }

    lastDeclaredName = pendingEvent.name;
  }

  /** A conversion or a custom event waits for its tag sighting window. */
  function holdForSighting(eventId: string, at: Date, buffered: boolean): void {
    if (
      acquisition.mode !== "verification" &&
      ports.sightings?.observing() === true
    ) {
      held.set(eventId, { at: at.getTime(), whole: !buffered });
    }
  }

  function capture(pendingEvent: PendingEvent): void {
    if (!initialized || consentState === "denied") return;
    if (consentState === "unknown") {
      if (pending.length + clicks.length < PRE_CONSENT_CAP) {
        pending.push(pendingEvent);
      }
      return;
    }
    emit(pendingEvent);
    sendTaken();
  }

  /**
   * One click against the declared events: each event the click matches sends
   * its own, once for each destination on a page load, under the label of its
   * longest match. The href is not in what is sent.
   */
  function matchClick(href: string, at: Date, buffered: boolean): void {
    for (const event of declared ?? []) {
      const label = selectDestination(href, event.destinations);
      if (label === null) continue;
      const sent = JSON.stringify([event.name, label]);
      if (linkSent.has(sent)) continue;
      linkSent.add(sent);
      emit(
        {
          kind: "custom_event",
          name: event.name,
          options: { attribute: label },
        },
        buffered,
        at,
      );
    }
    sendTaken();
  }

  /** The declared events of the last good read, when this read fails. */
  function storedDestinations(): DeclaredCustomEvent[] | null {
    const stored = safeGet(ports.storage, DESTINATIONS_KEY);
    if (stored === null) return null;
    try {
      return parseDestinations(JSON.parse(stored) as unknown);
    } catch {
      return null;
    }
  }

  /**
   * After consent, once for each page load: the project's declared link
   * destinations. A failing read never reaches the page; the copy of the last
   * good one stands in for it, and only for it ([spec/capture.md] § The
   * custom event).
   */
  async function readDestinations(): Promise<void> {
    const port = ports.destinations;
    const endpoint = destinationsEndpoint(config.endpoint);
    if (port === undefined || endpoint === null) {
      // No route to read: no link counts on this page, and nothing waits.
      declared = [];
      clicks = [];
      return;
    }
    const generation = readGeneration;
    let answer: DeclaredCustomEvent[] | null = null;
    try {
      answer = parseDestinations(
        await port.read({ endpoint, key: config.key }),
      );
    } catch {
      answer = null;
    }
    if (generation !== readGeneration || consentState !== "granted") return;
    if (answer !== null) {
      safeSet(
        ports.storage,
        DESTINATIONS_KEY,
        JSON.stringify({ v: DESTINATIONS_VERSION, events: answer }),
      );
    }
    declared = answer ?? storedDestinations() ?? [];
    const waiting = clicks;
    clicks = [];
    for (const click of waiting) matchClick(click.href, click.at, true);
  }

  /**
   * A session the page opened, a step, and a conversion that is not held each
   * leave when they are taken: a
   * click that navigates to another site may fire no hide event at all, and a
   * send started by the click itself is the one that arrives ([spec/capture.md]
   * § Delivery). An open circuit keeps it queued for the probe.
   */
  function sendTaken(): void {
    if (circuit !== "closed" || !PUBLIC_KEY_PATTERN.test(config.key)) return;
    void sendNow();
  }

  /**
   * Sends at once what is queued and in no send in flight, beside any send in
   * flight, within what the keepalive budget has left.
   */
  async function sendNow(): Promise<void> {
    const queue = readQueue(ports.storage);
    const ready = queue.events.filter(
      (event) => !held.has(event.eventId) && !inFlight.has(event.eventId),
    );
    const { batch, unsendable } = batchFrom(
      ready,
      KEEPALIVE_BUDGET_BYTES - bytesInFlight,
    );
    dropUnsendable(queue, unsendable);
    if (batch.events.length > 0) await deliver(batch);
  }

  function dropUnsendable(queue: StoredQueue, unsendable: Event[]): void {
    if (unsendable.length === 0) return;
    const dropped = new Set(unsendable.map((event) => event.eventId));
    queue.events = queue.events.filter((event) => !dropped.has(event.eventId));
    addDrop(queue, "invalid_event", unsendable.length);
    writeQueue(ports.storage, queue);
  }

  /**
   * Gives each held conversion whose window has closed — or every one, at
   * page hide — the report of what the port saw around it, and lets it go.
   */
  function release(all: boolean): void {
    if (held.size === 0) return;
    const now = ports.clock.now().getTime();
    const due = [...held].filter(
      ([, hold]) => all || now - hold.at >= TAG_SIGHTING_AFTER_MS,
    );
    if (due.length === 0) return;

    const queue = readQueue(ports.storage);
    let reported = false;
    for (const [eventId, hold] of due) {
      held.delete(eventId);
      // Gone from the queue — sent by another tab, or dropped by overflow.
      const event = queue.events.find(
        (candidate) => candidate.eventId === eventId,
      );
      const answer =
        event === undefined
          ? null
          : (ports.sightings?.around(new Date(hold.at)) ?? null);
      if (event === undefined || answer === null) continue;
      const unread = ports.sightings?.unreadAround?.(new Date(hold.at)) ?? null;
      const report = {
        complete:
          hold.whole &&
          now - hold.at >= TAG_SIGHTING_AFTER_MS &&
          answer.length <= MAX_TAG_SIGHTINGS,
        sightings: answer.slice(0, MAX_TAG_SIGHTINGS),
        ...(unread === null ? {} : { unread }),
      } satisfies TagSightingReport;
      const context = {
        ...event.context,
        [TAG_SIGHTINGS_CONTEXT_KEY]: report,
      };
      if (serializedBytes(context) <= MAX_CONTEXT_BYTES) {
        event.context = context;
        reported = true;
      }
    }
    if (reported) writeQueue(ports.storage, queue);
  }

  /** Until the earliest held conversion's window closes. */
  function untilRelease(): number {
    const now = ports.clock.now().getTime();
    let earliest = Number.POSITIVE_INFINITY;
    for (const hold of held.values()) {
      earliest = Math.min(earliest, hold.at + TAG_SIGHTING_AFTER_MS);
    }
    return Math.max(0, earliest - now);
  }

  async function flush(hidden = false): Promise<void> {
    release(hidden);
    if (!initialized || consentState !== "granted") return;
    /**
     * A page being hidden gets no later chance, so it sends what no send in
     * flight carries at once, whatever the circuit's state, and the answer is
     * read as any other's.
     */
    if (hidden) {
      if (PUBLIC_KEY_PATTERN.test(config.key)) await sendNow();
      return;
    }
    if (sendsInFlight > 0) return;

    const queue = readQueue(ports.storage);
    const ready = queue.events.filter(
      (event) => !held.has(event.eventId) && !inFlight.has(event.eventId),
    );
    if (ready.length === 0 || !PUBLIC_KEY_PATTERN.test(config.key)) {
      if (sendsInFlight === 0) {
        scheduleFlush(
          ready.length === 0 && held.size > 0
            ? untilRelease()
            : FLUSH_INTERVAL_MS,
        );
      }
      return;
    }

    const now = ports.clock.now().getTime();
    if (circuit === "open") {
      if (now < nextProbeAt) {
        scheduleFlush(nextProbeAt - now);
        return;
      }
      circuit = "half_open";
    }

    const { batch, unsendable } = batchFrom(ready, KEEPALIVE_BUDGET_BYTES);
    dropUnsendable(queue, unsendable);
    if (batch.events.length === 0) {
      scheduleFlush(FLUSH_INTERVAL_MS);
      return;
    }

    await deliver(batch);
  }

  /**
   * One send, and its answer. It removes from the stored queue exactly what
   * it carried, by its own read, filter and write at the moment it settles,
   * so a send beside it keeps what it delivered.
   */
  async function deliver(batch: EventBatch): Promise<void> {
    const carried = new Set(batch.events.map((event) => event.eventId));
    const bytes = serializedBytes(batch);
    for (const eventId of carried) inFlight.add(eventId);
    sendsInFlight += 1;
    bytesInFlight += bytes;
    try {
      const response = await ports.transport.send({
        endpoint: config.endpoint,
        key: config.key,
        batch,
        keepalive: true,
      });

      // Denied while it travelled: the queue is gone, and is not stored again.
      if (consentState === "denied") return;

      if (response.status >= 200 && response.status < 300) {
        const currentQueue = readQueue(ports.storage);
        currentQueue.events = currentQueue.events.filter(
          (event) => !carried.has(event.eventId),
        );
        if ((response.rejected ?? 0) > 0) {
          addDrop(currentQueue, "server_rejected", response.rejected);
        }
        writeQueue(ports.storage, currentQueue);
        consecutiveFailures = 0;
        circuit = "closed";
        scheduleFlush(currentQueue.events.length === 0 ? FLUSH_INTERVAL_MS : 0);
        return;
      }

      /**
       * A 4xx is the server's word that this batch will never be accepted —
       * except a 429, which is the server's word that it will be accepted
       * later: the ingestion limit is per public key, shared by every visitor
       * of one site, so a busy minute answers 429 to visitors whose events
       * are sound. Dropping those is silent loss ([spec/capture.md]
       * § Delivery); they take the retry path with everything else transient.
       */
      if (
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 429
      ) {
        const currentQueue = readQueue(ports.storage);
        currentQueue.events = currentQueue.events.filter(
          (event) => !carried.has(event.eventId),
        );
        addDrop(currentQueue, "server_rejected", batch.events.length);
        writeQueue(ports.storage, currentQueue);
        consecutiveFailures = 0;
        circuit = "closed";
        scheduleFlush(currentQueue.events.length === 0 ? FLUSH_INTERVAL_MS : 0);
        return;
      }

      throw new Error("retryable response");
    } catch {
      consecutiveFailures += 1;
      if (
        circuit === "half_open" ||
        consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD
      ) {
        circuit = "open";
        nextProbeAt = ports.clock.now().getTime() + CIRCUIT_PROBE_MS;
        scheduleFlush(CIRCUIT_PROBE_MS);
      } else {
        scheduleFlush(
          Math.min(
            RETRY_BASE_MS * 2 ** (consecutiveFailures - 1),
            RETRY_CAP_MS,
          ),
        );
      }
    } finally {
      for (const eventId of carried) inFlight.delete(eventId);
      sendsInFlight -= 1;
      bytesInFlight -= bytes;
    }
  }

  const engine: CaptureEngine = {
    init(options) {
      config = {
        key: options.key,
        endpoint: options.endpoint ?? "/v1/events",
      };
      initialized = true;
      /**
       * Only a denial is remembered; a grant is the integrator's on every load
       * while consent stands, so it never outlives the banner that gave it
       * ([spec/capture.md] § Consent first). A grant an earlier runtime
       * stored is deleted. A second init keeps the decision this page made.
       */
      if (consentState !== "unknown") return;
      const storedConsent = safeGet(ports.storage, CONSENT_KEY);
      if (storedConsent === "denied") consentState = "denied";
      else if (storedConsent !== null) safeRemove(ports.storage, CONSENT_KEY);
    },
    consent: {
      grant() {
        if (!initialized) return;
        consentState = "granted";
        safeRemove(ports.storage, CONSENT_KEY);
        ports.sightings?.start();
        // The page's start precedes what was held, which joins its session.
        if (pageOpen && !opened) openNow();
        const buffered = pending;
        pending = [];
        for (const pendingEvent of buffered) emit(pendingEvent, true);
        if (buffered.length > 0) sendTaken();
        scheduleFlush(FLUSH_INTERVAL_MS);
        if (!readStarted && PUBLIC_KEY_PATTERN.test(config.key)) {
          readStarted = true;
          void readDestinations();
        }
      },
      deny() {
        if (!initialized) return;
        consentState = "denied";
        opened = false;
        lastSessionId = undefined;
        pending = [];
        clicks = [];
        declared = undefined;
        readStarted = false;
        readGeneration += 1;
        safeRemove(ports.storage, DESTINATIONS_KEY);
        lastDeclaredName = undefined;
        ports.sightings?.stop();
        held.clear();
        safeSet(ports.storage, CONSENT_KEY, "denied");
        safeRemove(ports.storage, SESSION_KEY);
        safeRemove(ports.storage, ACTIVITY_KEY);
        safeRemove(ports.storage, QUEUE_KEY);
        if (flushTimer !== undefined) clearTimeout(flushTimer);
        flushTimer = undefined;
      },
      state() {
        return consentState;
      },
    },
    step(name, context, options) {
      capture({
        kind: "step",
        name,
        ...(context === undefined ? {} : { context }),
        ...(options === undefined ? {} : { options }),
      });
    },
    conversion(name, options) {
      capture({ kind: "conversion", name, options });
    },
    customEvent(name, options) {
      capture({
        kind: "custom_event",
        name,
        ...(options === undefined ? {} : { options }),
      });
    },
  };

  return {
    engine,
    flush,
    captureError(message) {
      if (
        !initialized ||
        consentState !== "granted" ||
        lastDeclaredName === undefined
      ) {
        return;
      }
      const now = ports.clock.now();
      const session = sessionFor(now);
      if (session.started) persistEvent(sessionStart(now, session.id));
      persistEvent({
        ...baseEvent(now, session.id),
        kind: "error",
        name: "capture_error",
        message: truncateUtf8(message, MAX_ERROR_MESSAGE_BYTES),
        stepName: lastDeclaredName,
      });
    },
    open() {
      if (!initialized) return;
      pageOpen = true;
      if (consentState === "granted" && !opened) openNow();
    },
    pageRestored() {
      opened = false;
      if (pageOpen && consentState === "granted") openNow();
    },
    drops() {
      const queue = readQueue(ports.storage);
      return (["queue_overflow", "server_rejected", "invalid_event"] as const)
        .map((reason) => ({ reason, count: queue.drops[reason] ?? 0 }))
        .filter((drop) => drop.count > 0);
    },
    visit() {
      return consentState === "granted" ? (lastSessionId ?? null) : null;
    },
    circuitState() {
      return circuit;
    },
    linkClick(href) {
      if (!initialized || consentState === "denied") return;
      if (declared === undefined) {
        if (pending.length + clicks.length < PRE_CONSENT_CAP) {
          clicks.push({ href, at: ports.clock.now() });
        }
        return;
      }
      matchClick(href, ports.clock.now(), false);
    },
    watchingLinks() {
      return (
        ports.destinations !== undefined &&
        destinationsEndpoint(config.endpoint) !== null &&
        consentState !== "denied" &&
        (declared === undefined || declared.length > 0)
      );
    },
  };
}
