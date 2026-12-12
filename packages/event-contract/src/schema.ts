import { z } from "zod";

import {
  EVENT_ENVELOPE_VERSION,
  FUTURE_TOLERANCE_MS,
  LATE_AFTER_MS,
  MAX_BATCH_BYTES,
  MAX_BATCH_EVENTS,
  MAX_CONTEXT_BYTES,
  MAX_ERROR_MESSAGE_BYTES,
  MAX_ITEM_TEXT_LENGTH,
  MAX_ITEMS,
  MAX_ITEMS_BYTES,
  MAX_TAG_SIGHTINGS,
  TAG_EVENT_PATTERN,
  TAG_ID_PATTERNS,
  tagSightingKinds,
  type TagSightingKind,
} from "./limits.js";

const textEncoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).byteLength;
}

function serializedByteLength(value: unknown): number | undefined {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? undefined : utf8ByteLength(serialized);
  } catch {
    return undefined;
  }
}

export const eventIdSchema = z.uuidv7();
export const sessionIdSchema = z.uuidv7();
export const eventNameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
export const occurredAtSchema = z.iso.datetime({ precision: 3 });
export const eventModeSchema = z.literal("verification");
export const contextSchema = z
  .record(z.string(), z.json())
  .refine(
    (context) =>
      (serializedByteLength(context) ?? Number.POSITIVE_INFINITY) <=
      MAX_CONTEXT_BYTES,
    { message: `context must serialize to at most ${MAX_CONTEXT_BYTES} bytes` },
  );

const commonEventFields = {
  eventId: eventIdSchema,
  sessionId: sessionIdSchema,
  name: eventNameSchema,
  occurredAt: occurredAtSchema,
  mode: eventModeSchema.optional(),
  context: contextSchema.optional(),
};

export const utmSchema = z.strictObject({
  source: z.string().optional(),
  medium: z.string().optional(),
  campaign: z.string().optional(),
  term: z.string().optional(),
  content: z.string().optional(),
});

export const deviceSchema = z.enum(["desktop", "mobile", "tablet"]);

export const sessionStartEventSchema = z.strictObject({
  ...commonEventFields,
  kind: z.literal("session_start"),
  referrer: z.string().optional(),
  utm: utmSchema,
  landingPage: z.string(),
  device: deviceSchema,
  /**
   * Present when the runtime opened the session because a page loaded with
   * consent granted; absent when it opened on the first step, conversion or
   * error. Read from 2.2.0; no runtime writes it before 2.3.0.
   */
  opening: z.literal("page").optional(),
});

const itemTextSchema = z.string().min(1).max(MAX_ITEM_TEXT_LENGTH);
export const itemSchema = z.strictObject({
  id: itemTextSchema,
  name: itemTextSchema,
  category: itemTextSchema.optional(),
  quantity: z.number().int().positive(),
  /** The price of one unit; on a conversion, in its currency. */
  price: z.number().nonnegative().optional(),
});
export const itemsSchema = z
  .array(itemSchema)
  .min(1)
  .max(MAX_ITEMS)
  .refine(
    (items) =>
      (serializedByteLength(items) ?? Number.POSITIVE_INFINITY) <=
      MAX_ITEMS_BYTES,
    { message: `items must serialize to at most ${MAX_ITEMS_BYTES} bytes` },
  );
/** A calendar day, leap years included. */
export const scheduledForSchema = z.iso.date();

/**
 * A malformed new field is read as absent and its event stands: a broken
 * line must never lose an order ([spec/data.md] § Validation).
 */
const dropped = <T extends z.ZodType>(schema: T) =>
  schema.optional().catch(undefined);

/**
 * From 2.7.0 on a conversion, and from 2.8.0 on a step: the id of the visit
 * the site's own page held, which the site's backend passes back with what it
 * sends. The runtime never writes it.
 */
export const visitIdSchema = z.string().min(1).max(64);

/**
 * The business outcome's stable identifier — an order, a lead id, a booking
 * reference, an account. Required on a conversion; from 2.8.0 a step may carry
 * the same value, so the outcome is named from the step the site first knows
 * it ([spec/capture.md] § The conversion path).
 */
export const identifierSchema = z.string().min(1).max(256);

/**
 * From 2.8.0, on a step, and from 2.10.0 on a custom event: the value of the
 * one attribute the tracking plan declares for the path — `pro`, `shopify` —
 * never its name, which the plan holds.
 */
export const attributeSchema = z.string().min(1).max(64);

export const stepEventSchema = z.strictObject({
  ...commonEventFields,
  kind: z.literal("step"),
  items: dropped(itemsSchema),
  identifier: dropped(identifierSchema),
  attribute: dropped(attributeSchema),
  visitId: dropped(visitIdSchema),
});

/**
 * From 2.10.0, a custom event the project declares ([spec/capture.md] § The
 * custom event): the browser alone sends it, with the declared event's `name`,
 * the optional `attribute` (the matched link destination's label, or the one
 * detail a call gives) and, in `context`, the tag sighting a conversion
 * carries. It carries no identifier, value, item or visit, and it does not
 * reuse `step`, which would lose the sighting.
 */
export const customEventSchema = z.strictObject({
  ...commonEventFields,
  kind: z.literal("custom_event"),
  attribute: dropped(attributeSchema),
});

export const currencySchema = z.string().regex(/^[A-Z]{3}$/);

export const conversionEventSchema = z.strictObject({
  ...commonEventFields,
  kind: z.literal("conversion"),
  identifier: identifierSchema,
  value: z.number().nonnegative().optional(),
  currency: currencySchema.optional(),
  items: dropped(itemsSchema),
  scheduledFor: dropped(scheduledForSchema),
  recurring: dropped(z.boolean()),
  first: dropped(z.boolean()),
  visitId: dropped(visitIdSchema),
});

export const errorMessageSchema = z
  .string()
  .refine((message) => utf8ByteLength(message) <= MAX_ERROR_MESSAGE_BYTES, {
    message: `message must be at most ${MAX_ERROR_MESSAGE_BYTES} bytes`,
  });

export const errorEventSchema = z.strictObject({
  ...commonEventFields,
  kind: z.literal("error"),
  message: errorMessageSchema,
  stepName: eventNameSchema,
});

export const eventSchema = z.discriminatedUnion("kind", [
  sessionStartEventSchema,
  stepEventSchema,
  conversionEventSchema,
  customEventSchema,
  errorEventSchema,
]);

export const eventBatchSchema = z.strictObject({
  v: z.literal(EVENT_ENVELOPE_VERSION),
  events: z.array(eventSchema).max(MAX_BATCH_EVENTS),
});

export const validationClassSchema = z.enum([
  "unknown_version",
  "invalid_schema",
  "too_large",
  "future_time",
  "late",
]);

/**
 * `expired` is ingestion's, never `validateEventBatch`'s: an event whose day
 * has left the platform's raw hot window is refused alone, the rest of its
 * batch stored, because its evidence would not outlive the hour
 * ([spec/data.md] § Validation). The window is the platform's to set, so the
 * contract names the class and holds no age.
 */
export const rejectionClassSchema = z.enum([
  "unknown_version",
  "invalid_schema",
  "too_large",
  "future_time",
  "expired",
]);

const tagId = (kind: TagSightingKind) =>
  z.string().regex(new RegExp(TAG_ID_PATTERNS[kind]));
/**
 * From 2.5.0, read on a Meta or Google Ads sighting ([spec/capture.md]
 * § Tag sightings): true when every request the window folded into it carried
 * its platform's deduplication key — Meta's `eid`, Google Ads' `oid` or its
 * encoded `eoid` — with a non-empty value, false when one did not. Absent is unknown, never false. A
 * GA4 sighting carries none.
 */
const keyed = z.boolean().exactOptional();
export const tagSightingSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ga4"), id: tagId("ga4"), event: z.null() }),
  z.strictObject({
    kind: z.literal("meta"),
    id: tagId("meta"),
    event: z.string().regex(new RegExp(TAG_EVENT_PATTERN)).nullable(),
    keyed,
  }),
  z.strictObject({
    kind: z.literal("google_ads"),
    id: tagId("google_ads"),
    event: z.null(),
    keyed,
  }),
]);
export const tagSightingReportSchema = z.strictObject({
  /** False when the conversion left before its window closed, or more was sighted than fits. */
  complete: z.boolean(),
  sightings: z.array(tagSightingSchema).max(MAX_TAG_SIGHTINGS),
  /**
   * From 1.2.0, in every report whose window rules out a form the runtime
   * did not see: each kind the page requested inside the window whose tag
   * the runtime could not read, once. A report without it could not tell.
   */
  unread: z
    .array(z.enum(tagSightingKinds))
    .max(tagSightingKinds.length)
    .refine((kinds) => new Set(kinds).size === kinds.length, {
      message: "each kind at most once",
    })
    .optional(),
});
export type TagSighting = z.infer<typeof tagSightingSchema>;
export type TagSightingReport = z.infer<typeof tagSightingReportSchema>;

export type EventId = z.infer<typeof eventIdSchema>;
export type SessionId = z.infer<typeof sessionIdSchema>;
export type EventName = z.infer<typeof eventNameSchema>;
export type EventMode = z.infer<typeof eventModeSchema>;
export type EventContext = z.infer<typeof contextSchema>;
export type Utm = z.infer<typeof utmSchema>;
export type Item = z.infer<typeof itemSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type SessionStartEvent = z.infer<typeof sessionStartEventSchema>;
export type StepEvent = z.infer<typeof stepEventSchema>;
export type ConversionEvent = z.infer<typeof conversionEventSchema>;
export type CustomEventEvent = z.infer<typeof customEventSchema>;
export type ErrorEvent = z.infer<typeof errorEventSchema>;
export type Event = z.infer<typeof eventSchema>;
export type EventBatch = z.infer<typeof eventBatchSchema>;
export type ValidationClass = z.infer<typeof validationClassSchema>;
export type RejectionClass = z.infer<typeof rejectionClassSchema>;

export interface LateEventFlag {
  classification: "late";
  eventId: EventId;
}

export type EventBatchValidationResult =
  | {
      accepted: true;
      batch: EventBatch;
      flags: readonly LateEventFlag[];
    }
  | {
      accepted: false;
      classification: RejectionClass;
    };

function hasUnknownNumericVersion(input: unknown): boolean {
  return (
    typeof input === "object" &&
    input !== null &&
    "v" in input &&
    typeof input.v === "number" &&
    input.v !== EVENT_ENVELOPE_VERSION
  );
}

export function validateEventBatch(
  input: unknown,
  clock: { now(): Date },
): EventBatchValidationResult {
  const bodyBytes = serializedByteLength(input);
  if (bodyBytes !== undefined && bodyBytes > MAX_BATCH_BYTES) {
    return { accepted: false, classification: "too_large" };
  }

  if (hasUnknownNumericVersion(input)) {
    return { accepted: false, classification: "unknown_version" };
  }

  const parsed = eventBatchSchema.safeParse(input);
  if (!parsed.success) {
    return { accepted: false, classification: "invalid_schema" };
  }

  const now = clock.now().getTime();
  const flags: LateEventFlag[] = [];

  for (const event of parsed.data.events) {
    const occurredAt = new Date(event.occurredAt).getTime();
    if (occurredAt > now + FUTURE_TOLERANCE_MS) {
      return { accepted: false, classification: "future_time" };
    }

    if (occurredAt < now - LATE_AFTER_MS) {
      flags.push({ classification: "late", eventId: event.eventId });
    }
  }

  return { accepted: true, batch: parsed.data, flags };
}
