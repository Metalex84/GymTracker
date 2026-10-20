import { normalizeProfile, preparePhoto, today, validBirthDate } from './profile.js';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const avatar = (photo) => photo
  ? `<img class="profile-avatar" src="${esc(photo)}" alt="Foto de perfil" />`
  : '<span class="profile-avatar placeholder" role="img" aria-label="Sin foto de perfil">Sin foto</span>';

export function profileView(state, isGuest) {
  const profile = normalizeProfile(state.profile);
  return `<h1>Perfil y preferencias</h1>
    <p class="muted">${isGuest ? 'Tus datos se guardan solo en este navegador.' : 'Tu perfil y preferencias se sincronizan con tu cuenta. El indicador superior muestra el estado del guardado.'}</p>
    <form id="profile-form" class="panel profile-form">
      <h2>Datos personales</h2>
      <div class="profile-photo row">
        <div id="profile-preview">${avatar(profile.photo)}</div>
        <div class="photo-controls">
          <label for="profile-photo">Foto de perfil</label>
          <input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help" />
          <p id="photo-help" class="small muted">JPG, PNG o WebP, hasta 5 MB. Se recorta al centro y se reduce a 256 × 256 píxeles.</p>
          <button type="button" class="btn sm ghost" data-profile-remove>Quitar foto</button>
        </div>
      </div>
      <div class="profile-fields">
        <div><label for="profile-name">Nombre</label>
          <input id="profile-name" name="name" autocomplete="name" maxlength="80" value="${esc(profile.name)}" /></div>
        <div><label for="profile-birth-date">Fecha de nacimiento</label>
          <input id="profile-birth-date" name="birthDate" type="date" autocomplete="bday" min="1900-01-01" max="${today()}" value="${esc(profile.birthDate)}" /></div>
      </div>
      <fieldset class="view-options">
        <legend>Vista de ejercicios</legend>
        <p class="small muted">Elige cómo mostrar el catálogo de ejercicios.</p>
        <div class="row">
          <label><input type="radio" name="exerciseView" value="grid" ${state.settings.exerciseView !== 'list' ? 'checked' : ''} /> Cuadrícula</label>
          <label><input type="radio" name="exerciseView" value="list" ${state.settings.exerciseView === 'list' ? 'checked' : ''} /> Lista</label>
        </div>
      </fieldset>
      <p class="small muted">Todos los campos son opcionales. Los cambios se aplican al guardar.</p>
      <button class="btn primary" type="submit">Guardar cambios</button>
      <p id="profile-message" role="status" aria-live="polite"></p>
    </form>`;
}

export function bindProfileUI({ getState, canEdit, persist }, { processPhoto = preparePhoto } = {}) {
  const drafts = new WeakMap();
  const message = (form, text, error = false) => {
    const el = form.querySelector('#profile-message');
    el.textContent = text;
    el.classList.toggle('error', error);
    el.setAttribute('role', error ? 'alert' : 'status');
  };
  const current = (form, profile) => document.getElementById('profile-form') === form
    && getState().profile === profile && canEdit();

  document.addEventListener('change', async (event) => {
    if (event.target.id !== 'profile-photo' || !canEdit()) return;
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    const form = input.closest('form');
    const profile = getState().profile;
    const controls = form.querySelectorAll('button, input[type="file"]');
    controls.forEach((el) => { el.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    message(form, 'Procesando foto…');
    try {
      const photo = await processPhoto(file);
      if (!current(form, profile)) return;
      drafts.set(form, photo);
      form.querySelector('#profile-preview').innerHTML = avatar(photo);
      message(form, 'Foto preparada. Guarda los cambios para conservarla.');
    } catch (error) {
      if (current(form, profile)) message(form, error.message || 'No se pudo preparar la foto.', true);
    } finally {
      controls.forEach((el) => { el.disabled = false; });
      form.removeAttribute('aria-busy');
      input.value = '';
    }
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-profile-remove]');
    if (!button || button.disabled || !canEdit()) return;
    const form = button.closest('form');
    drafts.set(form, '');
    form.querySelector('#profile-preview').innerHTML = avatar('');
    message(form, 'Foto eliminada de la vista previa. Guarda los cambios para confirmar.');
  });

  document.addEventListener('submit', (event) => {
    if (event.target.id !== 'profile-form') return;
    event.preventDefault();
    const form = event.target;
    if (!canEdit() || form.getAttribute('aria-busy') === 'true' || !form.reportValidity()) return;
    const data = new FormData(form);
    const birthDate = String(data.get('birthDate') || '');
    if (!validBirthDate(birthDate)) {
      message(form, 'Introduce una fecha de nacimiento válida que no sea futura.', true);
      return;
    }
    const state = getState();
    state.profile = normalizeProfile({
      name: data.get('name'), birthDate,
      photo: drafts.has(form) ? drafts.get(form) : state.profile.photo,
    });
    state.settings.exerciseView = data.get('exerciseView') === 'list' ? 'list' : 'grid';
    const saved = persist();
    message(form, saved === false
      ? 'No se pudieron guardar los cambios. Reintenta antes de salir.'
      : 'Cambios aplicados. Si usas una cuenta, comprueba el estado de sincronización en la parte superior.', saved === false);
  });
}
