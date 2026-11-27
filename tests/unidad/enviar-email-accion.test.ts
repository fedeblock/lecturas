import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { limit, enviarCorreo, guardarDestinatario } = vi.hoisted(() => ({
  limit: vi.fn(), enviarCorreo: vi.fn(), guardarDestinatario: vi.fn()
}));
vi.mock('$lib/server/db', () => ({
  db: { update: () => ({ set: () => ({ where: guardarDestinatario }) }), select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit }) }) }) }) }
}));
vi.mock('$lib/server/correo', () => ({ enviarCorreo }));

import { actions } from '../../src/routes/obra/[id]/+page.server';

const enviar = (fields: Record<string, string>, usuario = true) => actions.enviarEmail({
  locals: { usuario: usuario ? { id: 1 } : null },
  params: { id: '1' },
  request: new Request('http://localhost/obra/1?/enviarEmail', {
    method: 'POST',
    body: new URLSearchParams({ ejemplarId: '7', formato: 'EPUB', destinatario: 'lectora@example.invalid', ...fields })
  })
} as Parameters<typeof actions.enviarEmail>[0]);

let biblioteca: string;
const directorioOriginal = process.cwd();
beforeEach(() => {
  biblioteca = mkdtempSync(join(tmpdir(), 'lecturas-bench-'));
  mkdirSync(join(biblioteca, 'Ejemplo'));
  writeFileSync(join(biblioteca, 'Ejemplo', 'Libro.epub'), 'ebook de prueba');
  const db = new Database(join(biblioteca, 'metadata.db'));
  db.exec(`
    CREATE TABLE books (id INTEGER, path TEXT);
    CREATE TABLE data (book INTEGER, format TEXT, name TEXT);
    INSERT INTO books VALUES (3, 'Ejemplo');
    INSERT INTO data VALUES (3, 'EPUB', 'Libro');
  `);
  db.close();
  vi.stubEnv('CALIBRE_LIBRARY_PATH', biblioteca);
  limit.mockReset().mockResolvedValue([{ calibreBookId: 3, titulo: 'Libro de prueba', tipo: 'digital' }]);
  enviarCorreo.mockReset().mockResolvedValue({ accepted: ['lectora@example.invalid'] });
  guardarDestinatario.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  process.chdir(directorioOriginal);
  vi.unstubAllEnvs();
  rmSync(biblioteca, { recursive: true, force: true });
});

describe('Acción enviarEmail', () => {
  it('conserva el éxito si el correo se envió pero no se pudo recordar el destinatario', async () => {
    guardarDestinatario.mockRejectedValueOnce(new Error('base no disponible'));
    const registro = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await enviar({})).toEqual({ enviado: true });
      expect(enviarCorreo).toHaveBeenCalledOnce();
    } finally {
      registro.mockRestore();
    }
  });
  it('envía el formato correcto como adjunto desde Calibre', async () => {
    expect(await enviar({})).toEqual({ enviado: true });
    expect(enviarCorreo).toHaveBeenCalledOnce();
    expect(enviarCorreo).toHaveBeenCalledWith(expect.objectContaining({
      a: 'lectora@example.invalid',
      adjuntos: [{ path: expect.stringMatching(/\/Ejemplo\/Libro\.epub$/), filename: 'Libro de prueba.epub' }]
    }));
  });
  it('rechaza una sesión ausente sin consultar la base', async () => {
    expect(await enviar({}, false)).toHaveProperty('status', 401);
    expect(limit).not.toHaveBeenCalled();
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
  it('rechaza una dirección inválida', async () => {
    expect(await enviar({ destinatario: 'incorrecta' })).toHaveProperty('status', 400);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
  it.each(['a@b.com:foo', 'x:a@example.com;', 'a,b@example.com'])('rechaza sintaxis de listas o grupos (%s)', async (destinatario) => {
    expect(await enviar({ destinatario })).toHaveProperty('status', 400);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
  it('rechaza los ejemplares físicos', async () => {
    limit.mockResolvedValue([{ calibreBookId: 3, titulo: 'Libro de prueba', tipo: 'fisico' }]);
    expect(await enviar({})).toHaveProperty('status', 404);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
  it('rechaza un formato que no existe', async () => {
    expect(await enviar({ formato: 'PDF' })).toHaveProperty('status', 404);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
  it('devuelve un fallo controlado si el transporte falla', async () => {
    enviarCorreo.mockRejectedValue(new Error('SMTP simulado no disponible'));
    expect(await enviar({})).toHaveProperty('status', 500);
  });
  it.each([undefined, '', '   '])('rechaza Calibre sin configurar (%j) aunque el directorio actual contenga libros', async (ruta) => {
    process.chdir(biblioteca);
    vi.stubEnv('CALIBRE_LIBRARY_PATH', ruta);
    expect(await enviar({})).toHaveProperty('status', 500);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
  it('devuelve un fallo controlado cuando la biblioteca no está disponible', async () => {
    rmSync(join(biblioteca, 'metadata.db'));
    expect(await enviar({})).toHaveProperty('status', 500);
    expect(enviarCorreo).not.toHaveBeenCalled();
  });
});
