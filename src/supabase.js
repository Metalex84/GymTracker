import { createClient } from '@supabase/supabase-js';

const env = import.meta.env || {};
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;

// Solo una clave publicable/anon. Nunca una service_role ni una cadena de conexión.
export const supabase = url && key ? createClient(url, key) : null;
export const redirectTo = () => new URL(env.BASE_URL || '/', window.location.origin).href;
