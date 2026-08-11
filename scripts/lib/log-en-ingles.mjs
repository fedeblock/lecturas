/**
 * Todo lo que un script o el cron escriban va en INGLÉS.
 *
 * La aplicación tiene dos idiomas y su idioma de origen es el castellano, así
 * que fuera de un pedido `getLocale()` cae a `baseLocale` y cualquier mensaje
 * del dominio saldría en castellano. En una pantalla eso es lo correcto; en un
 * registro no: el log lo lee quien despliega, y este proyecto se publica.
 *
 * Se fuerza acá y no en cada módulo porque varios de esos mensajes viajan a LOS
 * DOS SITIOS. `sincronizarCalibre`, el enriquecimiento y la indexación se
 * disparan desde un botón del administrador y también desde el cron, y las
 * rutas pasan su `e.message` a la pantalla. Volverlos literales en inglés le
 * daría un error en inglés a quien usa la app en castellano; forzando el idioma
 * en el arranque del script, la misma frase sale traducida en la pantalla y en
 * inglés en el registro.
 *
 * Va dentro del `--import` que ya usan todos los scripts y la línea de cron
 * documentada en `docs/despliegue.md`: un `--import` nuevo obligaría a editar
 * el crontab de cada instalación.
 *
 * El `try` no es adorno. `src/lib/paraglide` es código GENERADO y está en el
 * `.gitignore`, así que en un checkout limpio no existe hasta que corre
 * `npm run prepare`. Sin la guarda, un script lanzado antes de eso fallaría al
 * arrancar por un motivo que no tiene nada que ver con lo que iba a hacer.
 */
try {
  const { overwriteGetLocale } = await import('../../src/lib/paraglide/runtime.js');
  overwriteGetLocale(() => 'en');
} catch {
  // Sin catálogo compilado no hay nada que forzar: los mensajes todavía no
  // existen, y el script falla —si falla— por su propia causa.
}
