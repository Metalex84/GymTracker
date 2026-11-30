import { supabase as configuredSupabase, redirectTo } from './supabase.js';
import { createCloudStore, supabaseRepository } from './cloud-store.js';
import { defaults, load, hasProgress, mergeLocal } from './store.js';
import { normalizeProfile } from './profile.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const authError = (error) => {
  const messages = {
    invalid_credentials: 'Correo o contraseña incorrectos.',
    email_not_confirmed: 'Confirma tu correo antes de entrar.',
    user_already_exists: 'Ya existe una cuenta con ese correo.',
    weak_password: 'La contraseña no cumple los requisitos de seguridad.',
    over_email_send_rate_limit: 'Demasiados correos solicitados. Espera unos minutos.',
    over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
  };
  return messages[error?.code] || 'No se pudo completar la operación. Revisa la conexión y la configuración de Supabase.';
};

export function createAccountUI({ replaceState, render, getState }, { client = configuredSupabase } = {}) {
  const supabase = client;
  let user = null;
  let guest = false;
  let booting = !!supabase;
  let mode = 'signin';
  let busy = false;
  let message = '';
  let isError = false;
  let importDismissed = false;
  let sync = { ready: false, status: 'loading', pending: false };

  const cloud = supabase && createCloudStore(supabaseRepository(supabase), (next) => {
    const wasReady = sync.ready;
    sync = next;
    if (!wasReady && next.ready) replaceState(next.state);
    if (wasReady !== next.ready || next.status === 'loading' || next.status === 'conflict') render();
    else refresh();
  });
  const allowed = () => guest || (!!user && sync.ready && mode !== 'update');
  const locked = () => !!user && sync.status === 'conflict';
  const announce = (text, error = false) => {
    message = text;
    isError = error;
  };
  function refresh() {
    const el = document.getElementById('account-root');
    if (el) el.innerHTML = html();
    const workspace = document.getElementById('workspace');
    if (workspace) workspace.inert = locked();
  }

  async function sessionChanged(event, session) {
    booting = false;
    if (event === 'PASSWORD_RECOVERY') mode = 'update';
    const nextUser = session?.user || null;
    if (nextUser?.id === user?.id) {
      if (event === 'INITIAL_SESSION' || event === 'PASSWORD_RECOVERY') render();
      return;
    }
    cloud.disconnect();
    user = nextUser;
    guest = false;
    importDismissed = false;
    sync = { ready: false, status: 'loading', pending: false };
    replaceState(defaults());
    if (!user) {
      mode = 'signin';
      render();
      return;
    }
    // No esperar llamadas de Supabase dentro del callback de onAuthStateChange.
    render();
    await cloud.connect(user.id);
  }

  function html() {
    const disabled = busy ? 'disabled' : '';
    const notice = message ? `<p class="auth-message ${isError ? 'error' : ''}" role="${isError ? 'alert' : 'status'}">${esc(message)}</p>` : '';
    if (booting) return '<div class="panel empty" role="status">Comprobando sesión…</div>';
    if (guest) return `<section class="account-bar row">
      <span class="small muted">Modo local · datos solo en este navegador</span><span class="spacer"></span>
      <button class="btn sm" data-account-act="login">Iniciar sesión</button></section>`;
    if (user && mode !== 'update') {
      const labels = {
        loading: 'Cargando progreso…', pending: 'Cambios pendientes…',
        saving: 'Guardando en la nube…', saved: 'Progreso sincronizado',
        error: sync.ready ? 'Sin guardar en la nube. Reintenta cuando tengas conexión.' : 'No se pudo cargar el progreso. Revisa la conexión y la migración SQL.',
        conflict: 'Hay cambios de otro dispositivo. Recarga la nube para continuar; tus cambios pendientes no se han enviado.',
      };
      const importable = sync.ready && !locked() && !importDismissed && hasProgress(load());
      const profile = normalizeProfile(getState().profile);
      const identity = profile.name || user.email || 'Mi cuenta';
      return `<section class="account-bar">
        <div class="row">
          <div class="account-identity">
            ${profile.photo
              ? `<img class="account-avatar" src="${esc(profile.photo)}" alt="Foto de perfil" />`
              : '<span class="account-avatar placeholder" role="img" aria-label="Sin foto de perfil">😐</span>'}
            <span class="account-name">${esc(identity)}</span>
          </div><span class="spacer"></span>
          <button class="btn sm" data-account-act="reload" ${sync.status === 'saving' || sync.status === 'loading' || busy ? 'disabled' : ''}>Recargar nube</button>
          <button class="btn sm ghost" data-account-act="logout" ${disabled}>Cerrar sesión</button></div>
        <p class="small ${sync.status === 'error' || locked() ? 'error' : 'muted'}" role="status">${labels[sync.status] || ''}
          ${sync.status === 'error' ? `<button class="btn sm" data-account-act="retry" ${disabled}>Reintentar</button>` : ''}</p>
        ${sync.localSaved === false ? '<p class="error" role="alert">El navegador no permite guardar la copia local. No cierres esta página con cambios pendientes.</p>' : ''}
        ${importable ? `<div class="import-notice row"><span class="small">Hay progreso del modo local disponible para importar.</span>
          <button class="btn sm primary" data-account-act="import">Importar</button>
          <button class="btn sm ghost" data-account-act="dismiss-import">Ahora no</button></div>` : ''}
        ${notice}</section>`;
    }
    const titles = { signin: 'Inicia sesión', signup: 'Crea tu cuenta', reset: 'Recupera tu contraseña', update: 'Nueva contraseña' };
    return `<section class="auth-card panel">
      <h1>${titles[mode]}</h1><p class="muted">Guarda tus entrenos y recupera tu progreso en otros dispositivos.</p>
      ${!supabase ? '<p class="auth-message" role="status">Falta configurar Supabase. Define las variables de .env.local y ejecuta la migración SQL indicada en el README.</p>' : ''}
      <form id="auth-form">
        <fieldset ${!supabase || busy ? 'disabled' : ''}>
          ${mode !== 'update' ? '<label for="auth-email">Correo electrónico</label><input id="auth-email" name="email" type="email" autocomplete="email" required />' : ''}
          ${mode !== 'reset' ? `<label for="auth-password">Contraseña</label><input id="auth-password" name="password" type="password" autocomplete="${mode === 'signin' ? 'current-password' : 'new-password'}" minlength="${mode === 'signin' ? 1 : 8}" required />` : ''}
          <button class="btn primary" type="submit">${busy ? 'Espera…' : { signin: 'Entrar', signup: 'Registrarme', reset: 'Enviar enlace', update: 'Guardar contraseña' }[mode]}</button>
        </fieldset>
      </form>
      ${mode === 'signin' || mode === 'signup' ? `<button class="btn google" data-account-act="google" ${!supabase || busy ? 'disabled' : ''}>
        <svg class="google-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.89-1.74 2.98-4.3 2.98-7.36Z"/>
          <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.42l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.07v2.59A10 10 0 0 0 12 22Z"/>
          <path fill="#FBBC05" d="M6.41 13.91a6 6 0 0 1 0-3.82V7.5H3.07a10 10 0 0 0 0 9l3.34-2.59Z"/>
          <path fill="#EA4335" d="M12 5.97c1.47 0 2.79.5 3.82 1.5l2.87-2.87A9.61 9.61 0 0 0 12 2a10 10 0 0 0-8.93 5.5l3.34 2.59C7.2 7.73 9.4 5.97 12 5.97Z"/>
        </svg>
        <span>Continuar con Google</span>
      </button>` : ''}
      ${notice}
      <div class="auth-links row">
        ${mode !== 'update' ? `<button class="btn sm ghost" data-account-act="mode" data-mode="${mode === 'signin' ? 'signup' : 'signin'}" ${disabled}>${mode === 'signin' ? 'Crear cuenta' : 'Ya tengo cuenta'}</button>
        ${mode === 'signin' ? `<button class="btn sm ghost" data-account-act="mode" data-mode="reset" ${disabled}>Olvidé mi contraseña</button>` : ''}
        <button class="btn sm ghost" data-account-act="guest" ${disabled}>Continuar sin cuenta</button>` : `<button class="btn sm ghost" data-account-act="logout" ${disabled}>Cancelar y cerrar sesión</button>`}
      </div></section>`;
  }

  async function run(operation) {
    if (busy) return;
    busy = true;
    announce('');
    // Conservar los campos mientras se espera la respuesta.
    document.querySelectorAll('#account-root button, #auth-form fieldset').forEach((el) => { el.disabled = true; });
    try {
      await operation();
    } catch (error) {
      announce(authError(error), true);
    } finally {
      busy = false;
      refresh();
    }
  }

  document.addEventListener('submit', (event) => {
    if (event.target.id !== 'auth-form') return;
    event.preventDefault();
    if (!supabase || busy) return;
    const data = new FormData(event.target);
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');
    const submittedMode = mode;
    void run(async () => {
      let result;
      if (submittedMode === 'signin') result = await supabase.auth.signInWithPassword({ email, password });
      else if (submittedMode === 'signup') {
        result = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
        if (!result.error) announce('Si el registro requiere confirmación, recibirás un enlace por correo.');
      } else if (submittedMode === 'reset') {
        result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
        if (!result.error) announce('Si existe una cuenta con ese correo, recibirás un enlace de recuperación.');
      } else {
        result = await supabase.auth.updateUser({ password });
        if (!result.error) {
          mode = 'signin';
          announce('Contraseña actualizada.');
          render();
        }
      }
      if (result.error) throw result.error;
    });
  });

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-account-act]');
    if (!el || el.disabled || busy || booting) return;
    const act = el.dataset.accountAct;
    if (act === 'mode') { mode = el.dataset.mode; announce(''); refresh(); }
    else if (act === 'guest') {
      guest = true;
      replaceState(load());
      render();
    } else if (act === 'login') { guest = false; announce(''); render(); }
    else if (act === 'google' && supabase) {
      void run(async () => {
        const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
        if (error) throw error;
      });
    } else if (act === 'logout' && user) {
      if (sync.pending && !confirm('Hay cambios pendientes. Se conservarán en este navegador para esta cuenta, pero todavía no están en la nube. ¿Cerrar sesión?')) return;
      void run(async () => {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
      });
    } else if (act === 'retry' && user) {
      if (sync.ready) void cloud.flush();
      else void cloud.connect(user.id);
    } else if (act === 'reload' && user) {
      if (sync.pending && !confirm('Se descartarán los cambios pendientes de esta cuenta en este navegador y se cargará la versión de la nube. ¿Continuar?')) return;
      void cloud.connect(user.id, { discardPending: true });
    } else if (act === 'dismiss-import') { importDismissed = true; refresh(); }
    else if (act === 'import' && user && sync.ready && !locked()) {
      if (!confirm('¿Importar el historial y las rutinas locales a esta cuenta? No se duplicarán IDs existentes. Se conservarán las preferencias, las rutinas y el entreno en curso de la nube si lo hay. El original local no se borrará.')) return;
      const merged = mergeLocal(getState(), load());
      replaceState(merged);
      cloud.save(merged);
      importDismissed = true;
      render();
    }
  });

  window.addEventListener('online', () => {
    if (user && sync.status === 'error') {
      if (sync.ready) void cloud.flush();
      else void cloud.connect(user.id);
    }
  });
  window.addEventListener('beforeunload', (event) => {
    if (user && sync.pending) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && user) void cloud.flush();
  });

  return {
    allowed, locked, html,
    get isGuest() { return guest; },
    save: (state) => cloud?.save(state),
    start() {
      const url = new URL(window.location.href);
      if (url.searchParams.has('error') || new URLSearchParams(url.hash.slice(1)).has('error')) {
        announce('El enlace de acceso no es válido, ha caducado o el proveedor ha rechazado la solicitud. Inténtalo de nuevo.', true);
      }
      if (!supabase) { render(); return; }
      supabase.auth.onAuthStateChange((event, session) => {
        setTimeout(() => { void sessionChanged(event, session); }, 0);
      });
      render();
    },
  };
}
