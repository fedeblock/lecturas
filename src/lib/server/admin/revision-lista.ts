import { eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { revisionDuplicado } from '../db/schema';

// Vista paginada y proyectada de la cola de revisión, para la pantalla de
// administración. `revisionesPendientes()` (Task 15, Step 1-3) devuelve cada
// fila entera, `payload` incluido — con ~210 casos reales eso son ~210
// registros completos, sinopsis incluida, en cada render. Esta vista solo
// trae las columnas que la lista necesita para decidir "fundir" o "separar",
// y nunca selecciona `payload`: `resolverRevision` lo vuelve a leer de la
// base de datos por su cuenta, así que la ruta no lo necesita en ningún momento.
export type RevisionResumen = {
  id: number;
  titulo: string;
  autores: string;
  isbn: string | null;
  motivo: string;
  candidatos: { edicionId: number; titulo: string }[];
  creado: Date;
};

export const TAMANO_PAGINA = 25;

export async function revisionesPendientesPagina(
  pagina: number
): Promise<{ filas: RevisionResumen[]; total: number; totalPaginas: number }> {
  const paginaSegura = Number.isFinite(pagina) && pagina >= 1 ? Math.trunc(pagina) : 1;

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(revisionDuplicado)
    .where(eq(revisionDuplicado.resuelto, false));

  const totalPaginas = Math.max(Math.ceil(total / TAMANO_PAGINA), 1);
  const desplazamiento = (Math.min(paginaSegura, totalPaginas) - 1) * TAMANO_PAGINA;

  const filas = await db
    .select({
      id: revisionDuplicado.id,
      titulo: revisionDuplicado.titulo,
      autores: revisionDuplicado.autores,
      isbn: revisionDuplicado.isbn,
      motivo: revisionDuplicado.motivo,
      candidatos: revisionDuplicado.candidatos,
      creado: revisionDuplicado.creado
    })
    .from(revisionDuplicado)
    .where(eq(revisionDuplicado.resuelto, false))
    .orderBy(revisionDuplicado.creado, revisionDuplicado.id)
    .limit(TAMANO_PAGINA)
    .offset(desplazamiento);

  return { filas, total, totalPaginas };
}
