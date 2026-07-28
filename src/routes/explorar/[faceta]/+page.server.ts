import { error } from '@sveltejs/kit';
import { faceta } from '$lib/server/explorar/facetas';
import { acotar } from '$lib/server/explorar/consultas';
import type { PageServerLoad } from './$types';

const POR_PAGINA = 100;

export const load: PageServerLoad = async ({ params, url }) => {
  const f = faceta(params.faceta);
  if (!f) error(404, 'No existe esa forma de explorar.');

  const iniciales = await f.iniciales();

  // La inicial pedida, o la primera que tenga contenido. Sin este respaldo,
  // /explorar/autor abriría con la fila de letras y ninguna entrada debajo,
  // que parece una pantalla rota.
  const pedida = url.searchParams.get('inicial');
  const inicial = f.porInicial
    ? (iniciales.find((i) => i.valor === pedida)?.valor ?? iniciales[0]?.valor)
    : undefined;

  const pagina = Math.max(Number(url.searchParams.get('pagina') ?? 1) || 1, 1);
  const { limite, desplazamiento } = acotar({
    limite: POR_PAGINA, desplazamiento: (pagina - 1) * POR_PAGINA
  });

  const entradas = await f.indice({ inicial, limite, desplazamiento });

  // Con exactamente POR_PAGINA entradas no se sabe si hay más sin contar
  // aparte; se pide una de más y se descarta. Es más barato que un count()
  // sobre 1233 etiquetas en cada carga.
  const hayMas = entradas.length === limite;

  return {
    clave: f.clave,
    rotuloCorto: f.rotuloCorto,
    porInicial: f.porInicial,
    iniciales,
    inicial: inicial ?? null,
    entradas,
    pagina,
    hayMas
  };
};
