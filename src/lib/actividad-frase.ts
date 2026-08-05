import type { Evento, TipoEvento } from './actividad-tipos';

/**
 * El verbo y el objeto de un evento del muro, y adónde enlaza el objeto.
 *
 * Vive fuera del componente para poder probarse: trece verbos con sus casos de
 * singular y plural son una tabla, y una tabla se prueba con una tabla de
 * entradas, no abriendo un navegador. Es el mismo motivo por el que `haceCuanto`
 * está en `$lib/tiempo` y no dentro de `Antiguedad.svelte`, escrito en su propio
 * comentario.
 *
 * El SUJETO no sale de acá: el nombre y su enlace los pone el componente, que es
 * quien dibuja el avatar al lado. Y el destinatario de un préstamo o una
 * recomendación tampoco, porque lleva su propio enlace.
 */
export type Frase = {
  verbo: string;
  objeto: string | null;
  href: string | null;
  /**
   * Qué preposición lleva la otra persona, en los tres eventos que la tienen.
   *
   * La decide el VERBO y no el componente, que era donde estaba antes: con un
   * «a» fijo para los tres, el muro decía «Marina recuperó El círculo oscuro a
   * Tomás Rey». Quien recupera, recupera DE alguien.
   */
  preposicion: 'a' | 'de' | null;
};

const PREPOSICIONES: Partial<Record<TipoEvento, 'a' | 'de'>> = {
  presto: 'a',
  recomendo: 'a',
  devolvio: 'de',
  // La lista es el DESTINO del ítem, igual que la persona lo es de un préstamo:
  // el mismo hueco de la plantilla sirve para las dos cosas.
  lista_item: 'a'
};

const VERBOS: Record<TipoEvento, string> = {
  alta: 'agregó',
  baja: 'dio de baja',
  pendiente: 'puso en pendientes',
  empezo: 'empezó a leer',
  termino: 'terminó',
  abandono: 'abandonó',
  resena: 'reseñó',
  nota: 'anotó',
  lista: 'armó la lista',
  /*
    «agregó» a secas, y NO «agregó a una lista».

    El nombre de la lista lo pone la plantilla después del objeto, así que con el
    verbo largo la frase salía «Fede agregó a una lista Dune a Para el verano»:
    la lista anunciada dos veces y el título partiendo la frase preposicional por
    la mitad. Con este verbo queda «Fede agregó Dune a Para el verano».
  */
  lista_item: 'agregó',
  presto: 'le prestó',
  devolvio: 'recuperó',
  recomendo: 'recomendó'
};

/**
 * «1.846», con el punto de miles del castellano rioplatense.
 *
 * Exportada porque el componente dibuja la otra mitad de la misma frase —«y 1.834
 * más»— y la formateaba por su cuenta. Dos mitades de un renglón sacando el
 * formato de dos sitios es una que se puede quedar vieja cuando se cambie la
 * otra, y solo una de las dos está bajo prueba.
 */
export function cifra(n: number): string {
  return n.toLocaleString('es-AR');
}

export function fraseDe(e: Evento): Frase {
  const verbo = VERBOS[e.tipo];
  const preposicion = PREPOSICIONES[e.tipo] ?? null;

  if (e.tipo === 'lista') {
    const listaId = e.extra.listaId as number | undefined;
    return {
      verbo,
      objeto: (e.extra.lista as string) ?? null,
      href: listaId === undefined ? null : `/listas/${listaId}`,
      preposicion
    };
  }

  // Una ráfaga de UNA sola alta se dibuja como alta normal —«agregó Dune»— y no
  // como «agregó 1 libro»: la consulta le deja el título puesto justo para eso,
  // y una ráfaga de varias lo deja en null. Así que el título ES el
  // discriminante, y no hace falta volver a leer `cuantos` para decidirlo.
  if (e.tipo === 'alta' && e.titulo === null) {
    return {
      verbo, objeto: `${cifra(Number(e.extra.cuantos ?? 0))} libros`, href: null, preposicion
    };
  }

  return {
    verbo,
    objeto: e.titulo,
    href: e.obraId === null ? null : `/obra/${e.obraId}`,
    preposicion
  };
}
