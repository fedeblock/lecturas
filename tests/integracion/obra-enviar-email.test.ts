import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, ejemplar } from '../../src/lib/server/db/schema';
import { actions, load } from '../../src/routes/obra/[id]/+page.server';
import { enviarCorreo } from '../../src/lib/server/correo';
import { rutaEbook } from '../../src/lib/server/calibre/archivos';
import { limpiarTablas } from '../ayudas/db';

// Solo se sustituyen las fronteras externas: SMTP y la biblioteca de Calibre.
// La acción, la carga de la ficha y la persistencia usan código y base reales.
vi.mock('../../src/lib/server/correo', () => ({ enviarCorreo: vi.fn() }));
vi.mock('../../src/lib/server/calibre/archivos', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/lib/server/calibre/archivos')>(),
  rutaEbook: vi.fn()
}));

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede, ana] = await db.insert(usuario).values([
    { nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id },
    { nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id }
  ]).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  const [ej] = await db.insert(ejemplar).values({
    edicionId: ed.id, propietarioId: fede.id, tipo: 'digital', calibreBookId: 1,
    formatos: [{ formato: 'EPUB', bytes: 100 }]
  }).returning();

  const cargar = (u = fede) => (load as any)({
    params: { id: String(o.id) }, locals: { usuario: u }
  });
  const enviar = (destinatario: string, u: typeof fede | null = fede) => {
    const datos = new FormData();
    datos.set('ejemplarId', String(ej.id));
    datos.set('formato', 'EPUB');
    datos.set('destinatario', destinatario);
    return (actions.enviarEmail as any)({
      request: new Request('http://localhost/obra/1?/enviarEmail', { method: 'POST', body: datos }),
      locals: { usuario: u }
    });
  };
  return { fede, ana, cargar, enviar };
}

describe('destinatario por defecto de los ebooks', () => {
  beforeEach(async () => {
    await limpiarTablas();
    vi.mocked(enviarCorreo).mockReset().mockResolvedValue({});
    vi.mocked(rutaEbook).mockReset().mockResolvedValue('/biblioteca/Dune.epub');
  });

  it('empieza vacío y recuerda el destinatario tras un envío correcto', async () => {
    const { fede, ana, cargar, enviar } = await contexto();
    expect((await cargar()).destinatarioEmail).toBe('');
    expect(await enviar('  lector@ejemplo.com  ')).toMatchObject({ enviado: true });
    expect((await cargar()).destinatarioEmail).toBe('lector@ejemplo.com');
    expect((await cargar(ana)).destinatarioEmail).toBe('');
    const [cuenta] = await db.select().from(usuario).where(eq(usuario.id, fede.id));
    expect(cuenta.email).toBe('f@e.com');
  });

  it('permite cambiar el destinatario y recuerda la nueva dirección', async () => {
    const { cargar, enviar } = await contexto();
    await enviar('primero@ejemplo.com');
    await enviar('segundo@ejemplo.com');
    expect(enviarCorreo).toHaveBeenLastCalledWith(expect.objectContaining({ a: 'segundo@ejemplo.com' }));
    expect((await cargar()).destinatarioEmail).toBe('segundo@ejemplo.com');
  });

  it('conserva el anterior si falla SMTP', async () => {
    const { cargar, enviar } = await contexto();
    await enviar('lector@ejemplo.com');
    vi.mocked(enviarCorreo).mockRejectedValueOnce(new Error('SMTP no disponible'));
    expect((await enviar('otro@ejemplo.com')).status).toBe(500);
    expect((await cargar()).destinatarioEmail).toBe('lector@ejemplo.com');
  });

  it('conserva el anterior con dirección inválida o fichero ausente', async () => {
    const { cargar, enviar } = await contexto();
    await enviar('lector@ejemplo.com');
    expect((await enviar('invalida')).status).toBe(400);
    vi.mocked(rutaEbook).mockResolvedValueOnce(null);
    expect((await enviar('otro@ejemplo.com')).status).toBe(404);
    expect((await cargar()).destinatarioEmail).toBe('lector@ejemplo.com');
  });

  it('rechaza envíos sin sesión', async () => {
    const { enviar } = await contexto();
    expect((await enviar('lector@ejemplo.com', null)).status).toBe(401);
  });
});
