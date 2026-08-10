import { buscarHibrida } from '$lib/server/busqueda/hibrida';
import { analizarConsulta, componerConsulta, type Filtros } from '$lib/server/busqueda/consulta';
import { idiomasPorFrecuencia } from '$lib/server/explorar/consultas';
import { sitiosAgrupados } from '$lib/server/ejemplares/sitios';
import { analizarDonde, valorDonde } from '$lib/localizaciones';
import { conPromedio } from '$lib/server/social/resenas';
import type { PageServerLoad } from './$types';

/** Un año de un campo de formulario, o undefined si no vale. */
function anio(valor: string | null): number | undefined {
  if (!valor) return undefined;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export const load: PageServerLoad = async ({ url, locals }) => {
  const q = url.searchParams.get('q') ?? '';

  // El formulario avanzado y la caja de texto son la MISMA consulta: lo que se
  // elige en los desplegables se funde con lo que se escribió a mano y se
  // vuelve a componer como texto. Así la búsqueda siempre se puede copiar,
  // compartir y volver a editar sin pasar por el formulario.
  const delTexto = analizarConsulta(q);
  const formato = url.searchParams.get('formato');

  // Dónde está el libro NO sale de la caja de texto: es solo un control, así
  // que se lee de la URL y `componerConsulta` no lo devuelve. Ver `Filtros`.
  const donde = analizarDonde(url.searchParams.get('donde'));
  const hayDonde = donde.localizacionId !== undefined || donde.sitioId !== undefined;

  const filtros: Filtros = {
    ...delTexto,
    idioma: url.searchParams.get('idioma') || delTexto.idioma,
    anioDesde: anio(url.searchParams.get('desde')) ?? delTexto.anioDesde,
    anioHasta: anio(url.searchParams.get('hasta')) ?? delTexto.anioHasta,
    // Elegir dónde está fuerza «físico», y no es una comodidad: solo un
    // ejemplar físico tiene sitio, así que «Ebook» + una casa cualquiera no es
    // una búsqueda rara sino una que no puede dar nada. Lo resuelve el
    // servidor y no el usuario descubriendo el callejón.
    formato: hayDonde ? 'fisico' : (formato === 'fisico' || formato === 'digital' ? formato : undefined),
    ...donde
  };

  const hayFiltro = Boolean(
    filtros.autor || filtros.titulo || filtros.editorial || filtros.etiqueta ||
    filtros.idioma || filtros.anio || filtros.anioDesde || filtros.anioHasta ||
    filtros.formato
  );

  return {
    q,
    filtros,
    // Lo que habría que escribir en la caja para repetir esta búsqueda: se
    // muestra cuando el formulario aportó algo que el texto no decía.
    consultaEquivalente: componerConsulta(filtros),
    // Solo los idiomas que existen de verdad: ofrecer 'dan' cuando no hay
    // ningún libro en danés es ofrecer un callejón sin salida.
    idiomas: await idiomasPorFrecuencia(),
    // Los sitios que EXISTEN, agrupados por casa. Una localización sin sitios no
    // aparece y es correcto: ningún ejemplar puede estar en ella, porque el
    // sitio es lo que lo ata. Mismo criterio que los idiomas de arriba.
    sitios: await sitiosAgrupados(),
    donde: valorDonde(donde),
    // `conPromedio` cuelga de cada resultado el promedio de reseñas de su obra,
    // en UNA consulta para los doscientos: preguntarlo ficha por ficha serían
    // doscientos viajes para pintar doscientas filas de estrellas.
    resultados: filtros.texto || hayFiltro
      ? await conPromedio(
        await buscarHibrida(filtros.texto, { filtros, usuarioId: locals.usuario?.id })
      )
      : []
  };
};
