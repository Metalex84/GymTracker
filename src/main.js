import './style.css';
import manifest from '@bryllim/workout-guide/manifest.json';
import { getAssetUrl } from '@bryllim/workout-guide';
import { defaults, save } from './store.js';
import { createAccountUI } from './account.js';
import { bindProfileUI, profileView } from './profile-ui.js';
import { exerciseNamesEs, exerciseAliasesEs } from './exercises-es.js';
import { copyRoutineExercises, routineName, ROUTINE_NAME_MAX } from './routines.js';

/* ------------------------------------------------------------------ */
/* Datos del catálogo                                                  */
/* ------------------------------------------------------------------ */

const ES = {
  muscle: {
    Chest: 'Pecho', Shoulders: 'Hombros', 'Rear Delts': 'Deltoides posterior', 'Upper Back': 'Espalda alta',
    Back: 'Espalda', Lats: 'Dorsales', 'Lower Back': 'Lumbar', Biceps: 'Bíceps', Triceps: 'Tríceps',
    Forearms: 'Antebrazos', Quads: 'Cuádriceps', Hamstrings: 'Isquiotibiales', Glutes: 'Glúteos',
    Calves: 'Gemelos', Core: 'Core', Abs: 'Abdominales', 'Posterior Chain': 'Cadena posterior',
    Grip: 'Agarre', Traps: 'Trapecios', Neck: 'Cuello',
  },
  equipment: {
    Barbell: 'Barra', Dumbbell: 'Mancuerna', Machine: 'Máquina', Cable: 'Polea',
    Bodyweight: 'Peso corporal', Kettlebell: 'Kettlebell', Band: 'Banda elástica', Other: 'Otro',
  },
};
const tr = (kind, key) => ES[kind][key] || key;
const normalizeSearch = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const EX = manifest.map((e) => ({
  slug: e.slug,
  name: e.name,
  nameEs: exerciseNamesEs[e.slug] || e.name,
  aliasesEs: exerciseAliasesEs[e.slug] || [],
  type: e.exerciseType || 'weight_reps',
  equipment: e.equipment || '',
  muscle: e.primaryMuscle || '',
  secondary: e.secondaryMuscles || [],
  stretch: !!e.isStretch,
}));
const bySlug = new Map(EX.map((e) => [e.slug, e]));
const MUSCLES = [...new Set(EX.map((e) => e.muscle).filter(Boolean))].sort((a, b) => tr('muscle', a).localeCompare(tr('muscle', b), 'es'));
const EQUIPMENT = [...new Set(EX.map((e) => e.equipment).filter(Boolean))].sort((a, b) => tr('equipment', a).localeCompare(tr('equipment', b), 'es'));

const frameUrl = (slug, i) => getAssetUrl(slug, i);
const FRAME_SEQ = [1, 2, 3, 2];

/** Columnas de registro según el tipo de ejercicio. */
function fieldsFor(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('duration') || t.includes('time')) return [{ k: 'r', label: 'Seg' }];
  if (t === 'bodyweight_reps') return [{ k: 'r', label: 'Reps' }];
  if (t === 'assisted_bodyweight') return [{ k: 'w', label: 'Asist. kg' }, { k: 'r', label: 'Reps' }];
  return [{ k: 'w', label: 'Kg' }, { k: 'r', label: 'Reps' }];
}
const usesWeight = (type) => fieldsFor(type).some((f) => f.k === 'w') && String(type) !== 'assisted_bodyweight';

/* ------------------------------------------------------------------ */
/* Estado                                                              */
/* ------------------------------------------------------------------ */

const S = defaults();
let account;
const ui = { tab: 'catalog', q: '', muscle: '', includeSecondary: false, equipment: '', hideStretch: false, modal: null, routineEditor: null, shareEditor: null, progress: '', timer: null };

const persist = () => {
  if (account.isGuest) {
    const saved = save(S);
    if (!saved) toast('No se pudo guardar en este navegador');
    return saved;
  }
  return account.save(S);
};
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);


/* ------------------------------------------------------------------ */
/* Lógica de entrenamiento                                             */
/* ------------------------------------------------------------------ */

function lastSession(slug) {
  for (const w of S.history) {
    const ex = w.exercises.find((e) => e.slug === slug);
    if (ex && ex.sets.length) return { date: w.date, sets: ex.sets };
  }
  return null;
}

/* ---------- Rutinas favoritas ---------- */

function routinesView() {
  return `
    <h1>Rutinas favoritas</h1>
    <p class="muted">Guarda tus combinaciones de ejercicios y carga todas sus series en un nuevo entreno.</p>
    <div class="row routine-actions">
      <button class="btn primary" data-act="go-catalog">Elegir ejercicios para una rutina</button>
      ${S.workout?.exercises.length ? '<button class="btn" data-act="save-routine">Guardar entreno actual como rutina</button>' : ''}
    </div>
    ${S.routines.length ? S.routines.map((r) => `
      <section class="panel routine-card">
        <h2>${esc(r.name)}</h2>
        <p class="muted small">${r.exercises.length} ejercicio${r.exercises.length === 1 ? '' : 's'} · ${r.exercises.reduce((n, e) => n + e.sets.length, 0)} series</p>
        <ol>${r.exercises.map((e) => {
          const ex = bySlug.get(e.slug);
          return `<li><b>${esc(ex ? ex.name : e.slug)}</b> <span class="muted small">· ${e.sets.length} series</span>
            <div class="muted small">${e.sets.map((s) => ex ? setText(ex, s) : `${esc(s.w)}×${esc(s.r)}`).join(' · ')}</div></li>`;
        }).join('')}</ol>
        <div class="row">
          <button class="btn primary" data-act="load-routine" data-id="${esc(r.id)}">Cargar en nuevo entreno</button>
          <button class="btn" data-act="rename-routine" data-id="${esc(r.id)}">Renombrar</button>
          ${account.canShare ? `<button class="btn" data-act="share-routine" data-id="${esc(r.id)}">Compartir por correo</button>` : ''}
          <button class="btn ghost danger" data-act="delete-routine" data-id="${esc(r.id)}">Eliminar</button>
        </div>
      </section>`).join('') : `<div class="panel empty">Todavía no tienes rutinas favoritas.<br/>Añade ejercicios al entreno y pulsa «Guardar como rutina», o guarda una sesión desde Progreso. No necesitas marcar series como hechas.</div>`}`;
}

function startWorkout() {
  if (!S.workout) S.workout = { id: uid(), startedAt: Date.now(), exercises: [] };
}

function addExercise(slug) {
  startWorkout();
  if (S.workout.exercises.some((e) => e.slug === slug)) {
    toast('Ya está en tu entreno');
    return;
  }
  const last = lastSession(slug);
  const sets = last
    ? last.sets.map((s) => ({ w: s.w ?? '', r: s.r ?? '', done: false }))
    : [0, 1, 2].map(() => ({ w: '', r: '', done: false }));
  S.workout.exercises.push({ slug, sets });
  persist();
  toast('Añadido al entreno');
  renderTabs();
}

function volumeOf(sets) {
  return sets.reduce((a, s) => a + num(s.w) * num(s.r), 0);
}

function e1rm(s) {
  const w = num(s.w), r = num(s.r);
  return w > 0 && r > 0 ? w * (1 + r / 30) : 0;
}

function finishWorkout() {
  const w = S.workout;
  if (!w) return;
  const exercises = w.exercises
    .map((e) => ({ slug: e.slug, sets: e.sets.filter((s) => s.done).map((s) => ({ w: s.w, r: s.r })) }))
    .filter((e) => e.sets.length);
  if (!exercises.length) {
    toast('Marca al menos una serie como hecha');
    return;
  }
  S.history.unshift({ id: w.id, date: Date.now(), duration: Date.now() - w.startedAt, exercises });
  S.workout = null;
  ui.timer = null;
  persist();
  ui.tab = 'history';
  toast('Entreno guardado');
  render();
}

function repeatLastWorkout() {
  const last = S.history[0];
  if (!last?.exercises.length) {
    toast('Todavía no has guardado ningún entreno');
    return;
  }
  if (last.exercises.some((e) => !bySlug.has(e.slug))) {
    toast('El último entreno contiene ejercicios no disponibles en el catálogo');
    return;
  }
  if (S.workout && !confirm('¿Reemplazar el entreno en curso por el último entrenamiento? Se perderá lo anotado en la sesión actual.')) return;
  S.workout = {
    id: uid(), startedAt: Date.now(),
    exercises: last.exercises.map((e) => ({
      slug: e.slug,
      sets: e.sets.map((s) => ({ w: s.w ?? '', r: s.r ?? '', done: false })),
    })),
  };
  ui.timer = null;
  const saved = persist();
  ui.tab = 'workout';
  render();
  if (saved) toast('Último entrenamiento cargado');
}

function openRoutineEditor(mode, id) {
  const source = mode === 'rename' ? S.routines.find((r) => r.id === id)
    : mode === 'history' ? S.history.find((w) => w.id === id) : S.workout;
  if (!source) return;
  if (mode !== 'rename' && (!source.exercises.length || source.exercises.some((e) => !e.sets.length))) {
    toast('Añade ejercicios y al menos una serie por ejercicio');
    return;
  }
  ui.modal = null;
  ui.routineEditor = { mode, id };
  renderModal();
  document.getElementById('routine-name')?.focus();
}

function loadRoutine(id) {
  const routine = S.routines.find((r) => r.id === id);
  if (!routine) return;
  if (routine.exercises.some((e) => !bySlug.has(e.slug))) {
    toast('La rutina contiene ejercicios no disponibles en el catálogo');
    return;
  }
  if (S.workout && !confirm('¿Reemplazar el entreno en curso por esta rutina? Se perderá lo anotado en la sesión actual.')) return;
  S.workout = {
    id: uid(), startedAt: Date.now(),
    exercises: copyRoutineExercises(routine.exercises).map((e) => ({
      ...e, sets: e.sets.map((s) => ({ ...s, done: false })),
    })),
  };
  ui.timer = null;
  const saved = persist();
  ui.tab = 'workout';
  render();
  if (saved) toast('Rutina cargada en un nuevo entreno');
}

/** Serie temporal de progreso para un ejercicio, de más antiguo a más reciente. */
function progressFor(slug) {
  const ex = bySlug.get(slug);
  const weighted = ex && usesWeight(ex.type);
  const pts = [];
  for (const w of [...S.history].reverse()) {
    const e = w.exercises.find((x) => x.slug === slug);
    if (!e) continue;
    const y = weighted ? Math.max(0, ...e.sets.map(e1rm)) : Math.max(0, ...e.sets.map((s) => num(s.r)));
    if (y > 0) pts.push({ x: w.date, y });
  }
  return { pts, weighted };
}

/* ------------------------------------------------------------------ */
/* Vistas                                                              */
/* ------------------------------------------------------------------ */

const app = document.getElementById('app');

function render() {
  const allowed = account?.allowed();
  app.innerHTML = `
    <header class="top"><div class="wrap">
      <div class="brand">Gym<span>Tracker</span></div>
      ${allowed ? '<nav class="tabs" id="tabs"></nav>' : ''}
    </div></header>
    <div class="wrap" id="account-root">${account?.html() || ''}</div>
    <main class="wrap" id="workspace" ${account?.locked() ? 'inert' : ''}><div id="view"></div></main>
    <div id="modal-root"></div>`;
  if (allowed) {
    renderTabs();
    renderView();
    if (!account.locked()) renderModal();
  }
  renderTimer();
}

function renderTabs() {
  const el = document.getElementById('tabs');
  if (!el) return;
  const count = S.workout ? S.workout.exercises.length : 0;
  const tabs = [
    ['catalog', 'Ejercicios', 0],
    ['workout', 'Entreno', count],
    ['routines', 'Rutinas', 0],
    ['history', 'Progreso', 0],
    ['profile', 'Perfil', 0],
  ];
  el.innerHTML = tabs
    .map(([id, label, n]) => `<button data-act="tab" data-id="${id}" class="${ui.tab === id ? 'on' : ''}">${label}${n ? `<span class="badge">${n}</span>` : ''}</button>`)
    .join('');
}

function renderView() {
  const el = document.getElementById('view');
  if (ui.tab === 'catalog') el.innerHTML = catalogView();
  else if (ui.tab === 'workout') el.innerHTML = workoutView();
  else if (ui.tab === 'routines') el.innerHTML = routinesView();
  else if (ui.tab === 'profile') el.innerHTML = profileView(S, account.isGuest);
  else el.innerHTML = historyView();
  if (ui.tab === 'catalog') renderGrid();
}

/* ---------- Catálogo ---------- */

function catalogView() {
  return `
    <h1>Ejercicios</h1>
    <div class="filters">
      <div class="search-controls">
        <input type="search" id="q" placeholder="Buscar ejercicio…" value="${esc(ui.q)}" autocomplete="off" />
        <button type="button" class="btn" data-act="clear-filters">Limpiar filtros</button>
      </div>
      <select id="f-muscle"><option value="">Todos los músculos principales</option>
        ${MUSCLES.map((m) => `<option value="${esc(m)}" ${ui.muscle === m ? 'selected' : ''}>${esc(tr('muscle', m))}</option>`).join('')}
      </select>
      <label class="check small"><input type="checkbox" id="f-secondary" ${ui.includeSecondary ? 'checked' : ''} /> Incluir músculos secundarios</label>
      <select id="f-equip"><option value="">Todo el equipamiento</option>
        ${EQUIPMENT.map((m) => `<option value="${esc(m)}" ${ui.equipment === m ? 'selected' : ''}>${esc(tr('equipment', m))}</option>`).join('')}
      </select>
      <label class="check small"><input type="checkbox" id="f-stretch" ${ui.hideStretch ? 'checked' : ''} /> Ocultar estiramientos</label>
    </div>
    <div class="row small muted">
      <span id="count"></span>
    </div>
    <div class="grid ${S.settings.exerciseView === 'list' ? 'exercise-list' : ''}" id="grid"></div>
    ${creditHtml()}`;
}

function filtered() {
  const q = normalizeSearch(ui.q.trim());
  return EX.filter((e) => {
    if (ui.muscle && e.muscle !== ui.muscle && !(ui.includeSecondary && e.secondary.includes(ui.muscle))) return false;
    if (ui.equipment && e.equipment !== ui.equipment) return false;
    if (ui.hideStretch && e.stretch) return false;
    if (!q) return true;
    const hay = normalizeSearch(`${e.name} ${e.nameEs} ${e.aliasesEs.join(' ')} ${e.muscle} ${tr('muscle', e.muscle)} ${e.equipment} ${tr('equipment', e.equipment)}`);
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}

function renderGrid() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  const list = filtered();
  document.getElementById('count').textContent = `${list.length} ejercicio${list.length === 1 ? '' : 's'}`;
  grid.innerHTML = list.length
    ? list
        .map(
          (e) => `
      <button class="card" data-act="open" data-slug="${esc(e.slug)}">
        <img class="thumb" data-slug="${esc(e.slug)}" loading="lazy" alt="${esc(e.name)}" src="${esc(frameUrl(e.slug, 1))}" />
        <div class="meta"><div class="name">${esc(e.name)}</div>
        <div class="muted small">${esc(tr('muscle', e.muscle))} · ${esc(tr('equipment', e.equipment))}</div></div>
      </button>`
        )
        .join('')
    : '<div class="empty" style="grid-column:1/-1">No hay ejercicios con esos filtros.</div>';
}

function creditHtml() {
  return `<footer class="credit">Ilustraciones: paquete <a href="https://bryllim.github.io/workout-guide/" target="_blank" rel="noopener">Workout Guide</a> (Bryl Lim),
    arte original de <a href="https://github.com/everkinetic/data" target="_blank" rel="noopener">Everkinetic</a>,
    licencia <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.</footer>`;
}

/* ---------- Modal de detalle ---------- */

function renderModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (ui.shareEditor) {
    const routine = S.routines.find((r) => r.id === ui.shareEditor.id);
    const { busy, result } = ui.shareEditor;
    const off = busy ? 'disabled' : '';
    root.innerHTML = `
      <div class="backdrop" data-act="close"><div class="modal" data-act="noop" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <h2 id="share-title">Compartir «${esc(routine?.name)}»</h2>
        ${result ? `
          <p class="small" role="status">Enlace creado para <b>${esc(result.email)}</b>. Ábrelo en tu programa de correo y envíalo.</p>
          <div class="row">
            <a id="share-mailto" class="btn primary" href="${esc(result.mailto)}" data-act="noop">Abrir en mi correo</a>
            <button class="btn" type="button" data-act="copy-share-link">Copiar enlace</button>
            <button class="btn ghost" type="button" data-act="close">Cerrar</button>
          </div>
          <input id="share-link" class="share-link" readonly value="${esc(result.link)}" aria-label="Enlace de importación" />
          <p class="muted small">Al abrir el enlace con la cuenta de ese correo, la rutina se guarda en sus favoritas. Caduca en 30 días.</p>`
        : `
          <p class="muted small">Se creará un enlace y se abrirá tu programa de correo con el mensaje ya escrito. Al abrirlo con su cuenta, la rutina se guardará en sus favoritas; si no tiene cuenta, podrá registrarse con ese correo. Recibe una copia: tus cambios posteriores no le afectarán.</p>
          <form id="share-form" class="routine-form">
            <label for="share-email">Correo del destinatario</label>
            <input id="share-email" name="email" type="email" required maxlength="254" autocomplete="email" placeholder="nombre@ejemplo.com" ${off} />
            <p id="share-error" class="error small" role="alert"></p>
            <div class="row">
              <button class="btn primary" type="submit" ${off}>${busy ? 'Creando enlace…' : 'Crear enlace y abrir correo'}</button>
              <button class="btn" type="button" data-act="close" ${off}>Cancelar</button>
            </div>
          </form>`}
      </div></div>`;
    return;
  }
  if (ui.routineEditor) {
    const { mode, id } = ui.routineEditor;
    const routine = mode === 'rename' && S.routines.find((r) => r.id === id);
    root.innerHTML = `
      <div class="backdrop" data-act="close"><div class="modal" data-act="noop" role="dialog" aria-modal="true" aria-labelledby="routine-title">
        <h2 id="routine-title">${mode === 'rename' ? 'Renombrar rutina' : 'Guardar como rutina favorita'}</h2>
        <p class="muted small">Conserva los ejercicios, su orden y las series con sus pesos y repeticiones, sin marcarlas como hechas.</p>
        <form id="routine-form" class="routine-form">
          <label for="routine-name">Nombre de la rutina</label>
          <input id="routine-name" name="name" required maxlength="${ROUTINE_NAME_MAX}" autocomplete="off" placeholder="Por ejemplo: Pecho y tríceps" value="${esc(routine ? routine.name : '')}" />
          <p id="routine-error" class="error small" role="alert"></p>
          <div class="row">
            <button class="btn primary" type="submit">Guardar rutina</button>
            <button class="btn" type="button" data-act="close">Cancelar</button>
          </div>
        </form>
      </div></div>`;
    return;
  }
  const e = ui.modal && bySlug.get(ui.modal);
  if (!e) {
    root.innerHTML = '';
    return;
  }
  const last = lastSession(e.slug);
  const inWorkout = S.workout && S.workout.exercises.some((x) => x.slug === e.slug);
  root.innerHTML = `
    <div class="backdrop" data-act="close"><div class="modal" data-act="noop">
      <img class="thumb anim" data-slug="${esc(e.slug)}" alt="${esc(e.name)}" src="${esc(frameUrl(e.slug, 1))}" />
      <h2>${esc(e.name)}</h2>
      <div class="chips">
        <span class="chip main">${esc(tr('muscle', e.muscle))}</span>
        ${e.secondary.map((m) => `<span class="chip">${esc(tr('muscle', m))}</span>`).join('')}
        <span class="chip">${esc(tr('equipment', e.equipment))}</span>
        ${e.stretch ? '<span class="chip">Estiramiento</span>' : ''}
      </div>
      ${last ? `<p class="muted small">Última vez (${new Date(last.date).toLocaleDateString('es-ES')}): ${last.sets.map((s) => setText(e, s)).join(' · ')}</p>` : ''}
      <div class="row">
        <button class="btn primary" data-act="add" data-slug="${esc(e.slug)}">${inWorkout ? 'Ya en el entreno' : 'Añadir al entreno'}</button>
        <button class="btn" data-act="close">Cerrar</button>
      </div>
    </div></div>`;
}

function setText(e, s) {
  const f = fieldsFor(e.type).map((x) => x.k);
  if (f.length === 1) return `${fmt(num(s.r))}${String(e.type).toLowerCase().includes('time') || String(e.type).toLowerCase().includes('duration') ? ' s' : ' reps'}`;
  return `${fmt(num(s.w))}×${fmt(num(s.r))}`;
}

/* ---------- Entreno en curso ---------- */

function repeatLastWorkoutButton() {
  return `<button class="btn" data-act="repeat-last-workout" ${S.history.length ? '' : 'disabled'}>Repetir último entrenamiento</button>`;
}

function workoutView() {
  const w = S.workout;
  if (!w || !w.exercises.length) {
    return `
      <h1>Entreno</h1>
      <div class="panel empty">
        <p>${w ? 'Aún no has añadido ejercicios.' : 'No hay ningún entreno en curso.'}</p>
        <button class="btn primary" data-act="go-catalog">Elegir ejercicios</button>
        <button class="btn" data-act="go-routines">Cargar rutina favorita</button>
        ${repeatLastWorkoutButton()}
      </div>${restPrefHtml()}`;
  }
  return `
    <h1>Entreno <span class="muted small" id="elapsed"></span></h1>
    ${w.exercises.map((we, ei) => exerciseCard(we, ei)).join('')}
    <div class="row">
      <button class="btn" data-act="go-catalog">+ Añadir ejercicio</button>
      <button class="btn" data-act="save-routine">Guardar como rutina</button>
      <button class="btn" data-act="go-routines">Cargar rutina</button>
      ${repeatLastWorkoutButton()}
      <span class="spacer"></span>
      <button class="btn danger" data-act="discard">Descartar</button>
      <button class="btn primary" data-act="finish">Terminar entreno</button>
    </div>
    ${restPrefHtml()}`;
}

function restPrefHtml() {
  return `<div class="row small muted" style="margin-top:16px">Descanso entre series:
    ${[60, 90, 120, 180].map((s) => `<button class="btn sm ${S.settings.rest === s ? 'primary' : ''}" data-act="rest" data-s="${s}">${s} s</button>`).join('')}</div>`;
}

function exerciseCard(we, ei) {
  const e = bySlug.get(we.slug);
  if (!e) return '';
  const fields = fieldsFor(e.type);
  const last = lastSession(we.slug);
  return `
  <div class="panel">
    <div class="ex-head">
      <img class="thumb anim" data-slug="${esc(e.slug)}" alt="" src="${esc(frameUrl(e.slug, 1))}" />
      <div><h2>${esc(e.name)}</h2>
        <div class="muted small">${esc(tr('muscle', e.muscle))} · ${esc(tr('equipment', e.equipment))}</div>
        ${last ? `<div class="muted small">Última vez (${new Date(last.date).toLocaleDateString('es-ES')}): ${last.sets.map((s) => setText(e, s)).join(' · ')}</div>` : ''}
      </div>
    </div>
    <table class="sets"><thead><tr><th></th>${fields.map((f) => `<th>${f.label}</th>`).join('')}<th></th></tr></thead><tbody>
      ${we.sets
        .map(
          (s, si) => `<tr class="${s.done ? 'done' : ''}">
        <td class="num">${si + 1}</td>
        ${fields.map((f) => `<td><input inputmode="decimal" data-set data-ei="${ei}" data-si="${si}" data-k="${f.k}" value="${esc(s[f.k])}" placeholder="0" /></td>`).join('')}
        <td class="act"><button class="tick ${s.done ? 'on' : ''}" data-act="toggle" data-ei="${ei}" data-si="${si}" aria-label="Serie hecha">✓</button>
        <button class="x" data-act="del-set" data-ei="${ei}" data-si="${si}" aria-label="Quitar serie">✕</button></td></tr>`
        )
        .join('')}
    </tbody></table>
    <div class="row" style="margin-top:8px">
      <button class="btn sm" data-act="add-set" data-ei="${ei}">+ Serie</button>
      <span class="spacer"></span>
      <button class="btn sm danger ghost" data-act="del-ex" data-ei="${ei}">Quitar ejercicio</button>
    </div>
  </div>`;
}

/* ---------- Historial y progreso ---------- */

function historyView() {
  if (!S.history.length) {
    return `<h1>Progreso</h1><div class="panel empty">Todavía no has guardado ningún entreno.<br/>Cuando termines uno, aquí verás tu evolución.</div>${repeatLastWorkoutButton()}`;
  }
  const totalVol = S.history.reduce((a, w) => a + w.exercises.reduce((b, e) => b + volumeOf(e.sets), 0), 0);
  const slugs = [...new Set(S.history.flatMap((w) => w.exercises.map((e) => e.slug)))].filter((s) => bySlug.has(s));
  slugs.sort((a, b) => bySlug.get(a).name.localeCompare(bySlug.get(b).name));
  if (!slugs.includes(ui.progress)) ui.progress = slugs[0] || '';
  const { pts, weighted } = ui.progress ? progressFor(ui.progress) : { pts: [], weighted: false };
  const best = pts.length ? Math.max(...pts.map((p) => p.y)) : 0;

  return `
    <h1>Progreso</h1>
    <div class="row">${repeatLastWorkoutButton()}</div>
    <div class="stats">
      <div class="stat"><span class="muted small">Entrenos</span><b>${S.history.length}</b></div>
      <div class="stat"><span class="muted small">Volumen total</span><b>${fmt(totalVol / 1000)} t</b></div>
      <div class="stat"><span class="muted small">Última sesión</span><b>${new Date(S.history[0].date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</b></div>
    </div>
    <div class="panel">
      <div class="row"><h2>Evolución</h2><span class="spacer"></span>
        <select class="pick" id="progress-pick">${slugs.map((s) => `<option value="${esc(s)}" ${s === ui.progress ? 'selected' : ''}>${esc(bySlug.get(s).name)}</option>`).join('')}</select>
      </div>
      <p class="muted small">${weighted ? '1RM estimado por sesión (fórmula de Epley, kg)' : 'Máximo de repeticiones en una serie'}${best ? ` · mejor: <b style="color:var(--text)">${fmt(best)}${weighted ? ' kg' : ''}</b>` : ''}</p>
      ${chartSvg(pts)}
    </div>
    <div class="panel">
      <h2 style="margin-bottom:6px">Entrenos</h2>
      ${S.history
        .map((w) => {
          const vol = w.exercises.reduce((b, e) => b + volumeOf(e.sets), 0);
          return `<div class="hist-item">
          <div class="row"><b>${new Date(w.date).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</b>
            <span class="muted small">${Math.max(1, Math.round(w.duration / 60000))} min · ${fmt(vol)} kg de volumen</span>
            <span class="spacer"></span>
            <button class="btn sm" data-act="save-history-routine" data-id="${esc(w.id)}">Guardar como rutina</button>
            <button class="btn sm ghost danger" data-act="del-workout" data-id="${esc(w.id)}">Borrar</button></div>
          <ul>${w.exercises.map((e) => { const ex = bySlug.get(e.slug); return `<li>${esc(ex ? ex.name : e.slug)}: ${e.sets.map((s) => (ex ? setText(ex, s) : `${s.w}×${s.r}`)).join(', ')}</li>`; }).join('')}</ul>
        </div>`;
        })
        .join('')}
    </div>`;
}

function chartSvg(pts) {
  if (!pts.length) return '<div class="empty">Sin datos para este ejercicio.</div>';
  const W = 600, H = 220, pl = 40, pr = 12, pt = 12, pb = 28;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y0 === y1) { y0 = Math.max(0, y0 - 1); y1 += 1; }
  const pad = (y1 - y0) * 0.15;
  y0 = Math.max(0, y0 - pad); y1 += pad;
  const sx = (x) => (x1 === x0 ? (pl + W - pr) / 2 : pl + ((x - x0) / (x1 - x0)) * (W - pl - pr));
  const sy = (y) => pt + (1 - (y - y0) / (y1 - y0)) * (H - pt - pb);
  const line = pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  const ticks = [0, 0.5, 1].map((t) => y0 + (y1 - y0) * t);
  const d = (t) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución">
    ${ticks.map((t) => `<line class="grid-line" x1="${pl}" x2="${W - pr}" y1="${sy(t).toFixed(1)}" y2="${sy(t).toFixed(1)}" /><text x="${pl - 6}" y="${(sy(t) + 4).toFixed(1)}" text-anchor="end">${fmt(t)}</text>`).join('')}
    <polyline fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${line}" />
    ${pts.map((p) => `<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="4" fill="currentColor" />`).join('')}
    <text x="${pl}" y="${H - 8}">${d(x0)}</text>
    ${x1 !== x0 ? `<text x="${W - pr}" y="${H - 8}" text-anchor="end">${d(x1)}</text>` : ''}
  </svg>`;
}

/* ------------------------------------------------------------------ */
/* Temporizador de descanso                                            */
/* ------------------------------------------------------------------ */

function startRest() {
  ui.timer = { end: Date.now() + S.settings.rest * 1000, fired: false, doneAt: 0 };
  renderTimer();
}

let lastTimerHtml = null;
function setTimerHtml(el, html) {
  // Evita reescribir el DOM si no ha cambiado (así no se pierden clics en los botones).
  if (html !== lastTimerHtml) {
    el.innerHTML = html;
    lastTimerHtml = html;
  }
}

function renderTimer() {
  const el = document.getElementById('timer');
  if (!el) return;
  const t = ui.timer;
  if (!t) {
    setTimerHtml(el, '');
    return;
  }
  const left = Math.ceil((t.end - Date.now()) / 1000);
  if (left <= 0) {
    if (!t.fired) {
      t.fired = true;
      t.doneAt = Date.now();
      beep();
    }
    if (Date.now() - t.doneAt > 6000) {
      ui.timer = null;
      setTimerHtml(el, '');
      return;
    }
    setTimerHtml(el, `<div class="timer-bar end"><span class="time">¡Ya!</span><span class="spacer"></span><button class="btn" data-act="skip">Cerrar</button></div>`);
    return;
  }
  const mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');
  setTimerHtml(el, `<div class="timer-bar"><span class="muted small">Descanso</span><span class="time">${mm}:${ss}</span><span class="spacer"></span>
    <button class="btn" data-act="t-add" data-s="-15">−15</button><button class="btn" data-act="t-add" data-s="15">+15</button><button class="btn" data-act="skip">Saltar</button></div>`);
}

function beep() {
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    const ctx = new C();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = 880; g.gain.value = 0.12;
    o.start(); o.stop(ctx.currentTime + 0.3);
  } catch { /* sin audio */ }
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* sin vibración */ }
}

/* ------------------------------------------------------------------ */
/* Utilidades de interfaz                                              */
/* ------------------------------------------------------------------ */

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

/* ------------------------------------------------------------------ */
/* Eventos                                                             */
/* ------------------------------------------------------------------ */

document.addEventListener('click', (ev) => {
  if (!account.allowed() || account.locked()) return;
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const d = el.dataset;
  const ei = Number(d.ei), si = Number(d.si);
  switch (d.act) {
    case 'noop': return;
    case 'tab': ui.tab = d.id; render(); window.scrollTo(0, 0); return;
    case 'go-catalog': ui.tab = 'catalog'; render(); return;
    case 'go-routines': ui.tab = 'routines'; render(); return;
    case 'save-routine': openRoutineEditor('workout'); return;
    case 'save-history-routine': openRoutineEditor('history', d.id); return;
    case 'rename-routine': openRoutineEditor('rename', d.id); return;
    case 'load-routine': loadRoutine(d.id); return;
    case 'copy-share-link': {
      const link = ui.shareEditor?.result?.link;
      if (!link) return;
      const done = () => toast('Enlace copiado');
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(done, () => document.getElementById('share-link')?.select());
      else document.getElementById('share-link')?.select();
      return;
    }
    case 'share-routine':
      if (account.canShare && S.routines.some((r) => r.id === d.id)) {
        ui.shareEditor = { id: d.id, busy: false };
        renderModal();
        document.getElementById('share-email')?.focus();
      }
      return;
    case 'repeat-last-workout': repeatLastWorkout(); return;
    case 'delete-routine':
      if (S.routines.some((r) => r.id === d.id) && confirm('¿Eliminar esta rutina favorita? No se borrarán los entrenamientos ni el historial.')) {
        S.routines = S.routines.filter((r) => r.id !== d.id);
        persist(); renderView();
      }
      return;
    case 'clear-filters':
      Object.assign(ui, { q: '', muscle: '', includeSecondary: false, equipment: '', hideStretch: false });
      renderView();
      document.getElementById('q').focus();
      return;
    case 'open': ui.modal = d.slug; renderModal(); return;
    case 'close':
      if (ui.shareEditor?.busy) return;
      ui.modal = null; ui.routineEditor = null; ui.shareEditor = null; renderModal(); return;
    case 'add': addExercise(d.slug); renderModal(); return;
    case 'add-set': {
      const sets = S.workout.exercises[ei].sets;
      const prev = sets[sets.length - 1];
      sets.push({ w: prev ? prev.w : '', r: prev ? prev.r : '', done: false });
      persist(); renderView(); return;
    }
    case 'del-set': S.workout.exercises[ei].sets.splice(si, 1); persist(); renderView(); return;
    case 'del-ex': S.workout.exercises.splice(ei, 1); persist(); renderTabs(); renderView(); return;
    case 'toggle': {
      const s = S.workout.exercises[ei].sets[si];
      s.done = !s.done;
      persist();
      if (s.done) startRest(); else { ui.timer = null; renderTimer(); }
      renderView(); return;
    }
    case 'finish': finishWorkout(); return;
    case 'discard':
      if (confirm('¿Descartar el entreno en curso? Se perderá lo anotado.')) {
        S.workout = null; ui.timer = null; persist(); renderTabs(); renderView(); renderTimer();
      }
      return;
    case 'rest': S.settings.rest = Number(d.s); persist(); renderView(); return;
    case 'skip': ui.timer = null; renderTimer(); return;
    case 't-add': if (ui.timer) { ui.timer.end += Number(d.s) * 1000; renderTimer(); } return;
    case 'del-workout':
      if (confirm('¿Borrar este entreno del historial?')) {
        S.history = S.history.filter((w) => w.id !== d.id); persist(); renderView();
      }
      return;
  }
});

document.addEventListener('submit', async (ev) => {
  if (ev.target.id !== 'share-form') return;
  ev.preventDefault();
  const editor = ui.shareEditor;
  const routine = editor && S.routines.find((r) => r.id === editor.id);
  if (!routine || editor.busy || !account.canShare) return;
  const email = document.getElementById('share-email').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    document.getElementById('share-error').textContent = 'Escribe un correo válido.';
    return;
  }
  editor.busy = true;
  renderModal();
  const result = await account.shareRoutine(routine, email);
  if (ui.shareEditor !== editor) return;
  editor.busy = false;
  if (result.ok) {
    editor.result = { email, link: result.link, mailto: result.mailto };
    renderModal();
    // Abre el cliente de correo; si el navegador lo bloquea, queda el botón y el enlace copiable.
    document.getElementById('share-mailto')?.click();
    return;
  }
  renderModal();
  document.getElementById('share-email').value = email;
  document.getElementById('share-error').textContent = result.message;
});

document.addEventListener('submit', (ev) => {
  if (ev.target.id !== 'routine-form') return;
  ev.preventDefault();
  if (!account.allowed() || account.locked() || !ui.routineEditor) return;
  const name = routineName(document.getElementById('routine-name').value);
  if (!name) {
    document.getElementById('routine-error').textContent = 'Escribe un nombre para la rutina.';
    document.getElementById('routine-name').focus();
    return;
  }
  const { mode, id } = ui.routineEditor;
  if (mode === 'rename') {
    const routine = S.routines.find((r) => r.id === id);
    if (!routine) return;
    routine.name = name;
  } else {
    const source = mode === 'history' ? S.history.find((w) => w.id === id) : S.workout;
    const exercises = copyRoutineExercises(source?.exercises);
    if (!exercises.length) return;
    S.routines.unshift({ id: uid(), name, exercises });
  }
  const saved = persist();
  ui.routineEditor = null;
  ui.tab = 'routines';
  render();
  if (saved) toast(mode === 'rename' ? 'Rutina renombrada' : 'Rutina favorita guardada');
});

document.addEventListener('input', (ev) => {
  if (!account.allowed() || account.locked()) return;
  const t = ev.target;
  if (t.id === 'q') { ui.q = t.value; renderGrid(); return; }
  if (t.hasAttribute && t.hasAttribute('data-set')) {
    const s = S.workout?.exercises[Number(t.dataset.ei)]?.sets[Number(t.dataset.si)];
    if (s) { s[t.dataset.k] = t.value; persist(); }
  }
});

document.addEventListener('change', (ev) => {
  if (!account.allowed() || account.locked()) return;
  const t = ev.target;
  if (t.id === 'f-muscle') { ui.muscle = t.value; renderGrid(); }
  else if (t.id === 'f-secondary') { ui.includeSecondary = t.checked; renderGrid(); }
  else if (t.id === 'f-equip') { ui.equipment = t.value; renderGrid(); }
  else if (t.id === 'f-stretch') { ui.hideStretch = t.checked; renderGrid(); }
  else if (t.id === 'progress-pick') { ui.progress = t.value; renderView(); }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && (ui.modal || ui.routineEditor || (ui.shareEditor && !ui.shareEditor.busy))) {
    ui.modal = null; ui.routineEditor = null; ui.shareEditor = null; renderModal();
  }
  if (ev.key === 'Tab' && ui.routineEditor) {
    const controls = [...document.querySelectorAll('#routine-form input, #routine-form button')];
    const first = controls[0], last = controls[controls.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  }
});

/* Animación de los fotogramas (solo la tarjeta bajo el cursor y las ilustraciones grandes) */
let tick = 0;
setInterval(() => {
  tick = (tick + 1) % FRAME_SEQ.length;
  document.querySelectorAll('.anim, .card:hover .thumb').forEach((img) => {
    img.src = frameUrl(img.dataset.slug, FRAME_SEQ[tick]);
  });
}, 500);

/* Reloj: temporizador de descanso y tiempo transcurrido del entreno */
setInterval(() => {
  if (ui.timer) renderTimer();
  const el = document.getElementById('elapsed');
  if (el && S.workout) {
    const m = Math.floor((Date.now() - S.workout.startedAt) / 60000);
    el.textContent = `· ${m} min`;
  }
}, 250);

account = createAccountUI({
  getState: () => S,
  render,
  replaceState(state) {
    Object.assign(S, state);
    ui.modal = null;
    ui.routineEditor = null;
    ui.shareEditor = null;
    ui.timer = null;
    ui.progress = '';
  },
});
bindProfileUI({
  getState: () => S,
  canEdit: () => account.allowed() && !account.locked(),
  persist,
});
account.start();
