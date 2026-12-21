# Draft de Invierno · Liga Uesita

Web para el draft del miércoles 23 de diciembre. Cada mánager entra desde el móvil con su PIN; todos ven en directo quién está eligiendo y cuánto lleva; solo quien tiene el turno puede robar, y la API comprueba todas las reglas.

## Reglas que aplica

- 12 mánagers, 2 rondas en serpiente: R1 del último al primero, R2 del primero al último (el 1.º elige dos veces seguidas). 24 turnos.
- 5 protegidos obligatorios por mánager (listas públicas). Sin ellos no se puede lanzar el draft.
- Solo se roba a rivales, no se puede pasar, tiempo ilimitado por turno.
- Quien pierde un jugador queda blindado el resto de esa ronda.
- Un jugador robado queda protegido para su nuevo dueño durante el resto del draft.
- Máximo 2 robos al mismo mánager.
- Portero de otro club: solo avisa.
- No muestra valores ni saldos; la liquidación se hace fuera. La pestaña Plantillas muestra ganados y perdidos de cada uno y un resumen para WhatsApp.

El admin puede deshacer el último turno, saltar un turno (emergencias) y reiniciar.

## Puesta en marcha (una vez)

### 1. Firebase (con la cuenta que vayas a usar)
1. Crea un proyecto en https://console.firebase.google.com (plan gratuito Spark).
2. **Firestore Database → Crear base de datos** → modo producción → región `eur3` o `europe-southwest1`.
3. **Firestore → Reglas**: pega el contenido de `firestore.rules` y publica.
4. **Configuración del proyecto → General → Tus apps → Web (</>)**: registra una app y copia el objeto `firebaseConfig` en `public/config.js` (sustituye `firebase: null`).
5. **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada**: descarga el JSON. No lo subas a ningún repositorio.

### 2. Vercel
1. Crea un proyecto con esta carpeta (subiéndola a GitHub e importándola, o con `vercel` desde la terminal). Preset: *Other*. Sin comando de build.
2. En **Settings → Environment Variables** añade:
   - `FIREBASE_SERVICE_ACCOUNT`: el contenido completo del JSON de la cuenta de servicio.
   - `ADMIN_PIN`: el PIN de admin que quieras (solo tú).
3. Vuelve a desplegar para que coja las variables.

### 3. Antes del draft
1. Abre `https://TU-WEB/#admin` y entra con el `ADMIN_PIN`.
2. **Plantillas**: la mañana del 23, ya cerrado el mercado del 22, abre Biwenger, pega `tools/biwenger-export.js` en la consola del navegador (F12) y pega el resultado en *Importar*. Puedes reimportar las veces que haga falta mientras no se haya lanzado: se conservan los protegidos.
3. **Protegidos**: marca los 5 de cada mánager según las listas del día 22.
4. **PINs**: «Ver PINs» → «Copiar mensaje» y mándaselo a cada uno por privado.
5. **Lanzar draft** cuando toque.

Para ensayar sin tocar los datos reales: `https://TU-WEB/?demo`.

## Estructura
- `public/engine.js`: reglas (lo usan la API y la web).
- `api/login.js`, `api/pick.js`, `api/admin.js`: funciones de Vercel; escriben en Firestore con transacciones.
- `public/app.js`, `public/index.html`: interfaz móvil y panel de admin.
- `firestore.rules`: el navegador solo puede leer el estado del draft; PINs y escrituras, solo la API.
- `npm test`: pruebas del motor y de la API (con un Firestore simulado).
