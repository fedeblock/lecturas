import nodemailer from 'nodemailer';

/**
 * El correo sale por SMTP y no por una API: la cuenta de Brevo que hay en el
 * servidor acepta SMTP con STARTTLS en el 587, así que no hace falta ni una
 * llave de API ni un endpoint distinto.
 *
 * Toda la configuración viene del entorno (ver `.env.example`), así que ninguna
 * credencial entra en el repositorio. Sin la configuración el módulo falla
 * antes de tocar la red, con un mensaje que dice qué falta.
 */
function credales() {
  return {
    host: process.env.SMTP_HOST,
    puerto: process.env.SMTP_PORT,
    usuario: process.env.SMTP_USER,
    clave: process.env.SMTP_PASS
  };
}

/** El remitente que figura en el correo. Sin él el servidor rechaza el envío. */
function remitente() {
  return process.env.SMTP_FROM ?? credales().usuario;
}

/**
 * El transporte SMTP.
 *
 * Se crea por llamada y nodemailer lo reutiliza internamente: cada `sendMail`
 * comparte una conexión con pool, así que abrir uno por correo no vuelve a
 * negociar TLS en cada envío.
 */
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
