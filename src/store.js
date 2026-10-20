import { normalizeProfile } from './profile.js';

// La clave original se conserva exclusivamente para el modo invitado.
const KEY = 'gym-tracker:v1';
export const defaults = () => ({
  workout: null, // entreno en curso
  history: [], // entrenos terminados, el más reciente primero
  settings: { rest: 90, exerciseView: 'grid' },
  profile: normalizeProfile(),
});

export function normalize(raw = {}) {
  const d = defaults();
  return {
    workout: raw?.workout ?? d.workout,
    history: Array.isArray(raw?.history) ? raw.history : d.history,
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
export const hasProgress = (state) => !!state.workout || state.history.length > 0;

export function mergeLocal(remote, local) {
  const ids = new Set(remote.history.map((w) => w.id));
  return normalize({
    ...remote,
    workout: remote.workout || local.workout,
    history: [...remote.history, ...local.history.filter((w) => !ids.has(w.id))]
      .sort((a, b) => b.date - a.date),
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
