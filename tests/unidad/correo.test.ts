import { describe, it, expect, vi, afterEach } from 'vitest';
import { enviarCorreo } from '../../src/lib/server/correo';

// El transporte real no se toca: se reemplaza por uno que registra lo que
// le pide el módulo, así que la prueba dice si el correo que se arma es el
// que hay que mandar sin depender de un servidor SMTP.
vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({ sendMail: vi.fn() }))
  }
}));

const nodemailer = (await import('nodemailer')).default;

const CLAVES = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'SMTP_SECURE', 'SMTP_REQUIRE_TLS', 'SMTP_TLS_SERVERNAME'] as const;

const BASE: Record<string, string> = {
  SMTP_HOST: 'smtp-relay.brevo.com',
  SMTP_PORT: '587',
  SMTP_USER: 'cuenta@smtp-brevo.com',
  SMTP_PASS: 'clave',
  SMTP_FROM: 'remitente@ejemplo.com'
};

/** Pone las variables SMTP y devuelve una función que las deja como estaban. */
function conEntorno(extra: Record<string, string | undefined>) {
  const guardado: Record<string, string | undefined> = {};
  for (const clave of CLAVES) guardado[clave] = process.env[clave];

  for (const clave of CLAVES) {
    if (extra[clave] === undefined) delete process.env[clave];
    else process.env[clave] = extra[clave];
  }

  return () => {
    for (const clave of CLAVES) {
      if (guardado[clave] === undefined) delete process.env[clave];
      else process.env[clave] = guardado[clave];
    }
  };
}

/** El último transporte que `enviarCorreo` abrió, con lo que le pidió. */
function ultimoTransporte() {
  const createTransport = vi.mocked(nodemailer.createTransport);
  const transporte = createTransport.mock.results.at(-1)?.value;
  return { createTransport, transporte };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('enviarCorreo', () => {
  it('configura el transporte con lo que dice el entorno', async () => {
    const restaurar = conEntorno(BASE);
    try {
      await enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' });

      expect(vi.mocked(nodemailer.createTransport)).toHaveBeenCalledWith({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: 'cuenta@smtp-brevo.com', pass: 'clave' }
      });
    } finally {
      restaurar();
    }
  });

  it('valida el certificado de Brevo al conectar por un túnel local', async () => {
    const restaurar = conEntorno({ ...BASE, SMTP_HOST: '127.0.0.1', SMTP_PORT: '1587', SMTP_TLS_SERVERNAME: 'smtp-relay.brevo.com' });
    try {
      await enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' });
      expect(vi.mocked(nodemailer.createTransport)).toHaveBeenCalledWith(expect.objectContaining({
        host: '127.0.0.1', port: 1587, requireTLS: true,
        tls: { servername: 'smtp-relay.brevo.com' }
      }));
    } finally { restaurar(); }
  });

  it('usa el puerto 465 en TLS implícito cuando el entorno lo dice', async () => {
    const restaurar = conEntorno({ ...BASE, SMTP_PORT: '465', SMTP_SECURE: 'true' });
    try {
      await enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' });

      expect(vi.mocked(nodemailer.createTransport)).toHaveBeenCalledWith(
        expect.objectContaining({ port: 465, secure: true })
      );
    } finally {
      restaurar();
    }
  });

  it('manda el remitente, el destinatario, el asunto, el texto y los adjuntos', async () => {
    const restaurar = conEntorno(BASE);
    try {
      await enviarCorreo({
        a: 'lector@ejemplo.com',
        asunto: 'Dune (EPUB)',
        texto: 'El ebook Dune te llega como adjunto, en formato EPUB.',
        adjuntos: [{ path: '/libros/Dune.epub', filename: 'Dune.epub' }]
      });

      expect(ultimoTransporte().transporte.sendMail).toHaveBeenCalledWith({
        from: 'remitente@ejemplo.com',
        to: 'lector@ejemplo.com',
        subject: 'Dune (EPUB)',
        text: 'El ebook Dune te llega como adjunto, en formato EPUB.',
        attachments: [{ path: '/libros/Dune.epub', filename: 'Dune.epub' }]
      });
    } finally {
      restaurar();
    }
  });

  it('cae al remitente SMTP_USER cuando no hay SMTP_FROM', async () => {
    const restaurar = conEntorno({ ...BASE, SMTP_FROM: undefined });
    try {
      await enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' });

      expect(ultimoTransporte().transporte.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ from: 'cuenta@smtp-brevo.com' })
      );
    } finally {
      restaurar();
    }
  });

  it.each(['', '   '])('usa SMTP_USER con SMTP_FROM vacío (%j)', async (from) => {
    const restaurar = conEntorno({ ...BASE, SMTP_FROM: from });
    try {
      await enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' });
      expect(ultimoTransporte().transporte.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({ from: BASE.SMTP_USER })
      );
    } finally {
      restaurar();
    }
  });

  it('falla sin la configuración SMTP, antes de tocar la red', async () => {
    const restaurar = conEntorno({ SMTP_HOST: undefined, SMTP_USER: undefined, SMTP_PASS: undefined });
    try {
      await expect(enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' })).rejects.toThrow(
        'Falta la configuración SMTP'
      );
      expect(vi.mocked(nodemailer.createTransport)).not.toHaveBeenCalled();
    } finally {
      restaurar();
    }
  });

  it('propaga el fallo del servidor SMTP', async () => {
    const restaurar = conEntorno(BASE);
    try {
      vi.mocked(nodemailer.createTransport).mockImplementationOnce(
        () =>
          ({
            sendMail: vi.fn().mockRejectedValue(new Error('550 relay denied'))
          }) as unknown as ReturnType<typeof nodemailer.createTransport>
      );

      await expect(enviarCorreo({ a: 'a@ejemplo.com', asunto: 'Asunto', texto: 'Cuerpo' })).rejects.toThrow(
        '550 relay denied'
      );
    } finally {
      restaurar();
    }
  });
});