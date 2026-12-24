import { copyRoutineExercises, routineName } from './routines.js';

export const PENDING_KEY = 'gym-tracker:pending-import';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_AGE = 30 * 24 * 3600 * 1000;

// Guarda el token del enlace (?import=) y lo quita de la URL. Se usa localStorage para que
// sobreviva al registro con confirmación por correo, que abre otra pestaña.
export function capturePendingImport(win = window) {
  const url = new URL(win.location.href);
  const id = url.searchParams.get('import');
  if (id === null) return;
  url.searchParams.delete('import');
  win.history.replaceState(win.history.state, '', url.pathname + url.search + url.hash);
  if (!UUID.test(id)) return;
  try { win.localStorage.setItem(PENDING_KEY, JSON.stringify({ id: id.toLowerCase(), at: Date.now() })); } catch {}
}

export function pendingImport(win = window) {
  try {
    const value = JSON.parse(win.localStorage.getItem(PENDING_KEY) || 'null');
    if (value && UUID.test(value.id) && Date.now() - value.at < MAX_AGE) return value.id;
  } catch {}
  clearPendingImport(win);
  return null;
}

export function clearPendingImport(win = window) {
  try { win.localStorage.removeItem(PENDING_KEY); } catch {}
}

export const sharedRoutineId = (shareId) => `shared-${shareId}`;

// Añade la rutina recibida como copia independiente; idempotente por ID.
export function addSharedRoutine(state, shareId, raw) {
  const id = sharedRoutineId(shareId);
  const name = routineName(raw?.name);
  const exercises = copyRoutineExercises(raw?.exercises);
  if (!name || !exercises.length) return null;
  if (!state.routines.some((r) => r.id === id)) state.routines.unshift({ id, name, exercises });
  return { id, name, added: true };
}

export const claimErrorMessage = (error) => {
  const text = String(error?.message || '');
  if (text.includes('share_wrong_recipient')) return 'Esta rutina se envió a otro correo. Inicia sesión con la cuenta del destinatario para guardarla.';
  if (text.includes('share_already_used')) return 'Este enlace ya se usó en otra cuenta.';
  if (text.includes('share_not_found')) return 'El enlace de la rutina no existe o ha caducado.';
  return null;
};

export const shareErrorMessage = (error) => {
  const text = String(error?.message || error || '');
  if (text.includes('self_share')) return 'No puedes enviarte una rutina a ti mismo.';
  if (text.includes('invalid_email')) return 'Escribe un correo válido.';
  if (text.includes('invalid_routine')) return 'La rutina no tiene ejercicios válidos.';
  if (text.includes('share_rate_limited')) return 'Has compartido demasiadas rutinas. Espera una hora e inténtalo de nuevo.';
  if (text.includes('not_authenticated')) return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
  return 'No se pudo crear el enlace. Revisa la conexión y la migración SQL.';
};

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,189}\.[^\s@]{2,}$/;
export const validEmail = (email) => EMAIL.test(email) && email.length <= 254;

export function importLink(baseUrl, shareId) {
  const url = new URL(baseUrl);
  url.searchParams.set('import', shareId);
  return url.href;
}

// Enlace mailto: con asunto y cuerpo ya escritos; lo abre el cliente de correo del usuario.
export function mailtoLink({ to, sender, routine, link }) {
  const total = routine.exercises.reduce((n, e) => n + e.sets.length, 0);
  const subject = `${sender} te ha compartido la rutina «${routine.name}»`;
  const body = [
    `${sender} te ha enviado la rutina «${routine.name}» de Gym Tracker`,
    `(${routine.exercises.length} ejercicios · ${total} series).`,
    '',
    'Ábrela para guardarla en tus rutinas favoritas:',
    link,
    '',
    `Si no tienes cuenta, regístrate con este correo (${to}). El enlace caduca en 30 días.`,
  ].join('\n');
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
