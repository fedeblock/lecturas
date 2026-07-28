import { error } from '@sveltejs/kit';
import { edicionesSinEjemplares } from '$lib/server/admin/ediciones-huerfanas';
import { revisionesPendientesPagina } from '$lib/server/admin/revision-lista';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  // El link de "Admin" en la navegación solo se muestra a un rol admin, pero
  // eso no protege la ruta: cualquiera que escriba la URL a mano llega igual
  // si no hay una comprobación acá.
  if (locals.usuario?.rol !== 'admin') error(403, 'Esta sección es solo para administradores.');

  const [primeraPagina, huerfanas] = await Promise.all([
    revisionesPendientesPagina(1),
    edicionesSinEjemplares()
  ]);

  return { totalRevisiones: primeraPagina.total, huerfanas };
};
