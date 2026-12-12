import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import ts from "typescript";

const packageDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceDirectory = path.resolve(packageDirectory, "../..");
const distributionDirectory = path.join(packageDirectory, "dist");
const IIFE_BUDGET_BYTES = 12 * 1024;

function withoutImports(source) {
  return source.replace(/^import\s+[\s\S]*?;\n/gm, "");
}

function withoutExports(source) {
  return source
    .replace(/^export default TraceLog;\n?$/m, "")
    .replace(/\bexport\s+(?=(?:const|function|class)\b)/g, "");
}

/**
 * Each source is an already-emitted file carrying its own `sourceMappingURL`,
 * and the bundle is their concatenation: the maps are not published, and would
 * not describe this file if they were. Left in, the last one wins and every
 * consumer's devtools asks the CDN for a key that was never uploaded.
 */
function withoutSourceMaps(source) {
  return source.replace(/^\/\/# sourceMappingURL=.*$\n?/gm, "");
}

/**
 * The bundle carries no comments: they document the source, which is
 * published beside it, and weigh a quarter of the gzipped runtime. The
 * printer reprints the same program and changes no code.
 */
function withoutComments(source) {
  return ts
    .createPrinter({ removeComments: true })
    .printFile(
      ts.createSourceFile(
        "tracelog.js",
        source,
        ts.ScriptTarget.Latest,
        false,
        ts.ScriptKind.JS,
      ),
    );
}

const contractPath = path.join(
  workspaceDirectory,
  "packages/event-contract/dist/index.js",
);
/**
 * Every module a package emitted, never a hand-written list: a module left out
 * is not a build failure, it is an identifier the bundle references and never
 * defines — a `ReferenceError` on the customer's page, and only at the call
 * that reaches it. `index.js` goes last because it is the entry every other
 * module is imported by; the rest are ordered by name, which is enough while
 * no module reads another at module scope.
 */
async function emittedModules(directory) {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".js") && !name.startsWith("tracelog."))
    .sort((left, right) =>
      left === "index.js"
        ? 1
        : right === "index.js"
          ? -1
          : left.localeCompare(right),
    );
  const sources = await Promise.all(
    names.map((name) => readFile(path.join(directory, name), "utf8")),
  );
  return sources.join("\n");
}

const [coreSource, webSource, contract] = await Promise.all([
  emittedModules(path.join(workspaceDirectory, "packages/capture-core/dist")),
  emittedModules(distributionDirectory),
  import(pathToFileURL(contractPath).href),
]);

/**
 * Every value the core and the web shell import from the contract, inlined by
 * name: the import line is stripped below, so a constant missing here is a
 * ReferenceError on the customer's page, not a build failure. The bundle
 * inlines the constants and never the schemas, because zod is not part of the
 * runtime a visitor loads — the tag sighting's patterns travel as source
 * strings, and the matcher builds its own `RegExp` from them.
 */
const constants = [
  `const EVENT_ENVELOPE_VERSION = ${JSON.stringify(contract.EVENT_ENVELOPE_VERSION)};`,
  `const MAX_BATCH_BYTES = ${JSON.stringify(contract.MAX_BATCH_BYTES)};`,
  `const MAX_BATCH_EVENTS = ${JSON.stringify(contract.MAX_BATCH_EVENTS)};`,
  `const MAX_CONTEXT_BYTES = ${JSON.stringify(contract.MAX_CONTEXT_BYTES)};`,
  `const MAX_ERROR_MESSAGE_BYTES = ${JSON.stringify(contract.MAX_ERROR_MESSAGE_BYTES)};`,
  `const MAX_ITEMS = ${JSON.stringify(contract.MAX_ITEMS)};`,
  `const MAX_ITEMS_BYTES = ${JSON.stringify(contract.MAX_ITEMS_BYTES)};`,
  `const MAX_ITEM_TEXT_LENGTH = ${JSON.stringify(contract.MAX_ITEM_TEXT_LENGTH)};`,
  `const MAX_TAG_SIGHTINGS = ${JSON.stringify(contract.MAX_TAG_SIGHTINGS)};`,
  `const TAG_SIGHTINGS_CONTEXT_KEY = ${JSON.stringify(contract.TAG_SIGHTINGS_CONTEXT_KEY)};`,
  `const TAG_ID_PATTERNS = ${JSON.stringify(contract.TAG_ID_PATTERNS)};`,
  `const TAG_EVENT_PATTERN = ${JSON.stringify(contract.TAG_EVENT_PATTERN)};`,
  `const tagSightingKinds = ${JSON.stringify(contract.tagSightingKinds)};`,
].join("\n");
const runtime = withoutComments(
  [constants, coreSource, webSource]
    .map((source) =>
      withoutExports(withoutImports(withoutSourceMaps(source))).trim(),
    )
    .join("\n"),
).trim();

/**
 * The published surface, written by hand because the bundle inlines its
 * workspace dependencies: a consumer resolves no @tracelog/* package.
 */
const types = `export type ConsentState = "unknown" | "granted" | "denied";

export interface InitOptions {
  key: string;
  endpoint?: string;
  /** Declared by a platform artifact for its platform's test order. */
  mode?: "verification";
  /** Your own rewrite of the three texts the runtime reads by itself; what it returns is sent in the text's place. */
  sanitize?: (value: string, field: SanitizedField) => string;
}

/** Which of the three texts \`sanitize\` was handed. */
export type SanitizedField = "landingPage" | "referrer" | "error";

export interface Item {
  id: string;
  name: string;
  category?: string;
  quantity: number;
  /** The price of one unit; on a conversion, in its currency. */
  price?: number;
}

export interface StepOptions {
  items?: Item[];
  /** The outcome's stable identifier, the value its conversion will carry, from the step where the site first knows it. */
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
  /** Whether the site's records hold no earlier conversion of this kind by the same person. */
  first?: boolean;
}

declare const TraceLog: {
  init(options: InitOptions): void;
  consent: { grant(): void; deny(): void; state(): ConsentState };
  step(name: string, context?: object, options?: StepOptions): void;
  conversion(name: string, options: ConversionOptions): void;
  /** A custom event the tracking plan declares, by code; one declared by link needs no call. */
  customEvent(name: string, options?: CustomEventOptions): void;
  /** The id of the session this page load's visit last opened; null when there is none. */
  visit(): string | null;
};

export default TraceLog;
`;

const esm = `${runtime}\nexport default TraceLog;\n`;
const iife = `(function (global) {\n${runtime}\nglobal.TraceLog = TraceLog;\n})(globalThis);\n`;
const compressedBytes = gzipSync(iife).byteLength;

if (compressedBytes > IIFE_BUDGET_BYTES) {
  throw new Error(
    `capture-web IIFE is ${compressedBytes} bytes gzipped; budget is ${IIFE_BUDGET_BYTES}`,
  );
}

await Promise.all([
  writeFile(path.join(distributionDirectory, "tracelog.d.ts"), types),
  writeFile(path.join(distributionDirectory, "tracelog.esm.js"), esm),
  writeFile(path.join(distributionDirectory, "tracelog.iife.js"), iife),
  writeFile(
    path.join(distributionDirectory, "tracelog.iife.size.json"),
    `${JSON.stringify({ budget: IIFE_BUDGET_BYTES, gzip: compressedBytes })}\n`,
  ),
]);
