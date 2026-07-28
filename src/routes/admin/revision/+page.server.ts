import { error, fail } from '@sveltejs/kit';
import { resolverRevision } from '$lib/server/admin/revision';
import { revisionesPendientesPagina } from '$lib/server/admin/revision-lista';
import type { Actions, PageServerLoad } from './$types';

// Number(null) es 0 y Number.isInteger(0) es true: exigir > 0 descarta un
// campo ausente además de negativos, ya que los ids son seriales de Postgres.
function idPositivo(valor: FormDataEntryValue | null): number | null {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const load: PageServerLoad = async ({ locals, url }) => {
  if (locals.usuario?.rol !== 'admin') error(403, 'Esta sección es solo para administradores.');

  const pagina = Number(url.searchParams.get('pagina')) || 1;
  const { filas, total, totalPaginas } = await revisionesPendientesPagina(pagina);
  return { casos: filas, total, totalPaginas, pagina: Math.min(Math.max(pagina, 1), totalPaginas) };
};

export const actions: Actions = {
  resolver: async ({ request, locals }) => {
    // `resolverRevision` no comprueba por su cuenta quién la llama — a
    // diferencia de `moverEjemplar` o `prestar`, confía en quien la invoca.
    // Como el load no corre en un POST, esta comprobación es la única
    // guardia real de esta acción.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: 'No autorizado.' });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    const tipo = String(datos.get('tipo'));

    if (id === null) return fail(400, { error: 'Revisión inválida.' });

    const edicionId = idPositivo(datos.get('edicionId'));
    const decision =
      tipo === 'fundir' && edicionId !== null
        ? { tipo: 'fundir' as const, edicionId }
        : tipo === 'separar'
          ? { tipo: 'separar' as const }
          : null;

    if (!decision) {
      return fail(400, { error: 'Elegí fundir con una edición o separar.' });
    }

    try {
      await resolverRevision(id, decision, locals.usuario.id);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : 'No se pudo resolver el caso.' });
    }
  }
};
