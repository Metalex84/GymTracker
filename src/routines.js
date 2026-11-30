export const ROUTINE_NAME_MAX = 80;

export function routineName(value) {
  return typeof value === 'string' ? value.trim().slice(0, ROUTINE_NAME_MAX) : '';
}

// Solo los valores planificados: nunca IDs de sesión ni marcas de realización.
export function copyRoutineExercises(exercises) {
  if (!Array.isArray(exercises)) return [];
  const seen = new Set();
  const value = (v) => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) ? v : '';
  return exercises.flatMap((e) => {
    if (!e || typeof e.slug !== 'string' || !e.slug || seen.has(e.slug) || !Array.isArray(e.sets)) return [];
    const sets = e.sets.filter((s) => s && typeof s === 'object' && !Array.isArray(s))
      .map((s) => ({ w: value(s.w), r: value(s.r) }));
    if (!sets.length) return [];
    seen.add(e.slug);
    return [{ slug: e.slug, sets }];
  });
}

export function normalizeRoutines(raw) {
  if (!Array.isArray(raw)) return [];
  const ids = new Set();
  return raw.flatMap((r) => {
    if (!r || typeof r.id !== 'string' || !r.id || ids.has(r.id)) return [];
    const name = routineName(r.name);
    const exercises = copyRoutineExercises(r.exercises);
    if (!name || !exercises.length) return [];
    ids.add(r.id);
    return [{ id: r.id, name, exercises }];
  });
}
