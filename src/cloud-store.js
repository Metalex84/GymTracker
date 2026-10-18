import { defaults, normalize, loadAccount, saveAccount } from './store.js';

export class ConflictError extends Error {
  constructor() {
    super('Hay cambios en la nube de otro dispositivo. Recarga antes de continuar.');
    this.name = 'ConflictError';
  }
}

export function supabaseRepository(client) {
  return {
    async read(userId) {
      const { data, error } = await client.from('user_progress')
        .select('state, revision').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data;
    },
    async write(userId, state, revision) {
      const table = client.from('user_progress');
      const query = revision === null
        ? table.insert({ user_id: userId, state })
        : table.update({ state }).eq('user_id', userId).eq('revision', revision);
      const { data, error } = await query.select('revision').maybeSingle();
      if (error?.code === '23505' || (!error && !data)) throw new ConflictError();
      if (error) throw error;
      return data.revision;
    },
  };
}

// Cada contexto conserva su propia cola y caché, incluso durante un cambio de cuenta.
export function createCloudStore(repository, onChange, {
  readCache = loadAccount, writeCache = saveAccount, delay = 600,
} = {}) {
  let active = null;
  const snapshot = (state) => JSON.parse(JSON.stringify(normalize(state)));
  const notify = (ctx) => {
    if (active === ctx) onChange({
      state: snapshot(ctx.state), status: ctx.status, ready: ctx.ready,
      error: ctx.error, localSaved: ctx.localSaved, pending: ctx.pending,
    });
  };
  const cache = (ctx) => {
    ctx.localSaved = writeCache(ctx.id, {
      state: ctx.state, revision: ctx.revision, pending: ctx.pending,
    });
  };

  async function flush(ctx = active) {
    if (!ctx || !ctx.ready || !ctx.pending || ctx.saving || ctx.status === 'conflict') return;
    clearTimeout(ctx.timer);
    ctx.saving = true;
    ctx.status = 'saving';
    ctx.error = null;
    const version = ctx.version;
    const state = snapshot(ctx.state);
    notify(ctx);
    try {
      ctx.revision = await repository.write(ctx.id, state, ctx.revision);
      ctx.pending = ctx.version !== version;
      ctx.status = ctx.pending ? 'pending' : 'saved';
      cache(ctx);
    } catch (error) {
      ctx.error = error;
      ctx.status = error instanceof ConflictError ? 'conflict' : 'error';
    } finally {
      ctx.saving = false;
      notify(ctx);
    }
    if (ctx.pending && ctx.status === 'pending' && active === ctx) await flush(ctx);
  }

  async function connect(id, { discardPending = false } = {}) {
    if (active) clearTimeout(active.timer);
    const cached = readCache(id);
    const ctx = {
      id, state: normalize(cached?.state), revision: cached?.revision ?? null,
      pending: !!cached?.pending, version: 0, ready: false,
      saving: false, status: 'loading', localSaved: true, error: null,
    };
    active = ctx;
    notify(ctx);
    try {
      const remote = await repository.read(id);
      if (active !== ctx) return;
      if (ctx.pending && !discardPending) {
        ctx.ready = true;
        if (ctx.revision !== (remote?.revision ?? null)) {
          ctx.status = 'conflict';
          ctx.error = new ConflictError();
          notify(ctx);
          return;
        }
      } else {
        ctx.state = normalize(remote?.state || defaults());
        ctx.revision = remote?.revision ?? null;
        ctx.pending = false;
      }
      ctx.ready = true;
      ctx.status = ctx.pending ? 'pending' : 'saved';
      cache(ctx);
      notify(ctx);
      if (ctx.pending) await flush(ctx);
    } catch (error) {
      if (active !== ctx) return;
      ctx.status = 'error';
      ctx.error = error;
      notify(ctx);
    }
  }

  return {
    connect,
    disconnect() {
      if (active) clearTimeout(active.timer);
      active = null;
    },
    save(state) {
      const ctx = active;
      if (!ctx?.ready || ctx.status === 'conflict') return false;
      ctx.state = snapshot(state);
      ctx.version += 1;
      ctx.pending = true;
      ctx.status = ctx.saving ? 'saving' : 'pending';
      cache(ctx);
      notify(ctx);
      clearTimeout(ctx.timer);
      ctx.timer = setTimeout(() => flush(ctx), delay);
      return true;
    },
    flush: () => flush(),
  };
}
