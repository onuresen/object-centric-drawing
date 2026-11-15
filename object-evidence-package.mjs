import { RELATION_ORIGINS, isRelationType } from "./relation-model.mjs";

export const OBJECT_EVIDENCE_FORMAT = "objdraw-object-evidence-v2";
export const PHYSICAL_INSTANCE_KIND = "physical-instance";
export const INSTANCE_OF_RELATIONSHIP = "instanceOf";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const BOUNDS_EPSILON = 1e-9;
const SUPPORTED_GEOMETRY_TYPES = new Set(["rectangle", "ellipse", "polygon"]);

function requireCondition(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireText(value, message) {
  requireCondition(typeof value === "string" && value.trim(), message);
  return value.trim();
}

function validateUniqueIds(items, label) {
  const ids = new Set();
  for (const item of items) {
    requireCondition(isRecord(item), `Every ${label} must be an object.`);
    const id = requireText(item.id, `Every ${label} requires an ID.`);
    requireCondition(!ids.has(id), `Duplicate ${label} ID: ${id}.`);
    ids.add(id);
  }
  return ids;
}

function validateBounds(bounds, occurrenceId) {
  requireCondition(isRecord(bounds), `${occurrenceId} has invalid bounds.`);
  for (const key of ["x", "y", "width", "height"]) {
    requireCondition(Number.isFinite(bounds[key]), `${occurrenceId} bounds.${key} must be a number.`);
  }
  requireCondition(bounds.x >= 0 && bounds.y >= 0, `${occurrenceId} starts outside the page.`);
  requireCondition(bounds.width > 0 && bounds.height > 0, `${occurrenceId} must have positive size.`);
  requireCondition(bounds.x + bounds.width <= 1 + BOUNDS_EPSILON, `${occurrenceId} extends past the page width.`);
  requireCondition(bounds.y + bounds.height <= 1 + BOUNDS_EPSILON, `${occurrenceId} extends past the page height.`);
}

function validateGeometry(geometry, occurrenceId) {
  requireCondition(isRecord(geometry), `${occurrenceId} requires geometry.`);
  requireCondition(
    SUPPORTED_GEOMETRY_TYPES.has(geometry.type),
    `${occurrenceId} has unsupported geometry type: ${geometry.type ?? "missing"}.`,
  );
  if (geometry.type !== "polygon") {
    validateBounds(geometry.bounds, occurrenceId);
    return;
  }
  requireCondition(Array.isArray(geometry.points) && geometry.points.length >= 3, `${occurrenceId} polygon requires at least three points.`);
  for (const point of geometry.points) {
    requireCondition(isRecord(point) && Number.isFinite(point.x) && Number.isFinite(point.y), `${occurrenceId} polygon has an invalid point.`);
    requireCondition(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1, `${occurrenceId} polygon point is outside the page.`);
  }
  const doubledArea = Math.abs(geometry.points.reduce((sum, point, index) => {
    const next = geometry.points[(index + 1) % geometry.points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0));
  requireCondition(doubledArea > BOUNDS_EPSILON, `${occurrenceId} polygon must enclose an area.`);
}

function cloneGeometry(geometry) {
  return geometry.type === "polygon"
    ? { type: geometry.type, points: geometry.points.map((point) => ({ ...point })) }
    : { type: geometry.type, bounds: { ...geometry.bounds } };
}

function cloneDocument(document) {
  return {
    id: document.id,
    name: document.name.trim(),
    size: document.size,
    pageCount: document.pageCount,
    sha256: document.sha256,
  };
}

export function validateObjectEvidencePackage(value) {
  requireCondition(isRecord(value), "The evidence package root must be an object.");
  requireCondition(value.format === OBJECT_EVIDENCE_FORMAT, `Unsupported evidence package format. Expected ${OBJECT_EVIDENCE_FORMAT}.`);
  requireCondition(typeof value.exportedAt === "string" && !Number.isNaN(Date.parse(value.exportedAt)), "Invalid exportedAt timestamp.");
  requireCondition(isRecord(value.producer), "The evidence package requires producer metadata.");
  requireCondition(value.producer.name === "Object-Centric Drawing", "The producer name must be Object-Centric Drawing.");
  requireCondition(
    ["obd-project-v2", "obd-project-v3", "obd-project-v4", "objdraw-project-v4", "objdraw-project-v5", "objdraw-project-v6", "objdraw-project-v7"].includes(value.producer.projectFormat),
    "The producer project format must be a supported Object-Centric Drawing project version.",
  );
  requireCondition(Array.isArray(value.subjects) && value.subjects.length > 0, "Subjects must be a non-empty array.");
  requireCondition(Array.isArray(value.configurations), "Configurations must be an array.");
  requireCondition(Array.isArray(value.relationships), "Relationships must be an array.");
  requireCondition(Array.isArray(value.documents) && value.documents.length > 0, "Documents must be a non-empty array.");
  requireCondition(Array.isArray(value.occurrences) && value.occurrences.length > 0, "Occurrences must be a non-empty array.");
  const notes = value.notes ?? [];
  requireCondition(Array.isArray(notes), "Notes must be an array.");
  // Optional, additive v2 fields. Readers that predate them can ignore them.
  const relatedObjects = value.relatedObjects ?? [];
  const objectRelations = value.objectRelations ?? [];
  requireCondition(Array.isArray(relatedObjects), "Related objects must be an array.");
  requireCondition(Array.isArray(objectRelations), "Object relations must be an array.");

  const subjectIds = validateUniqueIds(value.subjects, "subject");
  const subjectsById = new Map();
  for (const subject of value.subjects) {
    requireCondition(subject.kind === PHYSICAL_INSTANCE_KIND, `${subject.id} has unsupported subject kind.`);
    const category = requireText(subject.category, `${subject.id} requires a category.`);
    const label = requireText(subject.label, `${subject.id} requires a label.`);
    subjectsById.set(subject.id, { category, label });
  }

  const configurationIds = validateUniqueIds(value.configurations, "configuration");
  const configurationsById = new Map();
  for (const configuration of value.configurations) {
    const category = requireText(configuration.category, `${configuration.id} requires a category.`);
    const label = requireText(configuration.label, `${configuration.id} requires a label.`);
    configurationsById.set(configuration.id, { category, label });
  }

  const linkedSubjects = new Set();
  for (const relationship of value.relationships) {
    requireCondition(isRecord(relationship), "Every relationship must be an object.");
    requireCondition(relationship.kind === INSTANCE_OF_RELATIONSHIP, "Only explicit instanceOf relationships are supported in v2.");
    requireCondition(subjectIds.has(relationship.subjectId), `${relationship.subjectId ?? "Missing subject"} is not an exported subject.`);
    requireCondition(configurationIds.has(relationship.configurationId), `${relationship.configurationId ?? "Missing configuration"} is not an exported configuration.`);
    requireCondition(!linkedSubjects.has(relationship.subjectId), `${relationship.subjectId} has more than one configuration relationship.`);
    requireCondition(
      subjectsById.get(relationship.subjectId).category === configurationsById.get(relationship.configurationId).category,
      `${relationship.subjectId} and ${relationship.configurationId} have different categories.`,
    );
    linkedSubjects.add(relationship.subjectId);
  }

  const documentIds = validateUniqueIds(value.documents, "document");
  const documentsById = new Map();
  for (const document of value.documents) {
    requireText(document.name, `${document.id} requires a document name.`);
    requireCondition(Number.isSafeInteger(document.size) && document.size > 0, `${document.id} size must be a positive integer.`);
    requireCondition(Number.isSafeInteger(document.pageCount) && document.pageCount > 0, `${document.id} pageCount must be a positive integer.`);
    requireCondition(typeof document.sha256 === "string" && SHA256_PATTERN.test(document.sha256), `${document.id} SHA-256 fingerprint is invalid.`);
    documentsById.set(document.id, document);
  }

  validateUniqueIds(value.occurrences, "occurrence");
  const representedSubjects = new Set();
  for (const occurrence of value.occurrences) {
    requireCondition(subjectIds.has(occurrence.subjectId), `${occurrence.id} links to an unknown subject.`);
    const document = documentsById.get(occurrence.documentId);
    requireCondition(documentIds.has(occurrence.documentId), `${occurrence.id} links to an unknown document.`);
    requireCondition(
      Number.isSafeInteger(occurrence.page) && occurrence.page >= 1 && occurrence.page <= document.pageCount,
      `${occurrence.id} has an invalid page number for ${occurrence.documentId}.`,
    );
    validateGeometry(occurrence.geometry, occurrence.id);
    representedSubjects.add(occurrence.subjectId);
  }
  for (const subjectId of subjectIds) {
    requireCondition(representedSubjects.has(subjectId), `${subjectId} has no exported source occurrence.`);
  }

  validateUniqueIds(relatedObjects, "related object");
  for (const related of relatedObjects) {
    requireCondition(!subjectIds.has(related.id), `${related.id} is both a subject and a related object.`);
    requireText(related.category, `${related.id} requires a category.`);
    requireText(related.label, `${related.id} requires a label.`);
  }
  const relatedIds = new Set(relatedObjects.map((related) => related.id));
  validateUniqueIds(objectRelations, "object relation");
  const usedRelatedIds = new Set();
  for (const relation of objectRelations) {
    requireCondition(isRelationType(relation.type), `${relation.id} has an unsupported relation type.`);
    const ends = [relation.from, relation.to];
    requireCondition(ends.every((id) => subjectIds.has(id) || relatedIds.has(id)), `${relation.id} links to an object that is not exported.`);
    requireCondition(ends.some((id) => subjectIds.has(id)), `${relation.id} does not touch an exported subject.`);
    requireCondition(relation.from !== relation.to, `${relation.id} relates an object to itself.`);
    requireCondition(typeof relation.label === "string", `${relation.id} label must be text.`);
    requireCondition(relation.origin === undefined || RELATION_ORIGINS.includes(relation.origin), `${relation.id} has an unsupported origin.`);
    ends.filter((id) => relatedIds.has(id)).forEach((id) => usedRelatedIds.add(id));
  }
  for (const id of relatedIds) {
    requireCondition(usedRelatedIds.has(id), `${id} is exported but no relation uses it.`);
  }

  validateUniqueIds(notes, "note");
  for (const note of notes) {
    requireCondition(["object", "occurrence"].includes(note.scope), `${note.id} has an unsupported exported note scope.`);
    requireCondition(subjectIds.has(note.subjectId), `${note.id} links to an unknown subject.`);
    if (note.scope === "occurrence") {
      const sourceOccurrence = value.occurrences.find((occurrence) => occurrence.id === note.occurrenceId);
      requireCondition(sourceOccurrence, `${note.id} links to an unknown occurrence.`);
      requireCondition(sourceOccurrence.subjectId === note.subjectId, `${note.id} occurrence belongs to a different subject.`);
    } else {
      requireCondition(note.occurrenceId === null, `${note.id} object note cannot reference an occurrence.`);
    }
    requireText(note.text, `${note.id} requires text.`);
    requireCondition(typeof note.createdAt === "string" && !Number.isNaN(Date.parse(note.createdAt)), `${note.id} has an invalid createdAt timestamp.`);
    requireCondition(typeof note.updatedAt === "string" && !Number.isNaN(Date.parse(note.updatedAt)), `${note.id} has an invalid updatedAt timestamp.`);
  }

  return {
    format: OBJECT_EVIDENCE_FORMAT,
    exportedAt: value.exportedAt,
    producer: { name: "Object-Centric Drawing", projectFormat: value.producer.projectFormat },
    subjects: value.subjects.map((subject) => ({
      id: subject.id,
      kind: PHYSICAL_INSTANCE_KIND,
      category: subject.category.trim(),
      label: subject.label.trim(),
    })),
    configurations: value.configurations.map((configuration) => ({
      id: configuration.id,
      category: configuration.category.trim(),
      label: configuration.label.trim(),
    })),
    relationships: value.relationships.map((relationship) => ({
      kind: INSTANCE_OF_RELATIONSHIP,
      subjectId: relationship.subjectId,
      configurationId: relationship.configurationId,
    })),
    documents: value.documents.map(cloneDocument),
    occurrences: value.occurrences.map((occurrence) => ({
      id: occurrence.id,
      subjectId: occurrence.subjectId,
      documentId: occurrence.documentId,
      page: occurrence.page,
      geometry: cloneGeometry(occurrence.geometry),
    })),
    notes: notes.map((note) => ({
      id: note.id,
      scope: note.scope,
      subjectId: note.subjectId,
      occurrenceId: note.occurrenceId ?? null,
      text: note.text.trim(),
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
    })),
    relatedObjects: relatedObjects.map((related) => ({
      id: related.id,
      category: related.category.trim(),
      label: related.label.trim(),
    })),
    objectRelations: objectRelations.map((relation) => ({
      id: relation.id,
      type: relation.type,
      from: relation.from,
      to: relation.to,
      label: relation.label.trim(),
      ...(relation.side ? { side: relation.side } : {}),
      ...(relation.origin ? { origin: relation.origin } : {}),
    })),
  };
}

export function createObjectEvidencePackage({
  documents,
  objects,
  occurrences,
  notes = [],
  relations = [],
  selectedObjectIds,
  configurations = [],
  relationships = [],
  exportedAt = new Date().toISOString(),
}) {
  requireCondition(Array.isArray(selectedObjectIds) && selectedObjectIds.length > 0, "Select at least one object for export.");
  const selectedIds = new Set(selectedObjectIds);
  requireCondition(selectedIds.size === selectedObjectIds.length, "Selected object IDs must be unique.");
  const objectsById = new Map(objects.map((object) => [object.id, object]));
  for (const objectId of selectedIds) {
    requireCondition(objectsById.has(objectId), `Unknown selected object: ${objectId}.`);
  }

  const selectedOccurrences = occurrences.filter((occurrence) => selectedIds.has(occurrence.objectId));
  const representedObjectIds = new Set(selectedOccurrences.map((occurrence) => occurrence.objectId));
  for (const objectId of selectedIds) {
    requireCondition(representedObjectIds.has(objectId), `${objectId} has no exported source occurrence.`);
  }
  const referencedDocumentIds = new Set(selectedOccurrences.map((occurrence) => occurrence.documentId));
  const selectedDocuments = documents.filter((document) => referencedDocumentIds.has(document.id));
  const selectedRelationships = relationships.filter((relationship) => selectedIds.has(relationship.subjectId));
  const referencedConfigurationIds = new Set(selectedRelationships.map((relationship) => relationship.configurationId));
  const selectedConfigurations = configurations.filter((configuration) => referencedConfigurationIds.has(configuration.id));
  // Relations touching a subject travel with it. The object at the other end
  // comes as identity only; its drawings stay out of this subject's evidence.
  const subjectRelations = relations.filter((relation) => selectedIds.has(relation.from) || selectedIds.has(relation.to));
  const relatedIds = new Set(subjectRelations
    .flatMap((relation) => [relation.from, relation.to])
    .filter((id) => !selectedIds.has(id)));

  return validateObjectEvidencePackage({
    format: OBJECT_EVIDENCE_FORMAT,
    exportedAt,
    producer: { name: "Object-Centric Drawing", projectFormat: "objdraw-project-v7" },
    subjects: selectedObjectIds.map((objectId) => {
      const object = objectsById.get(objectId);
      return {
        id: object.id,
        kind: PHYSICAL_INSTANCE_KIND,
        category: object.category,
        label: object.label,
      };
    }),
    configurations: selectedConfigurations,
    relationships: selectedRelationships,
    documents: selectedDocuments,
    occurrences: selectedOccurrences.map((occurrence) => ({
      id: occurrence.id,
      subjectId: occurrence.objectId,
      documentId: occurrence.documentId,
      page: occurrence.page,
      geometry: occurrence.geometry ?? (
        occurrence.geometryType === "polygon"
          ? { type: "polygon", points: occurrence.points }
          : { type: occurrence.geometryType ?? "rectangle", bounds: occurrence.bounds }
      ),
    })),
    notes: notes
      .map((note) => {
        if (note.scope === "object" && selectedIds.has(note.objectId)) {
          return { ...note, subjectId: note.objectId };
        }
        if (note.scope === "occurrence") {
          const occurrence = selectedOccurrences.find((entry) => entry.id === note.occurrenceId);
          if (occurrence) {
            return { ...note, subjectId: occurrence.objectId };
          }
        }
        return null;
      })
      .filter(Boolean)
      .map((note) => ({
        id: note.id,
        scope: note.scope,
        subjectId: note.subjectId,
        occurrenceId: note.occurrenceId,
        text: note.text,
        createdAt: note.createdAt,
        updatedAt: note.updatedAt,
      })),
    relatedObjects: objects
      .filter((object) => relatedIds.has(object.id))
      .map((object) => ({ id: object.id, category: object.category, label: object.label })),
    objectRelations: subjectRelations,
  });
}
