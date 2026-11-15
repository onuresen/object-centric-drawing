# Coverage gaps — design

Date: 2026-11-15. Status: approved in chat, not built.

## Problem

An object's places are spread across plans, elevations, schedules and details. Today nothing shows which objects are missing from a kind of drawing. "Door 12 is on the plan but not in the schedule" is found only by looking.

Pages carry no drawing kind. A document stores name, fingerprint and page count only. The Revit companion has a `viewName` per occurrence but no view type.

## Decisions

- **A person tags page kinds.** No guessing from title-block text, no Revit view type in this change.
- **Matrix, no rules.** No per-category "expected kinds" setting. A blank cell is a gap; the person judges which blanks matter.
- **Format bump to `objdraw-project-v7`.** Same reason as v6 (DECISIONS 2026-10-08): an optional field inside v6 would be dropped silently by an older app on save.

## 1. Page kinds — saved data

### Vocabulary

Fixed, from CONCEPT.md, in this order:

| Key | Label |
|---|---|
| `plan` | Plan |
| `elevation` | Elevation |
| `section` | Section |
| `detail` | Detail |
| `schedule` | Schedule |
| `legend` | Legend |
| `other` | Other |

No custom kinds. A page has at most one kind.

### Shape

Top-level array in the project:

```json
"pageKinds": [
  { "documentId": "document-001", "page": 1, "kind": "plan" },
  { "documentId": "document-001", "page": 14, "kind": "schedule" }
]
```

- An untagged page has no entry. There is no `untagged` key.
- Saved sorted by project document order, then page.
- Validation rejects: an unknown `documentId`, a page outside that document's `pageCount`, an unknown `kind`, and two entries for the same document and page.

### Migration

- v6 imports as v7 with `pageKinds: []`.
- v5 and older already migrate to the current format; each migration adds `pageKinds: []`.

### Document removal

Removing a document is already blocked while occurrences reference it. Its page-kind entries are dropped in the same step as the removal. They do not block it.

### Tagging UI — Drawing Set Map

- Clicking a page tile still navigates, as today.
- A **Tag pages** toggle in the map header switches tiles to selection: click selects one page, Shift+click selects a range within one PDF, Ctrl/Command+click adds or removes one page.
- **Set kind ▾** applies a kind to the selected pages. **Clear kind** removes it.
- Each tile shows a short kind badge (`PL`, `EL`, `SE`, `DT`, `SC`, `LG`, `OT`) with the full kind in its accessible label.
- Leaving Tag pages, or closing the map, clears the page selection. The selection is view state.

### Tagging UI — thumbnails

The thumbnail right-click menu gets **Set page kind ▸** with the seven kinds and Clear, for the one page.

### History and saved state

- One Set kind or Clear kind action is one undo step, however many pages it covers.
- It makes the project unsaved. Undo back to the saved baseline clears that, like notes and relations.
- Setting a page to the kind it already has is a no-op and creates no history entry.

## 2. Coverage view — derived, view-only

### Opening

A **Coverage** button beside the Drawing Set Map control opens a `coverageDialog`. It is an on-demand dialog like the map and the Representation Board. An open dialog owns Escape.

### Content

- One collapsible section per category used by at least one object, in catalogue order. Sections start collapsed; the one holding the selected object starts open.
- Section heading: category name, object count, and how many objects have at least one gap.
- Rows: the category's objects, in the browser's natural label order, named with `objectDisplayName()`.
- Columns: the page kinds that are assigned to at least one page in the project, in vocabulary order. They are the same in every section, so sections line up.
- **Untagged** column: shown last, only while at least one linked occurrence sits on an untagged page. It counts toward the tagging work left. A blank Untagged cell is never a gap.
- Cell: the number of that object's linked occurrences on pages of that kind. Blank when zero.
- Column header in each section: kind label and `objects with ≥1 place / objects in section`, for example `Schedule 31/40`.

### Gap rule

A row has a gap when at least one shown kind column (not Untagged) is blank for it.

### Filter

**Only rows with a gap**, off by default. A view preference in `objdraw-display` (`coverageGapsOnly`), like the other viewer preferences.

### Actions

- **Filled cell:** closes the dialog, selects the object and jumps to its first occurrence of that kind, in project document order, then page, then occurrence ID. This uses the existing exact occurrence navigation, including the relink state for a missing PDF.
- **Blank cell:** closes the dialog, selects the object, and opens Find places limited to pages of that kind. Every hit still needs its own Link click. If no attached page has that kind, it says so and finds nothing.
- **Row name:** selects the object without jumping.

### Edge cases

- Unlinked occurrences are ignored: they belong to no object.
- An object with no occurrences shows a row with every cell blank.
- With no page kinds assigned, the dialog shows an empty state that points to Tag pages in the Drawing Set Map, plus the Untagged counts.
- Occurrences on missing (detached) PDFs still count. The kinds and pages are in the project; only the bytes are absent.

### Boundaries

Coverage never writes project data, never enters history, and never changes the saved baseline. It infers no identity and no kinds.

## 3. Code layout

| File | Change |
|---|---|
| `page-kinds.mjs` (new) | `PAGE_KINDS` vocabulary, `pageKindOf()`, `setPageKinds(pageKinds, documentId, pages, kind)`, `clearPageKinds(...)`, `dropDocumentPageKinds()`, sorted output, validation helper. Pure. |
| `coverage.mjs` (new) | `buildCoverage({ objects, occurrences, pageKinds, documents })` returns `{ kinds, hasUntagged, sections: [{ category, rows: [{ objectId, counts, firstOccurrenceIds, hasGap }], columnTotals, gapCount }] }`. Pure. |
| `sidecar.mjs` | `objdraw-project-v7`, `pageKinds` validation and cloning, v6→v7 migration, `pageKinds` in `createSidecar`. |
| `place-finder.mjs` | `findPlaceCandidates` takes an optional `pageFilter(documentId, page)`. |
| `session-state.mjs`, `history.mjs` use | Page kinds join the object-layer signature and history snapshots. |
| `display-filter.mjs` or app preferences | `coverageGapsOnly` viewer preference. |
| `app.js`, `index.html`, `styles.css` | Coverage dialog, Tag pages mode and badges in the map, thumbnail menu item. Use existing tokens only; no new hex colours. |

## 4. Tests

- `tests/page-kinds.test.mjs`: set, clear, range, no-op detection, sorting, document drop, validation failures.
- `tests/coverage.test.mjs`: columns only for used kinds, Untagged column rule, counts, column totals, gap rule, unlinked occurrences ignored, object with no occurrences, first-occurrence ordering, natural label order.
- `tests/sidecar.test.mjs`: v7 round-trip, v6→v7 migration, rejected bad entries, older formats gain `pageKinds: []`.
- `tests/place-finder.test.mjs`: page filter.
- `tests/session-state.test.mjs`: a page-kind change makes the project dirty; undo back clears it.
- Chromium check by hand: tag a range, open Coverage, follow a filled and a blank cell, undo, export and re-import.

## 5. Docs to update when built

- `DATA-MODEL.md`: `pageKinds` rules and v7.
- `DECISIONS.md`: one entry for page kinds and coverage.
- `AGENTS.md`: a new group line, `objdraw-project-v7` in runtime conventions, verification items, file map rows.
- `README.md`: one capability line.

## Not in scope

- Expected kinds per category.
- Kinds guessed from page text.
- Kinds from the Revit export (a natural follow-up: Revit knows each sheet's views).
- Coverage in ONEXUS, evidence packages or the Joinery pack.
- Custom kinds or more than one kind per page.
