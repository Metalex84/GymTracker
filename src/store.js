import { normalizeProfile } from './profile.js';
import { normalizeRoutines } from './routines.js';

// La clave original se conserva exclusivamente para el modo invitado.
const KEY = 'gym-tracker:v1';
export const defaults = () => ({
  workout: null, // entreno en curso
  history: [], // entrenos terminados, el más reciente primero
  routines: [], // plantillas favoritas, independientes de las sesiones
  settings: { rest: 90, exerciseView: 'grid' },
  profile: normalizeProfile(),
});

export function normalize(raw = {}) {
  const d = defaults();
  return {
    workout: raw?.workout ?? d.workout,
    history: Array.isArray(raw?.history) ? raw.history : d.history,
    routines: normalizeRoutines(raw?.routines),
    settings: {
      ...d.settings, ...(raw?.settings || {}),
      exerciseView: raw?.settings?.exerciseView === 'list' ? 'list' : 'grid',
    },
    profile: normalizeProfile(raw?.profile),
  };
}

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export const load = () => normalize(read(KEY));
export const save = (state) => write(KEY, state);
export const loadAccount = (id) => read(`${KEY}:account:${id}`);
export const saveAccount = (id, value) => write(`${KEY}:account:${id}`, value);
export const hasProgress = (state) => !!state.workout || state.history.length > 0 || (state.routines?.length ?? 0) > 0;

export function mergeLocal(remote, local) {
  remote = normalize(remote);
  local = normalize(local);
  const ids = new Set(remote.history.map((w) => w.id));
  const routineIds = new Set(remote.routines.map((r) => r.id));
  return normalize({
    ...remote,
    workout: remote.workout || local.workout,
    history: [...remote.history, ...local.history.filter((w) => !ids.has(w.id))]
      .sort((a, b) => b.date - a.date),
    routines: [...remote.routines, ...local.routines.filter((r) => !routineIds.has(r.id))],
  });
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
