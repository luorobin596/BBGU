import type { CaseStore } from "../records/store.js";
import type { Location, LocationKind } from "../records/locations.js";
import { distinctLocationEvidence, sameLocationDetails } from "../records/locations.js";

export type LocationInput = {
  code?: string; locationId?: string; name?: string; city?: string; district?: string;
  kind?: LocationKind; address?: string; optionKey?: string; distinctLocation?: boolean;
};

export class LocationResolutionError extends Error {
  constructor(code: "ambiguous_location" | "institution_conflict", readonly candidates: Location[]) { super(code); }
}

function matchesFields(known: Location, supplied: LocationInput) {
  return (!supplied.code || supplied.code === known.code) && (!supplied.city || supplied.city === known.city) &&
    (!supplied.district || supplied.district === known.district) && (!supplied.kind || supplied.kind === known.kind) &&
    (!supplied.address || supplied.address === known.address) && (!supplied.optionKey || supplied.optionKey === known.optionKey);
}

export function checkKnownInstitution(store: CaseStore, supplied: LocationInput) {
  if (!supplied.code && !supplied.locationId) return;
  if (supplied.locationId && store.findLocationSnapshots(supplied.locationId).some(l =>
    (!supplied.name || l.name === supplied.name) && matchesFields(l, supplied))) return;
  if (supplied.locationId) {
    const location = store.findLocations(supplied.code).find(l => l.locationId === supplied.locationId);
    if (location && matchesFields(location, supplied) && (!supplied.name || location.name === supplied.name)) return;
  }
  const known = store.findSavedLocations({ code: supplied.code, locationId: supplied.locationId });
  if (!known.length) {
    if (supplied.locationId) throw Error("institution_conflict");
    return;
  }
  const matches = known.filter(l => matchesFields(l, supplied) &&
    (!supplied.name || supplied.name === l.name || l.aliases.includes(supplied.name)));
  if (matches.length === 1) return;
  if (matches.length > 1) throw new LocationResolutionError("ambiguous_location", matches);
  if (!supplied.locationId && supplied.code && supplied.name && supplied.city && supplied.district && supplied.kind) {
    const details = { ...supplied, code: supplied.code, name: supplied.name, city: supplied.city,
      district: supplied.district, kind: supplied.kind };
    if (known.every(l => !l.aliases.includes(details.name) && distinctLocationEvidence(l, details) &&
      (l.name !== details.name || supplied.distinctLocation || (l.optionKey && details.optionKey && l.optionKey !== details.optionKey)))) return;
  }
  throw new LocationResolutionError("institution_conflict", known);
}

export function checkKnownInstitutions(store: CaseStore, supplied: readonly LocationInput[]) {
  for (const institution of supplied) checkKnownInstitution(store, institution);
}

// Resolve only a complete identity or an unambiguous saved name. A code is a filter.
export function resolveLocation(store: CaseStore, input: LocationInput) {
  if (input.locationId) {
    const current = store.findLocations(input.code).find(l => l.locationId === input.locationId);
    if (current && current.name === input.name && matchesFields(current, input)) return current;
    const historic = store.findLocationSnapshots(input.locationId).filter(l =>
      l.name === input.name && matchesFields(l, input));
    if (historic.length && new Set(historic.map(l => JSON.stringify([l.name,l.code,l.city,l.district,l.kind,l.address,l.optionKey]))).size === 1)
      return historic[0];
  }
  const saved = store.findSavedLocations(input.code ? { code: input.code } : undefined);
  const named = saved.filter(l => l.name === input.name || (!!input.name && l.aliases.includes(input.name)));
  const matches = named.filter(l => matchesFields(l, input) && (!input.locationId || input.locationId === l.locationId));
  if (matches.length > 1) throw new LocationResolutionError("ambiguous_location", matches);
  if (matches.length === 1) return matches[0];
  if (named.length || input.locationId) {
    const identity = input.locationId ? store.findLocations(input.code).find(l => l.locationId === input.locationId) : undefined;
    if (identity && matchesFields(identity, input) && identity.name === input.name) return identity;
    if (!input.locationId && input.code && input.name && input.city && input.district && input.kind) {
      const details = { code: input.code, name: input.name, city: input.city, district: input.district,
        kind: input.kind, address: input.address, optionKey: input.optionKey };
      if (input.distinctLocation && named.every(l => l.name === input.name && distinctLocationEvidence(l, details))) return;
    }
    throw new LocationResolutionError("institution_conflict", named.length ? named : saved);
  }
  if (!input.code || !input.name || !input.city || !input.district || !input.kind) return;
  const details = { code: input.code, name: input.name, city: input.city, district: input.district, kind: input.kind,
    ...(input.address ? { address: input.address } : {}), ...(input.optionKey ? { optionKey: input.optionKey } : {}) };
  const known = store.findLocations(input.code);
  const exact = known.filter(l => sameLocationDetails(l, details));
  if (exact.length > 1) throw new LocationResolutionError("ambiguous_location", exact);
  if (exact.length) return exact[0];
  if (known.some(l => !distinctLocationEvidence(l, details) ||
      (l.name === details.name && !input.distinctLocation && !(l.optionKey && details.optionKey && l.optionKey !== details.optionKey))) ||
      saved.some(l => l.aliases.includes(details.name)))
    throw new LocationResolutionError("institution_conflict", known);
}
