import { error } from '@sveltejs/kit';
import { m } from '$lib/paraglide/messages.js';
import { edicionesSinEjemplares } from '$lib/server/admin/ediciones-huerfanas';
import { revisionesPendientesPagina } from '$lib/server/admin/revision-lista';
import { lotesReversibles } from '$lib/server/importacion/ejecutar';
import { estadisticasUsuarios, localizacionesConUso } from '$lib/server/admin/usuarios';
import type { PageServerLoad } from './$types';

/**
 * El índice de administración, y nada más.
 *
 * Antes esta pantalla era el índice MÁS la sincronización de Calibre, la
 * reversión de lotes y la tabla de ediciones huérfanas, una debajo de otra: para
 * llegar a lo último había que pasar por un botón que tarda 45 segundos. Las
 * operaciones se fueron a `/admin/catalogo`; acá quedan las cifras y a dónde ir.
 *
 * Cada tarjeta trae su cifra porque es lo que decide si hay que entrar: «3 casos
 * pendientes» y «ningún caso pendiente» son la misma pantalla con y sin trabajo.
 */
export const load: PageServerLoad = async ({ locals }) => {
  // El enlace de «Admin» solo se muestra a un rol admin, pero eso no protege la
  // ruta: cualquiera que escriba la URL llega igual si no hay comprobación acá.
  if (locals.usuario?.rol !== 'admin') error(403, m.error_solo_admin());

  const [primeraPagina, huerfanas, lotes, usuarios, localizaciones] = await Promise.all([
    revisionesPendientesPagina(1),
    edicionesSinEjemplares(),
    lotesReversibles(),
    estadisticasUsuarios(),
    localizacionesConUso()
  ]);

  return {
    totalRevisiones: primeraPagina.total,
    totalHuerfanas: huerfanas.length,
    totalLotes: lotes.length,
    cuentas: usuarios.length,
    cuentasInactivas: usuarios.filter((u) => !u.activo).length,
    admins: usuarios.filter((u) => u.rol === 'admin' && u.activo).length,
    localizaciones: localizaciones.length,
    calibreConfigurado: Boolean(process.env.CALIBRE_LIBRARY_PATH)
  };
};
