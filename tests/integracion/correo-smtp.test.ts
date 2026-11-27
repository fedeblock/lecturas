import { createServer, type Socket } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enviarCorreo } from '../../src/lib/server/correo';

/** SMTP local: captura el mensaje MIME que genera Nodemailer, sin enviar fuera. */
async function smtpLocal(rechazar = false) {
  const mensajes: string[] = [];
  const conexiones = new Set<Socket>();
  let autenticaciones = 0;
  const servidor = createServer((socket) => {
    conexiones.add(socket);
    socket.on('close', () => conexiones.delete(socket));
    socket.setEncoding('utf8');
    socket.write('220 localhost SMTP de prueba\r\n');
    let pendiente = '';
    let datos: string[] | null = null;
    socket.on('data', (trozo) => {
      pendiente += trozo;
      let fin: number;
      while ((fin = pendiente.indexOf('\r\n')) !== -1) {
        const linea = pendiente.slice(0, fin);
        pendiente = pendiente.slice(fin + 2);
        if (datos) {
          if (linea === '.') {
            mensajes.push(datos.join('\r\n'));
            datos = null;
            socket.write('250 mensaje aceptado\r\n');
          } else datos.push(linea.startsWith('..') ? linea.slice(1) : linea);
        } else if (/^EHLO/i.test(linea)) socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH PLAIN/i.test(linea)) { autenticaciones++; socket.write('235 autenticado\r\n'); }
        else if (/^RCPT TO/i.test(linea) && rechazar) socket.write('550 destinatario rechazado\r\n');
        else if (/^(MAIL FROM|RCPT TO|RSET)/i.test(linea)) socket.write('250 OK\r\n');
        else if (linea === 'DATA') { datos = []; socket.write('354 enviar mensaje\r\n'); }
        else if (linea === 'QUIT') socket.end('221 fin\r\n');
        else socket.write('500 comando desconocido\r\n');
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', resolve);
  });
  const direccion = servidor.address();
  if (!direccion || typeof direccion === 'string') throw new Error('Sin puerto SMTP');
  for (const [clave, valor] of Object.entries({
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(direccion.port), SMTP_SECURE: 'false', SMTP_REQUIRE_TLS: 'false',
    SMTP_USER: 'remitente@example.invalid', SMTP_PASS: 'solo-prueba', SMTP_FROM: ''
  })) vi.stubEnv(clave, valor);
  return {
    mensajes,
    get autenticaciones() { return autenticaciones; },
    cerrar: () => new Promise<void>((resolve, reject) => {
      for (const conexion of conexiones) conexion.destroy();
      servidor.close((error) => error ? reject(error) : resolve());
    })
  };
}

afterEach(() => vi.unstubAllEnvs());

describe('correo por SMTP real local', () => {
  it('exige STARTTLS por defecto antes de autenticar o transmitir', async () => {
    const smtp = await smtpLocal();
    vi.stubEnv('SMTP_REQUIRE_TLS', undefined);
    try {
      await expect(enviarCorreo({ a: 'lectora@example.invalid', asunto: 'Libro', texto: 'Tu ebook' }))
        .rejects.toThrow(/STARTTLS/i);
      expect(smtp.autenticaciones).toBe(0);
      expect(smtp.mensajes).toHaveLength(0);
    } finally { await smtp.cerrar(); }
  });
  it('transmite el remitente de respaldo y los bytes del ebook en el MIME', async () => {
    const smtp = await smtpLocal();
    const directorio = await mkdtemp(join(tmpdir(), 'lecturas-smtp-'));
    const contenido = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x7f]);
    try {
      const fichero = join(directorio, 'Libro.epub');
      await writeFile(fichero, contenido);
      await enviarCorreo({ a: 'lectora@example.invalid', asunto: 'Libro', texto: 'Tu ebook',
        adjuntos: [{ path: fichero, filename: 'Libro.epub' }] });
      expect(smtp.mensajes).toHaveLength(1);
      const mensaje = smtp.mensajes[0];
      expect(mensaje).toContain('From: remitente@example.invalid');
      expect(mensaje).toContain('To: lectora@example.invalid');
      expect(mensaje).toContain('Content-Disposition: attachment; filename=Libro.epub');
      const adjunto = mensaje.split('Content-Disposition: attachment; filename=Libro.epub')[1];
      const base64 = adjunto.split('\r\n\r\n')[1].split('\r\n--')[0].replace(/\s/g, '');
      expect(Buffer.from(base64, 'base64')).toEqual(contenido);
    } finally {
      await smtp.cerrar();
      await rm(directorio, { recursive: true, force: true });
    }
  });
  it('propaga un rechazo SMTP y no transmite el mensaje', async () => {
    const smtp = await smtpLocal(true);
    try {
      await expect(enviarCorreo({ a: 'lectora@example.invalid', asunto: 'Libro', texto: 'Tu ebook' }))
        .rejects.toThrow('550 destinatario rechazado');
      expect(smtp.mensajes).toHaveLength(0);
    } finally { await smtp.cerrar(); }
  });
});
