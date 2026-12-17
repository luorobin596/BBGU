import type { CaseStore } from "../records/store.js";

// Public sources are checked by the host. Check any supplied identity against
// the locally confirmed record when the code is already known.
export function checkKnownInstitution(store: CaseStore, supplied: {
  code?: string; name?: string; city?: string; district?: string; kind?: "medical" | "other";
}) {
  if (!supplied.code) return;
  const known = store.findInstitutionByCode(supplied.code);
  if (!known) return;
  const kind = known.category === "醫事機構" ? "medical" : "other";
  if ((supplied.name && supplied.name !== known.name && !known.aliases.includes(supplied.name)) ||
      (supplied.city && supplied.city !== known.city) ||
      (supplied.district && supplied.district !== known.district) ||
      (supplied.kind && supplied.kind !== kind)) throw Error("institution_conflict");
}

export function checkKnownInstitutions(store: CaseStore, supplied: readonly {
  code?: string; name?: string; city?: string; district?: string; kind?: "medical" | "other";
}[]) {
  for (const institution of supplied) checkKnownInstitution(store, institution);
}
