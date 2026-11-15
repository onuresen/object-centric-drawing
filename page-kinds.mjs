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
