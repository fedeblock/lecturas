import { nombreApp } from '../nombre';
/** El correo con el enlace para elegir contraseña. */
import { eq } from 'drizzle-orm';
import { m } from '$lib/paraglide/messages.js';
import { db } from '../db';
import { usuario } from '../db/schema';
import { correoConfigurado, enviarCorreo } from '../correo';
import { ErrorAltaUsuario } from '../admin/usuarios';
import { anularEnlace, crearEnlace, VIGENCIA_ENLACE_MS } from './enlaces';

/**
 * Hacen falta las dos cosas. Sin `ORIGIN` no hay dirección que poner en el
 * enlace, y sacarla de la petición (la cabecera `Host`) dejaría que quien la
 * falsee reciba el enlace de otra persona en su propio servidor.
 */
export function invitacionDisponible(): boolean {
  return correoConfigurado() && Boolean(process.env.ORIGIN);
}

export async function enviarEnlace(usuarioId: number): Promise<void> {
  if (!invitacionDisponible()) throw new ErrorAltaUsuario(m.cuentas_sin_correo());
  const [u] = await db.select({
    nombre: usuario.nombre, email: usuario.email, idioma: usuario.idioma, activo: usuario.activo
  }).from(usuario).where(eq(usuario.id, usuarioId)).limit(1);
  if (!u) throw new ErrorAltaUsuario(m.dom_cuenta_no_existe());
  if (!u.activo) throw new ErrorAltaUsuario(m.cuentas_envio_inactiva());

  const token = await crearEnlace(usuarioId);
  // El idioma de quien RECIBE, no el de quien pulsa el botón.
  const idioma = { locale: u.idioma ?? 'es' } as const;
  try {
    await enviarCorreo({
      a: u.email,
      asunto: m.correo_acceso_asunto({ app: nombreApp() }, idioma),
      texto: m.correo_acceso_texto({
        app: nombreApp(),
        nombre: u.nombre,
        email: u.email,
        enlace: new URL(`/clave/${token}`, process.env.ORIGIN).href,
        horas: VIGENCIA_ENLACE_MS / 3_600_000
      }, idioma)
    });
  } catch (e) {
    await anularEnlace(usuarioId);
    // El detalle del servidor de correo va al registro, no a la pantalla.
    console.error('[invitacion] could not send the access link:', e instanceof Error ? e.message : e);
    throw new ErrorAltaUsuario(m.cuentas_envio_fallo());
  }
}
