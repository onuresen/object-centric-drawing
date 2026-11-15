# Coverage Gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a person tag each PDF page with a drawing kind, then show a per-category coverage matrix that exposes objects missing from a kind, with blank cells opening Find places on pages of that kind.

**Architecture:** Two new pure modules (`page-kinds.mjs`, `coverage.mjs`) hold all rules and are unit-tested with `node:test`. `sidecar.mjs` moves to `objdraw-project-v7` with a top-level `pageKinds` array. Page kinds join history snapshots and the unsaved-changes signature. `app.js` adds a Tag pages mode to the Drawing Set Map, a thumbnail menu, and a Coverage dialog; it only calls the pure modules.

**Tech Stack:** Plain ES modules in the browser, no build step. Node 26 `node --test` for tests. PDF.js 6.3.289 (vendored). Static `serve.py` on port 8765.

**Spec:** `docs/superpowers/specs/2026-11-15-coverage-gaps-design.md`

## Global Constraints

- New project files use `objdraw-project-v7`. Every older format stays importable and migrates in memory.
- Page kind keys, labels and codes, in this order: `plan` Plan PL, `elevation` Elevation EL, `section` Section SE, `detail` Detail DT, `schedule` Schedule SC, `legend` Legend LG, `other` Other OT.
- One kind per page at most. Untagged pages have no entry. No custom kinds.
- Coverage is view-only: it never writes project data, never enters history, never changes the saved baseline, never infers identity or kinds.
- Find places from a blank cell only suggests. Every link is still one explicit click.
- The Revit add-in (`revit-addin/`) is not changed. It keeps writing `objdraw-project-v6`, which migrates.
- No hardcoded hex colours. Use existing CSS variables (`--ink`, `--ink-soft`, `--line`, `--white`, `--paper`, `--accent`, `--accent2`, `--mark`, `--selection`).
- The only browser storage is `objdraw-display` viewer preferences. `coverageGapsOnly` is added there; nothing else.
- UI names objects with `objectDisplayName()`. No `object-*` or `occurrence-*` IDs in visible text or status messages.
- An open dialog owns Escape.
- Run `npm run check` and `npm test` before every commit. Both must pass.
- Commit on the current branch (`main`). Do not push.
- Every commit message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File map

| File | Responsibility |
|---|---|
| `page-kinds.mjs` (new) | Kind vocabulary, lookups, set/clear over a page list, sort, drop a document's entries. Pure. |
| `coverage.mjs` (new) | `buildCoverage()` — columns, per-category sections, rows, counts, first occurrence per kind, gap flags. Pure. |
| `sidecar.mjs` | v7 format, `pageKinds` validation and sorted cloning, v6→v7 migration, `pageKinds: []` on every older migration. |
| `history.mjs`, `session-state.mjs` | `pageKinds` in snapshots and in the dirty signature. |
| `place-finder.mjs` | Optional `pageFilter(documentId, page)` in `findPlaceCandidates`. |
| `display-filter.mjs` | `coverageGapsOnly` viewer preference. |
| `object-evidence-package.mjs` | Producer format v7, accept v7. |
| `app.js`, `index.html`, `styles.css` | State wiring, Tag pages mode, kind badges, thumbnail menu, Coverage dialog. |
| `tests/page-kinds.test.mjs`, `tests/coverage.test.mjs` (new) | Unit tests for the pure modules. |
| `tests/sidecar.test.mjs`, `tests/relation-model.test.mjs`, `tests/revit-addin.test.mjs`, `tests/object-evidence-package.test.mjs`, `tests/place-finder.test.mjs`, `tests/display-filter.test.mjs`, `tests/history.test.mjs` | Updated or extended. |
| `DATA-MODEL.md`, `DECISIONS.md`, `AGENTS.md`, `README.md` | Docs. |

---

### Task 1: Page kinds module

**Files:**
- Create: `page-kinds.mjs`
- Test: `tests/page-kinds.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `PAGE_KINDS: ReadonlyArray<{ key: string, label: string, code: string }>`
  - `isPageKind(key: unknown): boolean`
  - `pageKindInfo(key: string): { key, label, code } | null`
  - `pageKindKey(documentId: string, page: number): string` → `"document-001:3"`
  - `pageKindMap(pageKinds): Map<string, string>` keyed by `pageKindKey`
  - `pageKindOf(pageKinds, documentId, page): string | null`
  - `sortPageKinds(pageKinds, documents): Array<{ documentId, page, kind }>` (new objects, document order then page)
  - `setPageKinds(pageKinds, documents, documentId, pages: number[], kind: string | null): { pageKinds, changed: number }` (`kind === null` clears)
  - `dropDocumentPageKinds(pageKinds, documentId): Array`
  - `pageRange(from: number, to: number): number[]` (inclusive, either order)

- [ ] **Step 1: Write the failing test**

Create `tests/page-kinds.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import {
  PAGE_KINDS,
  dropDocumentPageKinds,
  isPageKind,
  pageKindInfo,
  pageKindOf,
  pageRange,
  setPageKinds,
  sortPageKinds,
} from "../page-kinds.mjs";

const documents = [{ id: "document-001", pageCount: 10 }, { id: "document-002", pageCount: 4 }];

test("the vocabulary is fixed and ordered", () => {
  assert.deepEqual(PAGE_KINDS.map((kind) => kind.key), ["plan", "elevation", "section", "detail", "schedule", "legend", "other"]);
  assert.deepEqual(PAGE_KINDS.map((kind) => kind.code), ["PL", "EL", "SE", "DT", "SC", "LG", "OT"]);
  assert.equal(pageKindInfo("schedule").label, "Schedule");
  assert.equal(pageKindInfo("ceiling"), null);
  assert.equal(isPageKind("plan"), true);
  assert.equal(isPageKind("untagged"), false);
  assert.equal(isPageKind(undefined), false);
});

test("a range is inclusive in either direction", () => {
  assert.deepEqual(pageRange(3, 5), [3, 4, 5]);
  assert.deepEqual(pageRange(5, 3), [3, 4, 5]);
  assert.deepEqual(pageRange(2, 2), [2]);
});

test("setting kinds over pages adds, replaces, and counts only real changes", () => {
  let result = setPageKinds([], documents, "document-001", [1, 2, 3], "plan");
  assert.equal(result.changed, 3);
  assert.equal(pageKindOf(result.pageKinds, "document-001", 2), "plan");

  result = setPageKinds(result.pageKinds, documents, "document-001", [3, 4], "schedule");
  assert.equal(result.changed, 2);
  assert.equal(pageKindOf(result.pageKinds, "document-001", 3), "schedule");
  assert.equal(pageKindOf(result.pageKinds, "document-001", 1), "plan");

  const same = setPageKinds(result.pageKinds, documents, "document-001", [1, 2], "plan");
  assert.equal(same.changed, 0);
  assert.equal(same.pageKinds, result.pageKinds, "a no-op returns the same array");
});

test("clearing removes entries and untagged pages have no entry", () => {
  const tagged = setPageKinds([], documents, "document-001", [1, 2], "plan").pageKinds;
  const cleared = setPageKinds(tagged, documents, "document-001", [2, 7], null);
  assert.equal(cleared.changed, 1);
  assert.deepEqual(cleared.pageKinds, [{ documentId: "document-001", page: 1, kind: "plan" }]);
  assert.equal(pageKindOf(cleared.pageKinds, "document-001", 2), null);
});

test("setting rejects unknown kinds, unknown documents and out-of-range pages", () => {
  assert.throws(() => setPageKinds([], documents, "document-001", [1], "ceiling"), /Unknown page kind/);
  assert.throws(() => setPageKinds([], documents, "document-009", [1], "plan"), /Unknown document/);
  assert.throws(() => setPageKinds([], documents, "document-002", [5], "plan"), /outside/);
});

test("entries sort by document order then page", () => {
  const sorted = sortPageKinds([
    { documentId: "document-002", page: 1, kind: "detail" },
    { documentId: "document-001", page: 9, kind: "plan" },
    { documentId: "document-001", page: 2, kind: "plan" },
  ], documents);
  assert.deepEqual(sorted.map((entry) => `${entry.documentId}:${entry.page}`), ["document-001:2", "document-001:9", "document-002:1"]);
});

test("dropping a document removes only its entries", () => {
  const pageKinds = [
    { documentId: "document-001", page: 1, kind: "plan" },
    { documentId: "document-002", page: 1, kind: "detail" },
  ];
  assert.deepEqual(dropDocumentPageKinds(pageKinds, "document-002"), [pageKinds[0]]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/page-kinds.test.mjs`
Expected: FAIL — `Cannot find module '.../page-kinds.mjs'`.

- [ ] **Step 3: Write the implementation**

Create `page-kinds.mjs`:

```js
// The kind of drawing each PDF page is. A person sets it; nothing is guessed.
// Untagged pages have no entry.

export const PAGE_KINDS = Object.freeze([
  Object.freeze({ key: "plan", label: "Plan", code: "PL" }),
  Object.freeze({ key: "elevation", label: "Elevation", code: "EL" }),
  Object.freeze({ key: "section", label: "Section", code: "SE" }),
  Object.freeze({ key: "detail", label: "Detail", code: "DT" }),
  Object.freeze({ key: "schedule", label: "Schedule", code: "SC" }),
  Object.freeze({ key: "legend", label: "Legend", code: "LG" }),
  Object.freeze({ key: "other", label: "Other", code: "OT" }),
]);

const KIND_INDEX = new Map(PAGE_KINDS.map((kind, index) => [kind.key, index]));

export function isPageKind(key) {
  return typeof key === "string" && KIND_INDEX.has(key);
}

export function pageKindInfo(key) {
  return isPageKind(key) ? PAGE_KINDS[KIND_INDEX.get(key)] : null;
}

export function pageKindKey(documentId, page) {
  return `${documentId}:${page}`;
}

export function pageKindMap(pageKinds) {
  return new Map(pageKinds.map((entry) => [pageKindKey(entry.documentId, entry.page), entry.kind]));
}

export function pageKindOf(pageKinds, documentId, page) {
  return pageKinds.find((entry) => entry.documentId === documentId && entry.page === page)?.kind ?? null;
}

export function sortPageKinds(pageKinds, documents) {
  const order = new Map(documents.map((document, index) => [document.id, index]));
  return pageKinds
    .map((entry) => ({ documentId: entry.documentId, page: entry.page, kind: entry.kind }))
    .sort((a, b) => (order.get(a.documentId) ?? Infinity) - (order.get(b.documentId) ?? Infinity) || a.page - b.page);
}

export function pageRange(from, to) {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

// kind === null clears. Returns the same array when nothing changes, so callers can skip history.
export function setPageKinds(pageKinds, documents, documentId, pages, kind) {
  if (kind !== null && !isPageKind(kind)) {
    throw new Error(`Unknown page kind: ${kind}.`);
  }
  const document = documents.find((item) => item.id === documentId);
  if (!document) {
    throw new Error(`Unknown document: ${documentId}.`);
  }
  for (const page of pages) {
    if (!Number.isSafeInteger(page) || page < 1 || page > document.pageCount) {
      throw new Error(`Page ${page} is outside ${documentId}.`);
    }
  }
  const byKey = pageKindMap(pageKinds);
  let changed = 0;
  for (const page of new Set(pages)) {
    const key = pageKindKey(documentId, page);
    const current = byKey.get(key) ?? null;
    if (current === kind) {
      continue;
    }
    changed += 1;
    if (kind === null) {
      byKey.delete(key);
    } else {
      byKey.set(key, kind);
    }
  }
  if (changed === 0) {
    return { pageKinds, changed };
  }
  const next = [...byKey].map(([key, value]) => {
    const separator = key.lastIndexOf(":");
    return { documentId: key.slice(0, separator), page: Number(key.slice(separator + 1)), kind: value };
  });
  return { pageKinds: sortPageKinds(next, documents), changed };
}

export function dropDocumentPageKinds(pageKinds, documentId) {
  return pageKinds.filter((entry) => entry.documentId !== documentId);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/page-kinds.test.mjs`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add page-kinds.mjs tests/page-kinds.test.mjs
git commit -m "Add page kinds vocabulary and pure set/clear rules" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Coverage module

**Files:**
- Create: `coverage.mjs`
- Test: `tests/coverage.test.mjs`

**Interfaces:**
- Consumes: `PAGE_KINDS`, `pageKindMap`, `pageKindKey` from `page-kinds.mjs`; `OBJECT_CATEGORIES` from `category-catalog.mjs`; `compareObjects` from `display-filter.mjs`.
- Produces:
  - `UNTAGGED = "untagged"`
  - `buildCoverage({ objects, occurrences, pageKinds, documents })` returns:

```js
{
  kinds: string[],          // used kind keys, vocabulary order
  columns: string[],        // kinds, plus UNTAGGED last when hasUntagged
  hasUntagged: boolean,
  sections: [{
    category: string,
    objectCount: number,
    gapCount: number,
    columnTotals: { [column]: number },   // objects with ≥1 place in that column
    rows: [{
      objectId: string,
      counts: { [column]: number },        // 0 for blank
      firstOccurrenceIds: { [column]: string | null },
      hasGap: boolean,
    }],
  }],
}
```

- [ ] **Step 1: Write the failing test**

Create `tests/coverage.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { UNTAGGED, buildCoverage } from "../coverage.mjs";

const documents = [{ id: "document-001", pageCount: 9 }, { id: "document-002", pageCount: 3 }];
const objects = [
  { id: "object-001", category: "doors", label: "D-10" },
  { id: "object-002", category: "doors", label: "D-9" },
  { id: "object-003", category: "windows", label: "W1" },
  { id: "object-004", category: "doors", label: "D-11" },
];
const pageKinds = [
  { documentId: "document-001", page: 1, kind: "plan" },
  { documentId: "document-001", page: 5, kind: "schedule" },
  { documentId: "document-002", page: 1, kind: "plan" },
];
const mark = (id, objectId, documentId, page) => ({ id, objectId, documentId, page, bounds: { x: 0, y: 0, width: 0.1, height: 0.1 } });
const occurrences = [
  mark("occurrence-005", "object-001", "document-002", 1),
  mark("occurrence-001", "object-001", "document-001", 1),
  mark("occurrence-002", "object-001", "document-001", 5),
  mark("occurrence-003", "object-002", "document-001", 1),
  mark("occurrence-004", "object-003", "document-001", 1),
  mark("occurrence-006", null, "document-001", 5),
];

test("columns are the used kinds in vocabulary order", () => {
  const coverage = buildCoverage({ objects, occurrences, pageKinds, documents });
  assert.deepEqual(coverage.kinds, ["plan", "schedule"]);
  assert.deepEqual(coverage.columns, ["plan", "schedule"]);
  assert.equal(coverage.hasUntagged, false);
});

test("sections follow catalogue order and rows natural label order", () => {
  const coverage = buildCoverage({ objects, occurrences, pageKinds, documents });
  assert.deepEqual(coverage.sections.map((section) => section.category), ["doors", "windows"]);
  assert.deepEqual(coverage.sections[0].rows.map((row) => row.objectId), ["object-002", "object-001", "object-004"]);
});

test("counts, totals and gaps", () => {
  const doors = buildCoverage({ objects, occurrences, pageKinds, documents }).sections[0];
  const byId = Object.fromEntries(doors.rows.map((row) => [row.objectId, row]));
  assert.deepEqual(byId["object-001"].counts, { plan: 2, schedule: 1 });
  assert.equal(byId["object-001"].hasGap, false);
  assert.deepEqual(byId["object-002"].counts, { plan: 1, schedule: 0 });
  assert.equal(byId["object-002"].hasGap, true);
  assert.deepEqual(byId["object-004"].counts, { plan: 0, schedule: 0 }, "no marks: every cell blank");
  assert.equal(byId["object-004"].hasGap, true);
  assert.deepEqual(doors.columnTotals, { plan: 2, schedule: 1 });
  assert.equal(doors.objectCount, 3);
  assert.equal(doors.gapCount, 2);
});

test("the first occurrence of a kind follows document order, then page, then ID", () => {
  const doors = buildCoverage({ objects, occurrences, pageKinds, documents }).sections[0];
  const row = doors.rows.find((item) => item.objectId === "object-001");
  assert.equal(row.firstOccurrenceIds.plan, "occurrence-001");
  assert.equal(row.firstOccurrenceIds.schedule, "occurrence-002");
  const other = doors.rows.find((item) => item.objectId === "object-002");
  assert.equal(other.firstOccurrenceIds.schedule, null);
});

test("unlinked marks are ignored", () => {
  const coverage = buildCoverage({ objects, occurrences, pageKinds, documents });
  const total = coverage.sections.flatMap((section) => section.rows).reduce((sum, row) => sum + row.counts.schedule, 0);
  assert.equal(total, 1);
});

test("an Untagged column appears last and is never a gap", () => {
  const extra = [...occurrences, mark("occurrence-007", "object-003", "document-001", 8)];
  const coverage = buildCoverage({ objects, occurrences: extra, pageKinds, documents });
  assert.equal(coverage.hasUntagged, true);
  assert.deepEqual(coverage.columns, ["plan", "schedule", UNTAGGED]);
  const doors = coverage.sections[0];
  const door = doors.rows.find((row) => row.objectId === "object-001");
  assert.equal(door.counts[UNTAGGED], 0);
  assert.equal(door.hasGap, false, "a blank Untagged cell is not a gap");
  const windows = coverage.sections[1];
  assert.equal(windows.rows[0].counts[UNTAGGED], 1);
  assert.equal(windows.columnTotals[UNTAGGED], 1);
});

test("no page kinds: no kind columns, no gaps, Untagged shows the work left", () => {
  const coverage = buildCoverage({ objects, occurrences, pageKinds: [], documents });
  assert.deepEqual(coverage.kinds, []);
  assert.deepEqual(coverage.columns, [UNTAGGED]);
  assert.ok(coverage.sections.every((section) => section.gapCount === 0));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/coverage.test.mjs`
Expected: FAIL — `Cannot find module '.../coverage.mjs'`.

- [ ] **Step 3: Write the implementation**

Create `coverage.mjs`:

```js
import { OBJECT_CATEGORIES } from "./category-catalog.mjs";
import { compareObjects } from "./display-filter.mjs";
import { PAGE_KINDS, pageKindKey, pageKindMap } from "./page-kinds.mjs";

// Which kinds of drawing each object appears on. A view: it reads the project and changes nothing.
// A blank kind cell is a gap. The Untagged column only shows tagging work left; it is never a gap.

export const UNTAGGED = "untagged";

const CATEGORY_ORDER = new Map(OBJECT_CATEGORIES.map((category, index) => [category.key, index]));

function compareOccurrencePlaces(documentOrder) {
  return (a, b) => (documentOrder.get(a.documentId) ?? Infinity) - (documentOrder.get(b.documentId) ?? Infinity)
    || a.page - b.page
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function buildCoverage({ objects, occurrences, pageKinds, documents }) {
  const kindByPage = pageKindMap(pageKinds);
  const usedKinds = new Set(pageKinds.map((entry) => entry.kind));
  const kinds = PAGE_KINDS.filter((kind) => usedKinds.has(kind.key)).map((kind) => kind.key);
  const documentOrder = new Map(documents.map((document, index) => [document.id, index]));
  const objectIds = new Set(objects.map((object) => object.id));

  const linked = occurrences
    .filter((occurrence) => occurrence.objectId && objectIds.has(occurrence.objectId))
    .sort(compareOccurrencePlaces(documentOrder));

  const places = new Map();
  let hasUntagged = false;
  for (const occurrence of linked) {
    const column = kindByPage.get(pageKindKey(occurrence.documentId, occurrence.page)) ?? UNTAGGED;
    hasUntagged ||= column === UNTAGGED;
    if (!places.has(occurrence.objectId)) {
      places.set(occurrence.objectId, new Map());
    }
    const byColumn = places.get(occurrence.objectId);
    const cell = byColumn.get(column) ?? { count: 0, firstOccurrenceId: occurrence.id };
    cell.count += 1;
    byColumn.set(column, cell);
  }
  const columns = hasUntagged ? [...kinds, UNTAGGED] : kinds;

  const byCategory = new Map();
  for (const object of [...objects].sort(compareObjects)) {
    if (!byCategory.has(object.category)) {
      byCategory.set(object.category, []);
    }
    byCategory.get(object.category).push(object);
  }

  const sections = [...byCategory]
    .sort(([a], [b]) => (CATEGORY_ORDER.get(a) ?? Infinity) - (CATEGORY_ORDER.get(b) ?? Infinity))
    .map(([category, categoryObjects]) => {
      const columnTotals = Object.fromEntries(columns.map((column) => [column, 0]));
      const rows = categoryObjects.map((object) => {
        const byColumn = places.get(object.id) ?? new Map();
        const counts = {};
        const firstOccurrenceIds = {};
        for (const column of columns) {
          const cell = byColumn.get(column);
          counts[column] = cell?.count ?? 0;
          firstOccurrenceIds[column] = cell?.firstOccurrenceId ?? null;
          if (cell) {
            columnTotals[column] += 1;
          }
        }
        return {
          objectId: object.id,
          counts,
          firstOccurrenceIds,
          hasGap: kinds.some((kind) => counts[kind] === 0),
        };
      });
      return {
        category,
        objectCount: rows.length,
        gapCount: rows.filter((row) => row.hasGap).length,
        columnTotals,
        rows,
      };
    });

  return { kinds, columns, hasUntagged, sections };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/coverage.test.mjs`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add coverage.mjs tests/coverage.test.mjs
git commit -m "Add pure coverage matrix builder" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Project format v7

**Files:**
- Modify: `sidecar.mjs` (format constants at lines 12–19; `validateProject` from line 166; its return at ~line 258; every `migrate*` function; `createSidecar`; `validateSidecar`)
- Modify: `object-evidence-package.mjs:93` and `:299`
- Modify: `tests/relation-model.test.mjs:150`, `tests/revit-addin.test.mjs:13-17`, `tests/object-evidence-package.test.mjs:181`
- Test: `tests/sidecar.test.mjs`

**Interfaces:**
- Consumes: `isPageKind`, `pageKindKey`, `sortPageKinds` from `page-kinds.mjs`.
- Produces:
  - `PROJECT_FORMAT === "objdraw-project-v7"`, `PROJECT_V6_FORMAT === "objdraw-project-v6"`
  - `migrateProjectV6(value)`
  - `createSidecar({ ..., pageKinds = [] })`
  - Every validated project has `pageKinds: Array<{ documentId, page, kind }>`, sorted.

- [ ] **Step 1: Write the failing tests**

Add `migrateProjectV6` and `PROJECT_V6_FORMAT` to the import list at the top of `tests/sidecar.test.mjs`, then append:

```js
test("v7 round-trips page kinds, sorted by document order then page", () => {
  const saved = createSidecar({
    documents: [document, secondDocument],
    activeDocumentId: document.id,
    exportedAt: "2026-11-15T00:00:00.000Z",
    objects: [],
    occurrences: [],
    pageKinds: [
      { documentId: secondDocument.id, page: 1, kind: "detail" },
      { documentId: document.id, page: 3, kind: "schedule" },
      { documentId: document.id, page: 1, kind: "plan" },
    ],
  });
  assert.equal(saved.format, "objdraw-project-v7");
  assert.deepEqual(saved.pageKinds.map((entry) => `${entry.documentId}:${entry.page}:${entry.kind}`), [
    "document-001:1:plan",
    "document-001:3:schedule",
    "document-002:1:detail",
  ]);
  assert.deepEqual(validateSidecar(JSON.parse(JSON.stringify(saved))).pageKinds, saved.pageKinds);
});

test("v7 rejects broken page kinds", () => {
  const saved = validProject();
  const entry = { documentId: document.id, page: 1, kind: "plan" };
  for (const [pageKinds, message] of [
    [[{ ...entry, documentId: "document-009" }], /unknown document/],
    [[{ ...entry, page: 5 }], /outside/],
    [[{ ...entry, page: 0 }], /outside/],
    [[{ ...entry, kind: "ceiling" }], /unsupported page kind/],
    [[entry, { ...entry, kind: "detail" }], /more than one kind/],
    [["plan"], /must be an object/],
  ]) {
    assert.throws(() => validateSidecar({ ...saved, pageKinds }), message);
  }
  const { pageKinds: _missing, ...withoutPageKinds } = saved;
  assert.throws(() => validateSidecar(withoutPageKinds), /Page kinds must be an array/);
});

test("v6 projects import as v7 with no page kinds", () => {
  const { pageKinds: _unused, ...v6 } = validProject();
  const migrated = validateSidecar({ ...v6, format: PROJECT_V6_FORMAT });
  assert.equal(migrated.format, PROJECT_FORMAT);
  assert.deepEqual(migrated.pageKinds, []);
  assert.equal(migrateProjectV6({ ...v6, format: PROJECT_V6_FORMAT }).objects.length, v6.objects.length);
});

test("every older format gains an empty page-kind layer", () => {
  const legacy = migrateLegacySidecar({
    format: LEGACY_SIDECAR_FORMAT,
    exportedAt: "2026-09-29T00:00:00.000Z",
    document,
    objects: [{ id: "door-001", type: "Door", label: "D-105" }],
    occurrences: [],
  });
  assert.deepEqual(legacy.pageKinds, []);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/sidecar.test.mjs`
Expected: FAIL — `PROJECT_V6_FORMAT` / `migrateProjectV6` not exported, and format is still `objdraw-project-v6`.

- [ ] **Step 3: Implement v7 in `sidecar.mjs`**

1. Add the import below the existing imports:

```js
import { isPageKind, pageKindKey, sortPageKinds } from "./page-kinds.mjs";
```

2. Replace the format constants block (lines 12–13) with:

```js
export const PROJECT_FORMAT = "objdraw-project-v7";
export const PROJECT_V6_FORMAT = "objdraw-project-v6";
export const PROJECT_V5_FORMAT = "objdraw-project-v5";
```

3. In `validateProject`, after `requireCondition(Array.isArray(value.relations), "Relations must be an array.");` add:

```js
  requireCondition(Array.isArray(value.pageKinds), "Page kinds must be an array.");
```

4. In `validateProject`, just before its `return {`, add:

```js
  const pageKindKeys = new Set();
  for (const entry of value.pageKinds) {
    requireCondition(isRecord(entry), "Every page kind entry must be an object.");
    const entryDocument = documentsById.get(entry.documentId);
    requireCondition(entryDocument, `A page kind links to an unknown document: ${entry.documentId}.`);
    requireCondition(
      Number.isSafeInteger(entry.page) && entry.page >= 1 && entry.page <= entryDocument.pageCount,
      `Page kind page ${entry.page} is outside ${entry.documentId}.`,
    );
    requireCondition(isPageKind(entry.kind), `${entry.documentId} page ${entry.page} has an unsupported page kind.`);
    const key = pageKindKey(entry.documentId, entry.page);
    requireCondition(!pageKindKeys.has(key), `${entry.documentId} page ${entry.page} has more than one kind.`);
    pageKindKeys.add(key);
  }
```

5. In the object `validateProject` returns, after the `relations: ...` property, add:

```js
    pageKinds: sortPageKinds(value.pageKinds, value.documents),
```

6. Add `pageKinds: [],` next to `relations: [],` in `migrateLegacySidecar`, `migrateProjectV2`, `migrateProjectV3`, `migrateProjectV4` and `migrateProjectV5`.

7. After `migrateProjectV5`, add:

```js
export function migrateProjectV6(value) {
  requireCondition(isRecord(value), "The project root must be an object.");
  requireCondition(value.format === PROJECT_V6_FORMAT, `Expected ${PROJECT_V6_FORMAT}.`);
  return validateProject({
    ...value,
    format: PROJECT_FORMAT,
    pageKinds: [],
  });
}
```

8. In `createSidecar`, add `pageKinds = [],` to the parameter list after `relations = [],` and add to the object passed to `validateProject`:

```js
    pageKinds: pageKinds.map((entry) => ({ ...entry })),
```

9. In `validateSidecar`, before the `PROJECT_V5_FORMAT` branch, add:

```js
  if (value.format === PROJECT_V6_FORMAT) {
    return migrateProjectV6(value);
  }
```

- [ ] **Step 4: Update the format references elsewhere**

`object-evidence-package.mjs:93` — add `"objdraw-project-v7"` to the end of the accepted list.
`object-evidence-package.mjs:299` — change `projectFormat: "objdraw-project-v6"` to `projectFormat: "objdraw-project-v7"`.
`tests/object-evidence-package.test.mjs:181` — expect `"objdraw-project-v7"`.
`tests/relation-model.test.mjs:150` — `assert.equal(PROJECT_FORMAT, "objdraw-project-v7");`.

`tests/revit-addin.test.mjs` — add `PROJECT_V6_FORMAT` to the `../sidecar.mjs` import and replace the first test with:

```js
test("the add-in writes a project format the app reads", () => {
  const match = addin("ProjectSchema.cs").match(/const string Name = "([^"]+)"/);
  assert.ok(match, "ProjectFormat.Name not found");
  // The add-in stays on v6 until it writes page kinds; the app migrates v6 on import.
  assert.ok([PROJECT_FORMAT, PROJECT_V6_FORMAT].includes(match[1]), `${match[1]} is not importable`);
});
```

- [ ] **Step 5: Run the whole suite**

Run: `npm run check && npm test`
Expected: PASS, 0 failures. (`app.js` still calls `createSidecar` without `pageKinds`; the default `[]` keeps it valid.)

- [ ] **Step 6: Commit**

```bash
git add sidecar.mjs object-evidence-package.mjs tests/sidecar.test.mjs tests/relation-model.test.mjs tests/revit-addin.test.mjs tests/object-evidence-package.test.mjs
git commit -m "Move the project format to objdraw-project-v7 with page kinds" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Page kinds in history and saved state

**Files:**
- Modify: `history.mjs` (`cloneSnapshot`, `createObjectLayerSnapshot`)
- Modify: `session-state.mjs` (`objectLayerSignature`)
- Test: `tests/history.test.mjs`, `tests/session-state.test.mjs`

**Interfaces:**
- Consumes: nothing new.
- Produces: snapshots carry `pageKinds` (array, defaults to `[]`); the signature includes them.

- [ ] **Step 1: Write the failing tests**

Append to `tests/history.test.mjs` (it already imports `createObjectLayerSnapshot` and `ObjectLayerHistory`):

```js
test("page kinds travel with undo and redo", () => {
  const history = new ObjectLayerHistory(10);
  const before = createObjectLayerSnapshot({ objects: [], occurrences: [], notes: [], relations: [], pageKinds: [] });
  history.record(before, "set page kind");
  const after = createObjectLayerSnapshot({
    objects: [], occurrences: [], notes: [], relations: [],
    pageKinds: [{ documentId: "document-001", page: 1, kind: "plan" }],
  });
  const undone = history.undo(after);
  assert.deepEqual(undone.snapshot.pageKinds, []);
  const redone = history.redo(undone.snapshot);
  assert.deepEqual(redone.snapshot.pageKinds, [{ documentId: "document-001", page: 1, kind: "plan" }]);
});

test("a snapshot without page kinds gets an empty list", () => {
  assert.deepEqual(createObjectLayerSnapshot({ objects: [], occurrences: [], notes: [] }).pageKinds, []);
});
```

Append to `tests/session-state.test.mjs` (it already imports `objectLayerSignature` and `ObjectLayerSaveState`):

```js
test("a page-kind change makes the project dirty and undoing it clears that", () => {
  const base = { documents: [], objects: [], occurrences: [], notes: [], relations: [], pageKinds: [] };
  const saveState = new ObjectLayerSaveState();
  saveState.markSaved(base);
  const tagged = { ...base, pageKinds: [{ documentId: "document-001", page: 2, kind: "schedule" }] };
  assert.equal(saveState.isDirty(tagged), true);
  assert.equal(saveState.isDirty({ ...base, pageKinds: [] }), false);
  assert.notEqual(objectLayerSignature(base), objectLayerSignature(tagged));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/history.test.mjs tests/session-state.test.mjs`
Expected: FAIL — `pageKinds` is `undefined` in snapshots; signatures are equal.

- [ ] **Step 3: Implement**

`history.mjs`, in `cloneSnapshot`, after the `relations:` line add:

```js
    pageKinds: (snapshot.pageKinds ?? []).map((entry) => ({ ...entry })),
```

and in `createObjectLayerSnapshot`, after `relations: source.relations ?? [],` add:

```js
    pageKinds: source.pageKinds ?? [],
```

`session-state.mjs`, in `objectLayerSignature`, after the `relations` mapping add:

```js
  const pageKinds = (source.pageKinds ?? []).map((entry) => ({
    documentId: entry.documentId,
    page: entry.page,
    kind: entry.kind,
  }));
```

and add `pageKinds,` after `relations,` in the `JSON.stringify({ ... })` object.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add history.mjs session-state.mjs tests/history.test.mjs tests/session-state.test.mjs
git commit -m "Track page kinds in undo history and unsaved state" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Find places page filter and the coverage preference

**Files:**
- Modify: `place-finder.mjs:81` (`findPlaceCandidates`)
- Modify: `display-filter.mjs` (`createDisplayState`, `displayPreferences`, `applyDisplayPreferences`)
- Test: `tests/place-finder.test.mjs`, `tests/display-filter.test.mjs`

**Interfaces:**
- Produces:
  - `findPlaceCandidates(pages, query, { documentId, wholeWord, pageFilter })` — `pageFilter(documentId, pageNumber) => boolean`, optional; pages it rejects are skipped.
  - `display.coverageGapsOnly: boolean` (default `false`), remembered in `objdraw-display`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/place-finder.test.mjs` (it already imports `findPlaceCandidates` and `indexPlaceTextPage`):

```js
test("a page filter keeps hits only on the pages it accepts", () => {
  // textItem and uprightViewport are the helpers already defined at the top of this file.
  const pages = [
    indexPlaceTextPage({ items: [textItem("D03", 10, 700)] }, uprightViewport, 1),
    indexPlaceTextPage({ items: [textItem("D03", 10, 700)] }, uprightViewport, 2),
  ];
  const all = findPlaceCandidates(pages, "D03", { documentId: "document-001" });
  assert.deepEqual(all.map((hit) => hit.page), [1, 2]);
  const filtered = findPlaceCandidates(pages, "D03", {
    documentId: "document-001",
    pageFilter: (documentId, page) => documentId === "document-001" && page === 2,
  });
  assert.deepEqual(filtered.map((hit) => hit.page), [2]);
});
```

Append to `tests/display-filter.test.mjs`, and add `applyDisplayPreferences` and `displayPreferences` to its existing `../display-filter.mjs` import:

```js
test("the coverage gaps-only choice is remembered and defaults off", () => {
  assert.equal(createDisplayState().coverageGapsOnly, false);
  const display = createDisplayState();
  display.coverageGapsOnly = true;
  const stored = JSON.parse(JSON.stringify(displayPreferences(display)));
  assert.equal(stored.coverageGapsOnly, true);
  assert.equal(applyDisplayPreferences(createDisplayState(), stored).coverageGapsOnly, true);
  assert.equal(applyDisplayPreferences(createDisplayState(), { coverageGapsOnly: "yes" }).coverageGapsOnly, false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/place-finder.test.mjs tests/display-filter.test.mjs`
Expected: FAIL — filter ignored (pages `[1, 2]`), `coverageGapsOnly` undefined.

- [ ] **Step 3: Implement**

`place-finder.mjs`, change the signature and loop head of `findPlaceCandidates`:

```js
export function findPlaceCandidates(pages, query, { documentId = null, wholeWord = true, pageFilter = null } = {}) {
```

and immediately inside `for (const page of pages) {` add:

```js
    if (pageFilter && !pageFilter(documentId, page.pageNumber)) {
      continue;
    }
```

`display-filter.mjs`:
- in `createDisplayState()` add `coverageGapsOnly: false,` after `showThumbnails: false,`
- in `displayPreferences()` add `coverageGapsOnly: display.coverageGapsOnly,` after `showThumbnails`
- in `applyDisplayPreferences()` add `display.coverageGapsOnly = stored.coverageGapsOnly === true;` after the `showThumbnails` line

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add place-finder.mjs display-filter.mjs tests/place-finder.test.mjs tests/display-filter.test.mjs
git commit -m "Let Find places filter pages and remember the coverage filter" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Page kinds in app state, import, export and removal

**Files:**
- Modify: `app.js` — imports (~line 1–150), `state` (~line 381), `restoreObjectLayerSnapshot` (~line 801), `removeDocument` (~line 4553), `exportSidecar` (~line 4615), `importSidecar` (~line 4698), `drawingMapContentSignature` (~line 1005)

**Interfaces:**
- Consumes: `setPageKinds`, `dropDocumentPageKinds`, `pageKindOf`, `pageKindInfo`, `PAGE_KINDS` from `page-kinds.mjs` (Task 1).
- Produces (used by Tasks 7 and 8):
  - `state.pageKinds: Array<{ documentId, page, kind }>`
  - `applyPageKind(documentId: string, pages: number[], kind: string | null): number` — records one undo step, mutates, refreshes, announces; returns pages changed.

- [ ] **Step 1: Add the import**

Next to the other module imports at the top of `app.js`:

```js
import { PAGE_KINDS, dropDocumentPageKinds, pageKindInfo, pageKindOf, setPageKinds } from "./page-kinds.mjs";
```

- [ ] **Step 2: Add state and restore**

In `state`, after `relations: [],` add:

```js
  // Drawing kind per page, set by a person. Saved in the project.
  pageKinds: [],
```

In `restoreObjectLayerSnapshot`, after `state.relations = snapshot.relations ?? [];` add:

```js
  state.pageKinds = snapshot.pageKinds ?? [];
```

`currentObjectLayerSnapshot()` already passes `state` to `createObjectLayerSnapshot`, so undo and the dirty signature pick up `state.pageKinds` from Task 4.

- [ ] **Step 3: Export, import, removal**

In `exportSidecar`, add `pageKinds: state.pageKinds,` after `relations: state.relations,` in the `createSidecar({...})` call.

In `importSidecar`, after `state.relations = sidecar.relations;` add:

```js
    state.pageKinds = sidecar.pageKinds;
```

Leave the `migrationNote` chain alone: v5 already migrates silently, and v6 does the same.

In `removeDocument`, after `state.documents = state.documents.filter((document) => document.id !== documentId);` add:

```js
  state.pageKinds = dropDocumentPageKinds(state.pageKinds, documentId);
```

- [ ] **Step 4: Map signature**

In `drawingMapContentSignature`, add to the returned object:

```js
    pageKinds: state.pageKinds,
```

- [ ] **Step 5: Add `applyPageKind`**

Add after `closeDrawingMap()`:

```js
function applyPageKind(documentId, pages, kind) {
  const projectDocument = getProjectDocument(documentId);
  if (!projectDocument || pages.length === 0) {
    return 0;
  }
  const result = setPageKinds(state.pageKinds, state.documents, documentId, pages, kind);
  const pageWord = (count) => `${count} page${count === 1 ? "" : "s"}`;
  if (result.changed === 0) {
    setStatus(kind ? `${pageWord(pages.length)} already ${pageKindInfo(kind).label}.` : "Those pages have no kind.");
    return 0;
  }
  recordObjectMutation(kind ? `set ${pageWord(result.changed)} to ${pageKindInfo(kind).label}` : `clear the kind of ${pageWord(result.changed)}`);
  state.pageKinds = result.pageKinds;
  refreshUi();
  setStatus(kind
    ? `${projectDocument.name}: ${pageWord(result.changed)} set to ${pageKindInfo(kind).label}.`
    : `${projectDocument.name}: kind cleared on ${pageWord(result.changed)}.`);
  return result.changed;
}
```

- [ ] **Step 6: Verify**

Run: `npm run check && npm test`
Expected: PASS. `PAGE_KINDS` and `pageKindOf` are unused until Task 7; that is fine for `node --check`.

- [ ] **Step 7: Commit**

```bash
git add app.js
git commit -m "Keep page kinds in app state, undo, import and export" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Tag pages in the Drawing Set Map, and the thumbnail menu

**Files:**
- Modify: `index.html` (map dialog header, ~line 528)
- Modify: `app.js` — `elements` (~line 203), `renderDrawingMap` (~line 1051), `updateDrawingMapState` (~line 1022), `closeDrawingMap`, the `elements.drawingMap` click listener (~line 5738), thumbnail listeners (~line 5899)
- Modify: `styles.css` (after `.drawing-map-page` rules, ~line 1800)

**Interfaces:**
- Consumes: `applyPageKind`, `state.pageKinds` (Task 6); `PAGE_KINDS`, `pageKindOf`, `pageKindInfo`, `pageRange` from `page-kinds.mjs`.
- Produces: `mapTagging` view state `{ on: boolean, documentId: string | null, pages: Set<number>, anchor: number | null }`, never saved.

- [ ] **Step 1: Markup**

In `index.html`, inside `.drawing-map-dialog-actions`, before `<span id="drawingMapBadge">`, add:

```html
          <button id="tagMapPages" class="button button-quiet" type="button" aria-pressed="false" title="Select pages to set their kind">Tag pages</button>
          <label class="drawing-map-kind-picker" hidden>
            <span class="visually-hidden">Set kind of the selected pages</span>
            <select id="mapPageKind" disabled>
              <option value="">Set kind…</option>
            </select>
          </label>
```

`.visually-hidden` is the existing screen-reader-only class (`styles.css:76`).

- [ ] **Step 2: Elements and options**

In `elements`, add:

```js
  tagMapPages: document.querySelector("#tagMapPages"),
  mapPageKind: document.querySelector("#mapPageKind"),
```

Next to the other top-level `let` view-state variables (near `let relationDraft = null;`), add:

```js
// Tag pages mode in the Drawing Set Map. View only; never saved.
const mapTagging = { on: false, documentId: null, pages: new Set(), anchor: null };
```

Add one-time population (call it once at startup, next to `setUpContextMenu();`):

```js
function populateMapPageKindSelect() {
  for (const kind of PAGE_KINDS) {
    elements.mapPageKind.append(new Option(kind.label, kind.key));
  }
  elements.mapPageKind.append(new Option("Clear kind", "clear"));
}
```

- [ ] **Step 3: Badges on tiles**

In `renderDrawingMap`, inside the page loop, after `count.setAttribute("aria-hidden", "true");` and before `button.append(...)`:

```js
      const kind = pageKindInfo(pageKindOf(state.pageKinds, projectDocument.id, page.page));
      const kindBadge = document.createElement("em");
      kindBadge.className = "drawing-map-kind";
      kindBadge.textContent = kind?.code ?? "";
      kindBadge.setAttribute("aria-hidden", "true");
```

Change the label so screen readers hear the kind:

```js
      const baseLabel = `${projectDocument.name}, page ${page.page}${kind ? `, ${kind.label}` : ""}, ${occurrenceLabel}`;
```

This line must move below the `kind` lookup; keep `occurrenceLabel` above it. Change `button.append(pageNumber, count);` to `button.append(pageNumber, count, kindBadge);`.

- [ ] **Step 4: Selection state**

Add:

```js
function setMapTagging(on) {
  mapTagging.on = on;
  mapTagging.documentId = null;
  mapTagging.pages.clear();
  mapTagging.anchor = null;
  elements.tagMapPages.setAttribute("aria-pressed", String(on));
  elements.mapPageKind.closest("label").hidden = !on;
  elements.drawingMap.classList.toggle("is-tagging", on);
  updateDrawingMapState();
}

function selectMapPage(documentId, page, { range = false, toggle = false } = {}) {
  if (mapTagging.documentId !== documentId) {
    mapTagging.documentId = documentId;
    mapTagging.pages.clear();
    mapTagging.anchor = null;
  }
  if (range && mapTagging.anchor !== null) {
    mapTagging.pages = new Set(pageRange(mapTagging.anchor, page));
  } else if (toggle) {
    if (mapTagging.pages.has(page)) {
      mapTagging.pages.delete(page);
    } else {
      mapTagging.pages.add(page);
    }
    mapTagging.anchor = page;
  } else {
    mapTagging.pages = new Set([page]);
    mapTagging.anchor = page;
  }
  updateDrawingMapState();
}
```

At the end of `updateDrawingMapState`, add:

```js
  for (const pageButton of elements.drawingMap.querySelectorAll(".drawing-map-page")) {
    const selected = mapTagging.on
      && pageButton.dataset.documentId === mapTagging.documentId
      && mapTagging.pages.has(Number(pageButton.dataset.page));
    pageButton.classList.toggle("is-tag-selected", selected);
    pageButton.setAttribute("aria-pressed", mapTagging.on ? String(selected) : "false");
  }
  const count = mapTagging.on ? mapTagging.pages.size : 0;
  elements.mapPageKind.disabled = count === 0;
  elements.mapPageKind.options[0].textContent = count > 0 ? `Set kind of ${count} page${count === 1 ? "" : "s"}…` : "Set kind…";
```

In `closeDrawingMap`, before `hideDialog(...)`, add `setMapTagging(false);`.

- [ ] **Step 5: Listeners**

Replace the existing `elements.drawingMap.addEventListener("click", ...)` with:

```js
elements.drawingMap.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action='view-map-page']");
  if (!button) {
    return;
  }
  if (mapTagging.on) {
    selectMapPage(button.dataset.documentId, Number(button.dataset.page), {
      range: event.shiftKey,
      toggle: event.ctrlKey || event.metaKey,
    });
    return;
  }
  closeDrawingMap();
  await navigateFromDrawingMap(button.dataset.documentId, Number(button.dataset.page));
});
elements.tagMapPages.addEventListener("click", () => setMapTagging(!mapTagging.on));
elements.mapPageKind.addEventListener("change", () => {
  const value = elements.mapPageKind.value;
  elements.mapPageKind.value = "";
  if (!value || !mapTagging.documentId) {
    return;
  }
  applyPageKind(mapTagging.documentId, [...mapTagging.pages], value === "clear" ? null : value);
  updateDrawingMapState();
});
```

`applyPageKind` calls `refreshUi()`, which re-renders the map (the signature changed) — the selection survives because it lives in `mapTagging`, and the trailing `updateDrawingMapState()` re-applies it.

After the existing `elements.thumbnailList.addEventListener("click", ...)`, add:

```js
elements.thumbnailList.addEventListener("contextmenu", (event) => {
  const button = event.target.closest("button[data-thumbnail-page]");
  if (!button || !state.activeDocumentId) {
    return;
  }
  event.preventDefault();
  const documentId = state.activeDocumentId;
  const page = Number(button.dataset.thumbnailPage);
  const current = pageKindOf(state.pageKinds, documentId, page);
  showContextMenu(event.clientX, event.clientY, `Page ${page} kind`, [
    ...PAGE_KINDS.map((kind) => ({
      label: `${kind.key === current ? "✓ " : ""}${kind.label}`,
      run: () => applyPageKind(documentId, [page], kind.key),
    })),
    "-",
    { label: "Clear kind", disabled: !current, run: () => applyPageKind(documentId, [page], null) },
  ]);
});
```

- [ ] **Step 6: Styles**

Append after the `.drawing-map-page.has-related-object` rules in `styles.css`:

```css
.drawing-map-page em.drawing-map-kind {
  position: absolute;
  bottom: 2px;
  left: 3px;
  color: var(--ink-soft);
  font-size: 0.56rem;
  font-style: normal;
  font-weight: 750;
  letter-spacing: 0.02em;
}

.drawing-map.is-tagging .drawing-map-page {
  cursor: cell;
}

.drawing-map-page.is-tag-selected {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 2px var(--accent);
}

.drawing-map-kind-picker select {
  font-size: 0.72rem;
}
```

- [ ] **Step 7: Verify in Chromium**

Run: `npm run check && npm test` — PASS.
Then start the server (`python serve.py`), open `http://localhost:8765`, add any local multi-page PDF, open Map:
1. Click Tag pages. Click page 1, Shift+click page 3: three tiles outlined blue; select reads "Set kind of 3 pages…".
2. Choose Plan: tiles show `PL`; status says 3 pages set to Plan; save state says Unsaved changes.
3. Ctrl+click page 2 to deselect it, choose Clear kind: page 2 loses its badge.
4. Close Map, Ctrl+Z twice: badges return to none (reopen Map to see).
5. Right-click a thumbnail (T): menu lists the kinds; choosing Schedule tags that page.
6. Without Tag pages on, clicking a tile still navigates.

- [ ] **Step 8: Commit**

```bash
git add index.html app.js styles.css
git commit -m "Tag page kinds in the Drawing Set Map and thumbnails" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Coverage dialog

**Files:**
- Modify: `index.html` (toolbar after `#openDrawingMap` ~line 79; new dialog after `#drawingMapDialog` ~line 535)
- Modify: `app.js` — imports, `elements`, `refreshObjectUi` (~line 3796), `openPlaceFinder` / `runPlaceFinder` / `renderPlaces` (~lines 2463–2625), new render/open/close functions, listeners
- Modify: `styles.css` (dialog group selector ~line 1452, new rules)

**Interfaces:**
- Consumes: `buildCoverage`, `UNTAGGED` (Task 2); `pageKindInfo`, `pageKindOf` (Task 1); `state.pageKinds` (Task 6); `findPlaceCandidates` `pageFilter` (Task 5); `state.display.coverageGapsOnly` (Task 5); existing `selectOccurrenceAndNavigate`, `objectDisplayName`, `objectCategoryLabel`, `showDialog`, `hideDialog`, `dialogIsOpen`, `showProperties`, `saveDisplayPreferences`.
- Produces: `openPlaceFinder(objectId, { kind } = {})` — when `kind` is set, Find places searches only pages of that kind and runs at once with the object's label.

- [ ] **Step 1: Markup**

In `index.html`, after the `#openDrawingMap` button:

```html
          <button id="openCoverage" class="button button-quiet" type="button" aria-haspopup="dialog" aria-controls="coverageDialog" title="Which kinds of drawing each object is on">Coverage</button>
```

After the closing `</dialog>` of `#drawingMapDialog`:

```html
  <dialog id="coverageDialog" class="drawing-map-dialog coverage-dialog" aria-labelledby="coverageTitle" aria-describedby="coverageHelp">
    <div class="drawing-map-dialog-shell">
      <header class="drawing-map-dialog-header">
        <div>
          <p class="eyebrow">Project navigator</p>
          <h2 id="coverageTitle">Coverage</h2>
          <p id="coverageHelp" class="quiet-copy">Which kinds of drawing each object is on. A blank cell is a gap.</p>
        </div>
        <div class="drawing-map-dialog-actions">
          <label class="coverage-filter"><input id="coverageGapsOnly" type="checkbox"> Only rows with a gap</label>
          <button id="closeCoverage" class="icon-button" type="button" aria-label="Close coverage" title="Close (Escape)">×</button>
        </div>
      </header>
      <div id="coverageBody" class="coverage-body"></div>
    </div>
  </dialog>
```

- [ ] **Step 2: Imports and elements**

Add to the imports:

```js
import { UNTAGGED, buildCoverage } from "./coverage.mjs";
```

Add to `elements`:

```js
  openCoverage: document.querySelector("#openCoverage"),
  coverageDialog: document.querySelector("#coverageDialog"),
  coverageBody: document.querySelector("#coverageBody"),
  coverageGapsOnly: document.querySelector("#coverageGapsOnly"),
  closeCoverage: document.querySelector("#closeCoverage"),
```

- [ ] **Step 3: Render**

Add after `applyPageKind`:

```js
function coverageColumnLabel(column) {
  return column === UNTAGGED ? "Untagged" : pageKindInfo(column).label;
}

function renderCoverage() {
  const coverage = buildCoverage({
    objects: state.objects,
    occurrences: state.occurrences,
    pageKinds: state.pageKinds,
    documents: state.documents,
  });
  const gapsOnly = state.display.coverageGapsOnly;
  elements.coverageGapsOnly.checked = gapsOnly;
  elements.coverageBody.replaceChildren();

  if (coverage.kinds.length === 0) {
    const empty = document.createElement("p");
    empty.className = "quiet-copy coverage-empty";
    empty.textContent = "No page has a kind yet. Open Map, click Tag pages, and set Plan, Schedule and so on. Untagged counts below show where objects are now.";
    elements.coverageBody.append(empty);
  }
  if (coverage.sections.length === 0) {
    return;
  }

  const selectedCategory = getObject(state.selectedObjectId)?.category ?? null;
  for (const section of coverage.sections) {
    const rows = gapsOnly ? section.rows.filter((row) => row.hasGap) : section.rows;
    if (gapsOnly && rows.length === 0) {
      continue;
    }
    const group = document.createElement("details");
    group.className = "coverage-section";
    group.open = section.category === selectedCategory;
    const summary = document.createElement("summary");
    summary.textContent = `${objectCategoryLabel(section.category)} · ${section.objectCount} · ${section.gapCount} with a gap`;
    group.append(summary);

    const table = document.createElement("table");
    table.className = "coverage-table";
    const head = table.createTHead().insertRow();
    const nameHead = document.createElement("th");
    nameHead.scope = "col";
    nameHead.textContent = "Object";
    head.append(nameHead);
    for (const column of coverage.columns) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = `${coverageColumnLabel(column)} ${section.columnTotals[column]}/${section.objectCount}`;
      head.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const object = getObject(row.objectId);
      const tr = body.insertRow();
      tr.classList.toggle("has-gap", row.hasGap);
      const nameCell = document.createElement("th");
      nameCell.scope = "row";
      const nameButton = document.createElement("button");
      nameButton.type = "button";
      nameButton.className = "coverage-object";
      nameButton.dataset.action = "coverage-object";
      nameButton.dataset.objectId = row.objectId;
      nameButton.textContent = objectDisplayName(object);
      nameCell.append(nameButton);
      tr.append(nameCell);
      for (const column of coverage.columns) {
        const td = tr.insertCell();
        const count = row.counts[column];
        if (count === 0 && column === UNTAGGED) {
          continue;
        }
        const cell = document.createElement("button");
        cell.type = "button";
        cell.dataset.action = "coverage-cell";
        cell.dataset.objectId = row.objectId;
        cell.dataset.kind = column;
        if (count > 0) {
          cell.className = "coverage-cell is-filled";
          cell.dataset.occurrenceId = row.firstOccurrenceIds[column];
          cell.textContent = String(count);
          cell.setAttribute("aria-label", `${objectDisplayName(object)}: ${count} on ${coverageColumnLabel(column)}. Go to the first.`);
        } else {
          cell.className = "coverage-cell is-gap";
          cell.textContent = "–";
          cell.setAttribute("aria-label", `${objectDisplayName(object)}: none on ${coverageColumnLabel(column)}. Find places there.`);
        }
        td.append(cell);
      }
    }
    group.append(table);
    elements.coverageBody.append(group);
  }
}

function openCoverage() {
  renderCoverage();
  showDialog(elements.coverageDialog);
}

function closeCoverage() {
  hideDialog(elements.coverageDialog);
}
```

In `refreshObjectUi`, after `renderDrawingMap();` add:

```js
  if (dialogIsOpen(elements.coverageDialog)) {
    renderCoverage();
  }
```

- [ ] **Step 4: Find places limited to a kind**

Change `async function openPlaceFinder(objectId) {` to `async function openPlaceFinder(objectId, { kind = null } = {}) {`. In its `state.places = { ... }` literal, add `kind,` after `objectId: object.id,`. At the end of the function, replace the final `setStatus(...)` with:

```js
  if (kind && state.places?.objectId === object.id) {
    await runPlaceFinder(object.label);
    return;
  }
  setStatus(`Find places for ${objectDisplayName(object)}. Type its tag, then Find. Nothing links until you click.`);
```

In `runPlaceFinder`, after `const generation = ++places.generation;` add:

```js
  const pageFilter = places.kind
    ? (documentId, page) => pageKindOf(state.pageKinds, documentId, page) === places.kind
    : null;
  if (places.kind && !state.pageKinds.some((entry) => entry.kind === places.kind && attachedDocumentIds().includes(entry.documentId))) {
    places.candidates = [];
    places.searching = false;
    renderPlaces();
    setStatus(`No attached page is tagged ${pageKindInfo(places.kind).label}. Tag pages in the Map first.`);
    return;
  }
```

and change the search call to:

```js
      candidates.push(...findPlaceCandidates(await getPlaceTextIndex(documentId), text, { documentId, pageFilter }));
```

In `renderPlaces`, change the title line to:

```js
  elements.placesTitle.textContent = `Find places for ${objectDisplayName(getObject(places.objectId))}${places.kind ? ` on ${pageKindInfo(places.kind).label} pages` : ""}`;
```

The existing Find places button calls `openPlaceFinder(id)` with no options, so `kind` is `null` and nothing changes there.

- [ ] **Step 5: Listeners**

Next to the drawing map listeners, add:

```js
elements.openCoverage.addEventListener("click", openCoverage);
elements.closeCoverage.addEventListener("click", closeCoverage);
elements.coverageDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeCoverage();
});
elements.coverageDialog.addEventListener("click", (event) => {
  if (event.target === elements.coverageDialog) {
    closeCoverage();
  }
});
elements.coverageGapsOnly.addEventListener("change", () => {
  state.display.coverageGapsOnly = elements.coverageGapsOnly.checked;
  saveDisplayPreferences();
  renderCoverage();
});
elements.coverageBody.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }
  const objectId = button.dataset.objectId;
  closeCoverage();
  if (button.dataset.action === "coverage-object") {
    state.selectedObjectId = objectId;
    state.selectedOccurrenceId = null;
    showProperties();
    refreshUi();
    setStatus(`${objectDisplayName(getObject(objectId))} selected.`);
    return;
  }
  if (button.dataset.occurrenceId) {
    await selectOccurrenceAndNavigate(button.dataset.occurrenceId);
    return;
  }
  if (!state.pdfDocument) {
    setStatus("Attach a PDF to find places.");
    return;
  }
  await openPlaceFinder(objectId, { kind: button.dataset.kind });
});
```

- [ ] **Step 6: Styles**

In `styles.css`, the dialog positioning group (`.notes-dialog, .drawing-map-dialog, .representation-board`) already covers `.coverage-dialog` through its `drawing-map-dialog` class. Append:

```css
.coverage-body {
  overflow: auto;
  padding: 16px 20px 22px;
  display: grid;
  align-content: start;
  gap: 8px;
}

.coverage-filter {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-soft);
  font-size: 0.72rem;
  white-space: nowrap;
}

.coverage-section {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--white);
}

.coverage-section > summary {
  padding: 8px 12px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.coverage-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.74rem;
}

.coverage-table th,
.coverage-table td {
  padding: 3px 8px;
  border-top: 1px solid var(--line);
  text-align: center;
}

.coverage-table th[scope="row"],
.coverage-table thead th:first-child {
  text-align: left;
}

.coverage-table thead th {
  color: var(--ink-soft);
  font-weight: 700;
  white-space: nowrap;
}

.coverage-object,
.coverage-cell {
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.coverage-object:hover,
.coverage-cell:hover {
  color: var(--accent);
  text-decoration: underline;
}

.coverage-cell.is-filled {
  color: var(--mark);
  font-weight: 700;
}

.coverage-cell.is-gap {
  color: var(--accent2);
}

.coverage-empty {
  margin: 0 0 8px;
}
```

- [ ] **Step 7: Verify in Chromium**

Run: `npm run check && npm test` — PASS.
With `python serve.py` and a local PDF that has embedded text:
1. Mark and create two Doors on page 1 (labels must be text on the drawing, e.g. their tags). Map → Tag pages: page 1 = Plan, page 2 = Schedule.
2. Coverage: Doors section shows columns `Plan 2/2`, `Schedule 0/2`; both rows have `–` under Schedule.
3. Tick Only rows with a gap; close and reopen the app (reload); the tick is remembered.
4. Click a Plan count: the dialog closes and that Door's plan mark is selected.
5. Click a Schedule `–`: Find places opens titled "… on Schedule pages" and lists only page 2 hits. Link one: reopen Coverage, the cell now shows 1.
6. Mark something on an untagged page: an Untagged column appears last.
7. Escape closes the dialog without clearing the selection.
8. At 560 px and 320 px width the dialog scrolls inside itself; no page-level horizontal scroll.
9. Export the project: the JSON has `"format": "objdraw-project-v7"` and a `pageKinds` array. Import it back: badges and coverage are the same, save state reads Saved.

- [ ] **Step 8: Commit**

```bash
git add index.html app.js styles.css
git commit -m "Add the Coverage dialog with gaps that open Find places" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Docs

**Files:**
- Modify: `DATA-MODEL.md`, `DECISIONS.md`, `AGENTS.md`, `README.md`

- [ ] **Step 1: `DATA-MODEL.md`**

Change the example's `"format": "objdraw-project-v6"` to `"objdraw-project-v7"` and add, after `"relations": [...]` in the example:

```json
  ,
  "pageKinds": [
    { "documentId": "document-001", "page": 12, "kind": "plan" }
  ]
```

(Fix the comma so the example stays valid JSON.) Add a section after "Relation rules":

```markdown
## Page kind rules

`pageKinds[]` says what kind of drawing a page is. A person sets it; nothing is guessed.

- `documentId` names a project document; `page` is within its page count.
- `kind` is one of `plan`, `elevation`, `section`, `detail`, `schedule`, `legend`, `other`.
- One entry per page at most. An untagged page has no entry.
- Saved sorted by document order, then page.
- Removing a document drops its entries.
- v6 and older files import with `pageKinds: []`.

Coverage is derived from page kinds and linked occurrences at view time. Nothing about coverage is saved.
```

- [ ] **Step 2: `DECISIONS.md`**

Append:

```markdown
## 2026-11-15 — Page kinds and a coverage view

**Decision:** A person tags each page with one kind: Plan, Elevation, Section, Detail, Schedule, Legend or Other. A Coverage dialog shows, per category, each object against the kinds used in the project. A blank cell is a gap. Clicking it opens Find places on pages of that kind.

**Why:** Finding the door that is on the plan but missing from the schedule is a real checking job. It needs to know what each page is, and the PDF does not say.

**Format:** `objdraw-project-v7` with top-level `pageKinds`. An optional field in v6 would be dropped silently by an older app on save, the same reason as v6.

**No rules:** There is no "doors need a schedule" setting. Column totals such as `Schedule 31/40` let the person judge which blanks matter.

**Identity rule kept:** Coverage infers nothing. Find places from a gap only suggests; each link is one click.

**Alternatives:** Guess kinds from title-block text — rejected for now: fragile across offices and languages. Take kinds from the Revit view type — exact, but only for Revit sets; a likely follow-up. Gaps by PDF only — useless when the set is one combined PDF.

**Revit:** The add-in still writes v6; the app migrates it. It moves to v7 when it writes page kinds.

**Confidence:** med. Needs a real coordinated drawing set.
```

- [ ] **Step 3: `AGENTS.md`**

- Add to Current status, after Group AP:
  `- [x] Group AQ — page kinds and Coverage: \`objdraw-project-v7\` with person-tagged \`pageKinds\` (Plan, Elevation, Section, Detail, Schedule, Legend, Other), Tag pages mode and badges in the Drawing Set Map, a thumbnail kind menu, and a view-only Coverage dialog whose blank cells open Find places on pages of that kind.`
- In Runtime conventions, change `New project files use \`objdraw-project-v6\`; legacy ... and \`objdraw-project-v5\` files migrate` to name `objdraw-project-v7` and add `objdraw-project-v6` to the legacy list. Change `\`objdraw-project-v6\` remains Object-Centric Drawing's editable project source of truth` to v7.
- Add runtime conventions:
  - `Page kinds are project data: one per page, set only by a person, undoable, and part of saved state. Tag pages mode and its page selection are view state.`
  - `Coverage is a derived view. It never writes project data or history. Its "Only rows with a gap" choice is the \`coverageGapsOnly\` viewer preference.`
- Add `coverageGapsOnly` to the Storage keys sentence.
- Add file map rows: `page-kinds.mjs` — "Pure page-kind vocabulary, set/clear over pages, sorting, and document drop."; `coverage.mjs` — "Pure coverage matrix: used-kind columns, per-category rows, counts, first occurrence per kind, and gap flags."; `tests/page-kinds.test.mjs`, `tests/coverage.test.mjs`.
- Change verification item 14 to `objdraw-project-v7` and append items:
  - `159. Tag pages in the Map selects one page, a Shift range, or Ctrl-toggled pages; Set kind tags them in one undo step and badges show the kind.`
  - `160. Coverage lists each category with columns for used kinds and totals such as "Schedule 31/40"; a filled cell jumps to the first place of that kind; a blank cell opens Find places on pages of that kind.`
  - `161. A v6 project imports with no page kinds; a v7 export round-trips them.`

- [ ] **Step 4: `README.md`**

After the "Finds an object's other places" bullet, add:

```markdown
- Tags each page as a plan, elevation, section, detail, schedule, legend or other drawing, then shows coverage: which objects are missing from a kind of drawing. A gap opens Find places on pages of that kind.
```

- [ ] **Step 5: Verify and commit**

Run: `npm run check && npm test` — PASS.

```bash
git add DATA-MODEL.md DECISIONS.md AGENTS.md README.md
git commit -m "Document page kinds, coverage and objdraw-project-v7" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Self-review notes

- Spec coverage: vocabulary (T1), storage/validation/migration (T3), document removal (T6), map tagging (T7), thumbnail menu (T7), undo and saved state (T4, T6), coverage content, gap rule, Untagged rule, filter, actions, edge cases (T2, T8), Find places limit (T5, T8), docs (T9). Revit pre-fill and per-category rules are out of scope, as in the spec.
- Spec says the coverage section holding the selected object starts open; T8 does that via `selectedCategory`.
- Spec mentions `display-filter.mjs or app preferences` for the filter; the plan picks `display-filter.mjs`.
