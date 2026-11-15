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
