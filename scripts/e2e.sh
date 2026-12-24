#!/usr/bin/env bash
# Prueba end-to-end contra Supabase local. Requiere Docker y `supabase start` en marcha.
set -euo pipefail
cd "$(dirname "$0")/.."
supabase status >/dev/null 2>&1 || { echo "Supabase local no está en marcha. Ejecuta: supabase start" >&2; exit 1; }
node --test --test-concurrency=1 --test-force-exit --test-timeout=300000 tests/e2e/*.e2e.test.js
