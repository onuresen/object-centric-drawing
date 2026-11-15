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
