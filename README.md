# Gym Tracker

App web para registrar tus entrenamientos de gimnasio. Usa el catálogo de 302 ejercicios con ilustraciones
del paquete [`@bryllim/workout-guide`](https://bryllim.github.io/workout-guide/).

## Arrancar
Usa Node.js 24 LTS actualizado (mínimo 24.15.0). También se admiten 22.22.2+ de la rama 22 o 26+.
El requisito se declara en `package.json`; mantén Node actualizado al último parche de seguridad de tu rama.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # genera dist/
```

## Qué hace

- **Ejercicios**: búsqueda por nombres en español e inglés y sinónimos habituales, sin distinguir
  mayúsculas ni tildes; filtro por músculo y equipamiento, ocultar estiramientos.
  Los nombres visibles se mantienen en inglés; las traducciones están en `src/exercises-es.js`.
  Pasa el cursor por una tarjeta (o abre el detalle) para ver la animación de los 3 fotogramas.
- **Entreno**: añade ejercicios, anota peso y repeticiones por serie, marca cada serie como hecha
  (arranca el temporizador de descanso: 60/90/120/180 s, con +/−15 s). Las series se rellenan con lo que
  hiciste la última vez.
- **Repetir último entrenamiento**: disponible en **Entreno** y **Progreso** cuando hay historial.
  Crea una sesión nueva con los ejercicios de la última sesión completada, en el mismo orden,
  con sus series, pesos y repeticiones, todas sin marcar. Cada ejercicio muestra los valores y
  la fecha anteriores como referencia. Si ya hay un entreno en curso, pide confirmación antes
  de reemplazarlo. Editar o terminar la copia no modifica la sesión original ni el historial previo.
- **Rutinas favoritas**: agrupa ejercicios en un entreno y pulsa «Guardar como rutina», aunque aún
  no hayas hecho ninguna serie. También puedes guardar una sesión terminada desde **Progreso**.
  Ponle un nombre y encontrarás la plantilla en **Rutinas**, con el orden de ejercicios, series,
  pesos y repeticiones. Desde allí puedes cargarla completa en un nuevo entreno, renombrarla o
  eliminarla. Cada carga crea una sesión independiente con todas las series sin marcar; modificarla
  no cambia la rutina original. Si ya hay un entreno en curso, se pide confirmación antes de
  reemplazarlo. Para guardar una versión modificada, vuelve a usar «Guardar como rutina».
- **Compartir rutinas**: con sesión iniciada, «Compartir por correo» en cada rutina crea un enlace y
  abre tu programa de correo con el mensaje preparado para el destinatario (también puedes copiarlo). Al abrirlo con su cuenta, la rutina se guarda en sus favoritas como copia
  independiente. Si no ha iniciado sesión, ve la pantalla de acceso/registro y la rutina se guarda al
  entrar (incluso tras confirmar el registro por correo). El enlace solo vale para el correo
  destinatario, caduca en 30 días y no puede usarse en otra cuenta. Límite: 10 envíos por hora.
- **Progreso**: historial de entrenos, volumen total y gráfica de evolución por ejercicio
  (1RM estimado con la fórmula de Epley en ejercicios con peso; máximo de repeticiones en los demás).
- **Perfil**: nombre, fecha de nacimiento opcional y foto con vista previa y opción de quitarla.
  Acepta JPG, PNG o WebP de hasta 5 MB; recorta el centro y guarda solo una copia JPEG de 256 × 256,
  no el original. Permite elegir el catálogo en cuadrícula (predeterminado) o lista.
  Pulsa «Guardar cambios» para aplicar las modificaciones.

La pantalla inicial permite iniciar sesión o continuar sin cuenta. Sin cuenta, los datos siguen en
`localStorage` (clave original `gym-tracker:v1`). Con una cuenta, Supabase Auth gestiona la sesión y
PostgreSQL guarda historial, entreno en curso y preferencias por usuario. No hace falta un servidor propio.
El perfil y la foto reducida se guardan en ese mismo estado privado por usuario (JSONB);
no necesitan un bucket público ni una migración adicional. En modo local permanecen en el navegador.
Las rutinas favoritas también se guardan en ese estado: localmente sin cuenta o sincronizadas con
la cuenta, sin migraciones adicionales. Los datos anteriores siguen siendo compatibles.
El perfil no modifica el correo ni los datos del proveedor de acceso. Importar entrenos locales
conserva el perfil y las preferencias de la cuenta.

## Configurar Supabase

1. Crea un proyecto en [Supabase](https://supabase.com/).
2. En su SQL Editor ejecuta **una sola vez** el contenido de
   `supabase/migrations/202610160001_user_progress.sql`. Crea la tabla `user_progress`,
   las políticas RLS y un trigger de revisión. No desactives RLS.
3. Copia `.env.example` a `.env.local` y rellena `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_PUBLISHABLE_KEY` con la URL del proyecto y su clave **publicable**.
   También se admite la clave pública legacy mediante `VITE_SUPABASE_ANON_KEY`.
   **Nunca** uses una clave `service_role`, una secret key ni una contraseña de PostgreSQL en `VITE_*`:
   Vite incluye esas variables en el navegador. Los archivos `.env*` están ignorados salvo el ejemplo.
4. En Authentication habilita el proveedor de correo y configura si el registro requiere confirmación.
   Para uso real, configura SMTP y los límites de envío; el correo de desarrollo de Supabase tiene límites.
5. En Authentication → URL Configuration configura:
   - **Site URL**: la URL pública final de tu app.
   - **Redirect URLs**: `http://localhost:5173/` para desarrollo y la URL exacta de producción,
     incluyendo el subdirectorio si usas un `base` de Vite distinto de `/`.
   - Si Vite arranca en otro puerto, añade esa URL también o usa un puerto fijo.
6. Reinicia `npm run dev`. En el despliegue, configura estas mismas variables antes del build y usa HTTPS.

Si faltan las variables, la app explica la configuración y permite continuar en modo local.
El registro, el enlace de confirmación y la recuperación de contraseña regresan a la raíz/base de la app.
El evento de recuperación muestra un formulario para establecer la nueva contraseña.

### Compartir rutinas por correo

Ejecuta `supabase/migrations/202612240001_shared_routines.sql` en SQL Editor (una vez, tras la primera
migración). Crea `shared_routines` con RLS, el límite de 10 enlaces por hora y la función
`claim_shared_routine`. No hace falta servidor propio, Edge Functions ni proveedor de correo:
la app guarda una copia de la rutina, genera el enlace `?import=<id>` y abre el programa de correo del
usuario (`mailto:`) con el asunto y el mensaje ya escritos. El correo sale desde la cuenta del propio
usuario. Si su navegador no tiene un programa de correo configurado, puede usar «Copiar enlace».

### Acceso con Google

1. Crea un cliente OAuth de tipo **Web application** en Google Cloud y configura la pantalla de consentimiento.
   Si está en modo de prueba, añade las cuentas que probarán el acceso como usuarios de prueba.
2. Como URI de redirección autorizada en Google usa la **Callback URL que muestra Supabase**
   en Authentication → Providers → Google, normalmente
   `https://<project-ref>.supabase.co/auth/v1/callback`. No es la URL de tu frontend.
3. Activa Google en Supabase y guarda allí el Client ID y Client Secret.
   El Client Secret pertenece a Supabase, **nunca** al código ni a `.env.local` del frontend.
4. Comprueba que la URL del frontend figura en las Redirect URLs de Supabase y pulsa
   «Continuar con Google» en la app.

### Datos, importación y conflictos

- La BD tiene una fila JSONB por usuario, referenciada a `auth.users`. Las políticas RLS solo permiten
  leer, insertar y actualizar la fila propia; no hay acceso anónimo ni borrado directo.
- Los cambios se guardan primero en una caché local separada por ID de usuario y se envían a Supabase
  con un pequeño debounce. El indicador distingue pendientes, guardado, error y conflicto.
- Al iniciar sesión se carga la nube antes de permitir editar; si la carga falla, puedes reintentar.
  Los cambios de una cuenta nunca se copian automáticamente al invitado ni a otra cuenta.
- Si ya había progreso local, «Importar» pide confirmación, añade entrenos cuyos IDs no estén ya en
  la nube, incorpora las rutinas locales cuyos IDs no existan y conserva las preferencias, las
  rutinas existentes y el entreno remoto en curso. Si no hay entreno remoto en curso,
  importa el local. El original local no se borra; se puede seguir usando sin cuenta.
- Los fallos de red conservan los cambios pendientes en esa cuenta. Se reintentan al volver la conexión,
  manualmente o al volver a entrar. Si el navegador bloquea el almacenamiento, se muestra un aviso.
  Cerrar la página con cambios pendientes muestra una advertencia cuando el navegador lo permite.
- Las escrituras son seriales y usan la revisión de la fila para evitar pisar cambios de otro dispositivo
  o pestaña. Si hay conflicto, se bloquea la edición y «Recargar nube» pide confirmación antes de
  descartar los pendientes de esa cuenta en este navegador. **No hay fusión automática de conflictos.**
- No hay suscripción en tiempo real: otro dispositivo obtiene lo más reciente al entrar o al usar
  «Recargar nube». Tras cerrar sesión se oculta el progreso, pero la caché queda en ese navegador para
  recuperar pendientes; no está cifrada y no protege frente a otras personas con acceso al mismo perfil
  de navegador. No uses un perfil compartido para datos privados.
- Esta versión guarda el estado completo por usuario; para historiales muy grandes convendría
  normalizar entrenos/series y paginar.

## Verificación

```bash
npm test       # Node + jsdom, Supabase simulado; sin credenciales
npm run check # comprobación de sintaxis
npm run build
```

Las pruebas cubren login, registro, Google, recuperación, cierre de sesión, aislamiento de cachés,
importación, fallos de red, escrituras en vuelo y revisiones en conflicto.

### Prueba end-to-end de compartir rutinas

Requiere Docker y [Supabase CLI](https://supabase.com/docs/guides/cli). Levanta un Supabase local
(aplica las migraciones automáticamente; no toca tu proyecto en la nube) y ejecuta la prueba:

```bash
supabase start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta,mailpit
npm run test:e2e
supabase stop   # al terminar
```

`tests/e2e/share-routine.e2e.test.js` usa la app compilada en jsdom. Alice inicia sesión, crea una rutina
y la comparte. Se comprueba que no puede enviársela a sí misma y que el `mailto:` va dirigido a Bob con el enlace.
Bob abre el enlace sin cuenta, se registra y la rutina aparece en sus favoritas y en su fila de la nube.
Reabrir el enlace no la duplica, Carol no puede usarlo, nadie lee enlaces ajenos y un anónimo no
puede reclamarlos. `npm test` no incluye esta prueba.

Para validar las políticas **en una BD Supabase de desarrollo** después de la migración, ejecuta
`supabase/tests/user_progress.test.sql` en SQL Editor con privilegios de administrador y pgTAP
disponible. Sus 17 aserciones prueban acceso propio, denegación anónima, aislamiento entre dos cuentas
y revisión gestionada por el servidor. Todo se ejecuta en una transacción que termina en `rollback`.
También puede usarse el runner `supabase test db` si se configura un proyecto local con Supabase CLI.

Antes de publicar, prueba con tu proyecto real: registro/confirmación y Google; recuperación por correo;
crear un entreno y verlo en otro navegador; confirmar que otra cuenta no ve ni modifica esos datos;
simular desconexión y un conflicto desde dos pestañas. Las pruebas simuladas no validan tus credenciales,
SMTP, URLs de OAuth ni el despliegue de las políticas.

## Estructura

```
index.html
src/main.js        # catálogo, vistas, lógica de entreno, gráfica y temporizador
src/account.js     # pantalla de acceso y ciclo de sesión
src/supabase.js    # cliente con configuración pública
src/store.js       # persistencia local, cachés por cuenta e importación
src/share.js       # enlaces de importación pendientes y rutinas recibidas
src/routines.js    # normalización y copias independientes de rutinas favoritas
src/cloud-store.js # sincronización serial y control de revisiones
src/style.css
supabase/migrations/
supabase/tests/
supabase/config.toml  # Supabase local para la prueba end-to-end
scripts/e2e.sh
tests/e2e/
tests/
```

## Notas

- Los datos salen de `@bryllim/workout-guide/manifest.json` y las URLs de imagen de `getAssetUrl(slug, frame)`
  (según la guía del paquete, resuelve URLs de CDN, así que hace falta conexión para ver las ilustraciones).
- Las ilustraciones usan siempre un fondo oscuro, coherente con el resto de la interfaz.
- Licencia de las ilustraciones: CC BY-SA 4.0 (arte original de Everkinetic, ampliado por Bryl Lim).
  La atribución ya aparece al pie del catálogo; consérvala si publicas la app.
