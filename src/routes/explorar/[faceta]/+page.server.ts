import { redirect } from '@sveltejs/kit';
import { FACETAS, faceta } from '$lib/server/explorar/facetas';
import type { Filtro } from '$lib/server/explorar/consultas';
import { pantallaExplorar, urlExplorar, type Activos } from '$lib/server/explorar/pantalla';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
  const f = faceta(params.faceta);

  // En títulos la letra ES el filtro: no hay nada que listar entre «la C» y los
  // libros que empiezan con C, así que este nivel sin valor se salta y se abre
  // la primera letra con contenido. En autor o editorial las letras indexan
  // AUTORES, no libros, y ahí el nivel sin valor sí significa algo.
  //
  // Los filtros que ya venían puestos viajan con la redirección: perderlos acá
  // sería empezar de nuevo sin que nadie lo pidiera.
  if (f?.clave === 'titulo') {
    const activos: Activos = {};
    const filtros: Filtro[] = [];
    for (const otra of FACETAS) {
      if (otra.clave === 'titulo') continue;
      // `getAll`: una faceta puede traer varios valores repetidos en el query.
      const vs = url.searchParams.getAll(otra.clave).filter(Boolean);
      if (vs.length === 0) continue;
      activos[otra.clave] = vs;
      for (const v of vs) filtros.push({ campo: otra.campo, valor: v });
    }

    const iniciales = await f.iniciales(filtros);
    const pedida = url.searchParams.get('inicial');
    const conLibros = iniciales.filter((i) => i.conteo > 0);
    const destino = conLibros.find((i) => i.valor === pedida)?.valor ?? conLibros[0]?.valor;

    // Sin ninguna letra con contenido no se redirige: con el catálogo vacío —o
    // con filtros que no dejan nada— la pantalla tiene que poder decirlo en vez
    // de rebotar a una letra que tampoco tiene libros.
    if (destino) redirect(307, urlExplorar('titulo', { ...activos, titulo: [destino] }));
  }

  return { datos: await pantallaExplorar(params.faceta, null, url) };
};
