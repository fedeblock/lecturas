import { error, fail } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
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
  if (locals.usuario?.rol !== 'admin') error(403, m.error_solo_admin());

  const pagina = Number(url.searchParams.get('pagina')) || 1;
  const { filas, total, totalPaginas } = await revisionesPendientesPagina(pagina);
  // `pagina` puede llegar fraccionaria o fuera de rango desde el query
  // string (?pagina=1.7): se sanea con el mismo criterio que usó el offset
  // de la consulta, para no mostrar "Página 1.7 de N" con links a 0.7/2.7.
  const paginaSegura = Math.min(Math.max(Math.trunc(pagina), 1), totalPaginas);
  return { casos: filas, total, totalPaginas, pagina: paginaSegura };
};

export const actions: Actions = {
  resolver: async ({ request, locals }) => {
    // `resolverRevision` no comprueba por su cuenta quién la llama — a
    // diferencia de `moverEjemplar` o `prestar`, confía en quien la invoca.
    // Como el load no corre en un POST, esta comprobación es la única
    // guardia real de esta acción.
    if (locals.usuario?.rol !== 'admin') return fail(403, { error: m.error_no_autorizado() });

    const datos = await request.formData();
    const id = idPositivo(datos.get('id'));
    const tipo = String(datos.get('tipo'));

    if (id === null) return fail(400, { error: m.error_revision_invalida() });

    const edicionId = idPositivo(datos.get('edicionId'));
    const decision =
      tipo === 'fundir' && edicionId !== null
        ? { tipo: 'fundir' as const, edicionId }
        : tipo === 'separar'
          ? { tipo: 'separar' as const }
          : null;

    if (!decision) {
      return fail(400, { error: m.ruta_elegi_fundir_o_separar() });
    }

    try {
      await resolverRevision(id, decision, locals.usuario.id);
    } catch (e) {
      return fail(400, { error: e instanceof Error ? e.message : m.ruta_error_resolver_caso() });
    }
  }
};
