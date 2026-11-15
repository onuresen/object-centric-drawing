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
