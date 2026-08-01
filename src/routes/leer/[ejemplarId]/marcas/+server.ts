import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { ejemplar } from '$lib/server/db/schema';
import { crearMarca, borrarMarca, editarMarca } from '$lib/server/lecturas/marcas';
import { formatoParaLeer } from '$lib/lector/formatos';
import type { TipoMarca, Visibilidad } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

/**
 * Crear, editar y borrar marcas desde el lector.
 *
 * `+server.ts` y no acciones de formulario porque estas operaciones salen de
 * gestos sobre el texto —soltar una selección, tocar un subrayado— y no de un
 * `<form>`: el cuerpo natural es JSON y la respuesta tiene que volver al
 * componente para dibujar el trazo sin recargar.
 */

/**
 * La edición y el formato salen SIEMPRE del ejemplar, nunca del cuerpo: si
 * vinieran de fuera, cualquiera podría escribir marcas sobre un libro que no
 * está leyendo.
 */
async function libroDe(ejemplarId: number) {
  const [fila] = await db
    .select({ edicionId: ejemplar.edicionId, tipo: ejemplar.tipo, formatos: ejemplar.formatos })
    .from(ejemplar)
    .where(eq(ejemplar.id, ejemplarId))
    .limit(1);

  if (!fila || fila.tipo !== 'digital') error(404, 'Ese ejemplar no tiene fichero para leer.');

  const elegido = formatoParaLeer(fila.formatos);
  if (!elegido) error(404, 'Ese ejemplar no tiene ningún formato que el lector abra.');

  return { edicionId: fila.edicionId, formato: elegido.formato.toUpperCase() };
}

function idDeRuta(valor: string): number {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) error(400, 'Ejemplar inválido.');
  return n;
}

async function cuerpo(request: Request): Promise<Record<string, unknown>> {
  try {
    return (await request.json()) as Record<string, unknown>;
  } catch {
    error(400, 'El cuerpo no es JSON.');
  }
}

export const POST: RequestHandler = async ({ params, request, locals }) => {
  if (!locals.usuario) error(401, 'Necesitás iniciar sesión.');

  const id = idDeRuta(params.ejemplarId);
  const datos = await cuerpo(request);
  const { edicionId, formato } = await libroDe(id);

  const tipo = datos.tipo as TipoMarca;
  if (tipo !== 'marcapagina' && tipo !== 'subrayado' && tipo !== 'nota') {
    error(400, 'Tipo de marca desconocido.');
  }
  if (typeof datos.cfi !== 'string' || typeof datos.fraccion !== 'number') {
    error(400, 'Faltan la posición o la fracción.');
  }

  try {
    const creada = await crearMarca(locals.usuario.id, edicionId, formato, {
      tipo,
      cfi: datos.cfi,
      fraccion: Math.round(datos.fraccion),
      extracto: typeof datos.extracto === 'string' ? datos.extracto : null,
      texto: typeof datos.texto === 'string' ? datos.texto : null,
      visibilidad: datos.visibilidad === 'familia' ? 'familia' : 'privada'
    });
    return json(creada);
  } catch (e) {
    // Las negativas de `crearMarca` ya vienen redactadas en español.
    error(400, e instanceof Error ? e.message : 'No se pudo guardar la marca.');
  }
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
  if (!locals.usuario) error(401, 'Necesitás iniciar sesión.');
  idDeRuta(params.ejemplarId);

  const datos = await cuerpo(request);
  const marcaId = Number(datos.id);
  if (!Number.isInteger(marcaId) || marcaId <= 0) error(400, 'Marca inválida.');

  try {
    const guardada = await editarMarca(marcaId, locals.usuario.id, {
      texto: typeof datos.texto === 'string' ? datos.texto : undefined,
      visibilidad: datos.visibilidad === 'familia'
        ? ('familia' as Visibilidad)
        : datos.visibilidad === 'privada'
          ? ('privada' as Visibilidad)
          : undefined
    });
    return json(guardada);
  } catch (e) {
    error(400, e instanceof Error ? e.message : 'No se pudo guardar la marca.');
  }
};

export const DELETE: RequestHandler = async ({ params, request, locals }) => {
  if (!locals.usuario) error(401, 'Necesitás iniciar sesión.');
  idDeRuta(params.ejemplarId);

  const datos = await cuerpo(request);
  const marcaId = Number(datos.id);
  if (!Number.isInteger(marcaId) || marcaId <= 0) error(400, 'Marca inválida.');

  try {
    await borrarMarca(marcaId, locals.usuario.id);
  } catch (e) {
    error(400, e instanceof Error ? e.message : 'No se pudo borrar la marca.');
  }

  return json({ ok: true });
};
