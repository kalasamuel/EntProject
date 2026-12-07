export const SKILL_STATUS_LABELS = {
  demonstrated: "Shown",
  partially_demonstrated: "Partly shown",
  not_demonstrated: "Not shown yet",
};

export const EVIDENCE_LABELS = {
  practical: "Practical work",
  observation: "Seen by the lecturer",
};

export function evidenceLabel(type) {
  return EVIDENCE_LABELS[type] || "Recorded by the lecturer";
}
