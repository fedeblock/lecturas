import nodemailer from 'nodemailer';

/** Configuración SMTP del entorno; las credenciales no se guardan en código. */
function credales() {
  return {
    host: process.env.SMTP_HOST,
    puerto: process.env.SMTP_PORT,
    usuario: process.env.SMTP_USER,
    clave: process.env.SMTP_PASS
  };
}

/** Si hay con qué enviar. No comprueba que las credenciales sirvan. */
export function correoConfigurado(): boolean {
  const { host, usuario, clave } = credales();
  return Boolean(host && usuario && clave);
}

/** El remitente que figura en el correo. Sin él el servidor rechaza el envío. */
function remitente() {
  return process.env.SMTP_FROM?.trim() || credales().usuario;
}

/** Un transporte sin pool por envío; Nodemailer cierra la conexión al terminar. */
function transporte() {
  const { host, usuario, clave } = credales();
  if (!host || !usuario || !clave) {
    throw new Error('Falta la configuración SMTP: SMTP_HOST, SMTP_USER y SMTP_PASS.');
  }

  return nodemailer.createTransport({
    host,
    port: Number(credales().puerto ?? 587),
    // 587 = STARTTLS: el TLS se negocia después del saludo. 465 = TLS
    // implícito, donde el túnel ya está puesto antes del saludo. Son dos
    // servidores distintos y no se pueden intercambiar.
    secure: process.env.SMTP_SECURE === 'true',
    // Evitar AUTH y adjuntos en claro si el servidor no ofrece STARTTLS.
    // La excepción explícita permite probar contra un SMTP local sin TLS.
    requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
    // El túnel conecta a localhost; el certificado sigue siendo el de Brevo.
    ...(process.env.SMTP_TLS_SERVERNAME?.trim()
      ? { tls: { servername: process.env.SMTP_TLS_SERVERNAME.trim() } }
      : {}),
    auth: { user: usuario, pass: clave }
  });
}

/**
 * Envía un correo con adjuntos.
 *
 * Devuelve la respuesta del servidor SMTP. Cualquier fallo —de configuración,
 * de conexión o del propio servidor— sale como un `Error` con el texto del
 * servidor: es lo único que dice algo útil cuando el correo no llega.
 */
export async function enviarCorreo({
  a,
  asunto,
  texto,
  adjuntos = []
}: {
  a: string;
  asunto: string;
  texto: string;
  adjuntos?: Array<{ path: string; filename: string }>;
}): Promise<unknown> {
  try {
    return await transporte().sendMail({
      from: remitente(),
      to: a,
      subject: asunto,
      text: texto,
      attachments: adjuntos
    });
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : String(e));
  }
}
