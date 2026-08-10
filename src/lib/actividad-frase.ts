import type { Evento, TipoEvento } from './actividad-tipos';
import { m } from '$lib/paraglide/messages.js';
import { cifra } from './formatos';

/**
 * La frase de un evento del muro, ya en el idioma activo, y adónde enlaza.
 *
 * Antes esto devolvía PIEZAS —verbo, objeto, preposición— y la plantilla las
 * concatenaba por posición. Eso funcionaba mientras hubo un solo idioma y se
 * rompe con dos: el orden de las piezas y la preposición que lleva cada una son
 * propiedades del castellano, no del muro. «Recuperó Dune DE Tomás» y «got Dune
 * back FROM Tomás» no se arman con las mismas partes en el mismo orden.
 *
 * Así que la frase entera vive en el catálogo de mensajes, con huecos, y acá
 * queda lo que sí es lógica: qué mensaje corresponde a cada evento y adónde
 * enlaza el objeto. `VERBOS` y `PREPOSICIONES` ya no existen; la preposición
 * vive dentro de cada frase, que es donde siempre debió estar —el comentario que
 * explicaba por qué «recuperó» lleva «de» y no «a» describía un defecto que
 * ahora es imposible de escribir—.
 *
 * Sigue fuera del componente para poder probarse, por el mismo motivo de antes:
 * trece eventos son una tabla, y una tabla se prueba con una tabla de entradas.
 */
export type Frase = {
  /**
   * La frase con los huecos SIN rellenar, marcados con `\u0000`.
   *
   * El texto que va en cada hueco lleva marcado —el sujeto y el objeto son
   * enlaces— y un mensaje devuelve texto plano, así que no se puede resolver
   * acá. Lo dibuja `FraseActividad.svelte`, partiendo por los huecos.
   *
   * Los delimitadores son `\u0000` y no `{{...}}` porque el objeto es un título
   * de libro, o sea contenido: con llaves, un libro llamado «{{destino}}» —o
   * cualquier cosa parecida en una lista con nombre puesto a mano— partiría la
   * frase en un sitio inventado. Un carácter nulo no aparece en un título.
   */
  plantilla: string;
  /** El texto del objeto, o null en los eventos que no tienen uno. */
  objeto: string | null;
  href: string | null;
};

/** Los huecos, tal como salen del mensaje y como los busca el componente. */
export const HUECO = {
  sujeto: '\u0000sujeto\u0000',
  objeto: '\u0000objeto\u0000',
  destino: '\u0000destino\u0000'
} as const;

/** Parte una plantilla en tramos de texto y nombres de hueco. */
export const PARTIR_HUECOS = /\u0000(sujeto|objeto|destino)\u0000/;

const { sujeto, objeto, destino } = HUECO;

/**
 * Qué mensaje dibuja cada evento.
 *
 * Es un `Record` de FUNCIONES y no de cadenas, y esa es la diferencia que
 * importa: un `Record<TipoEvento, string>` con `m.actividad_alta(...)` adentro
 * se evaluaría UNA VEZ, al importar el módulo, y congelaría el idioma del primer
 * pedido que lo cargue. El bug sería intermitente, dependiente del orden de
 * arranque del servidor, y no se reproduciría en desarrollo.
 */
const PLANTILLAS: Record<TipoEvento, () => string> = {
  alta: () => m.actividad_alta({ sujeto, objeto }),
  baja: () => m.actividad_baja({ sujeto, objeto }),
  pendiente: () => m.actividad_pendiente({ sujeto, objeto }),
  empezo: () => m.actividad_empezo({ sujeto, objeto }),
  termino: () => m.actividad_termino({ sujeto, objeto }),
  abandono: () => m.actividad_abandono({ sujeto, objeto }),
  resena: () => m.actividad_resena({ sujeto, objeto }),
  nota: () => m.actividad_nota({ sujeto, objeto }),
  lista: () => m.actividad_lista({ sujeto, objeto }),
  lista_item: () => m.actividad_lista_item({ sujeto, objeto, destino }),
  presto: () => m.actividad_presto({ sujeto, objeto, destino }),
  devolvio: () => m.actividad_devolvio({ sujeto, objeto, destino }),
  recomendo: () => m.actividad_recomendo({ sujeto, objeto, destino })
};

export function fraseDe(e: Evento): Frase {
  const plantilla = PLANTILLAS[e.tipo]();

  if (e.tipo === 'lista') {
    const listaId = e.extra.listaId as number | undefined;
    return {
      plantilla,
      objeto: (e.extra.lista as string) ?? null,
      href: listaId === undefined ? null : `/listas/${listaId}`
    };
  }

  // Una ráfaga de UNA sola alta se dibuja como alta normal —«agregó Dune»— y no
  // como «agregó 1 libro»: la consulta le deja el título puesto justo para eso,
  // y una ráfaga de varias lo deja en null. Así que el título ES el
  // discriminante, y no hace falta volver a leer `cuantos` para decidirlo.
  if (e.tipo === 'alta' && e.titulo === null) {
    const cantidad = Number(e.extra.cuantos ?? 0);
    // Dos parámetros para un solo número: `cantidad` decide la forma plural
    // —`Intl.PluralRules` necesita un número— y `texto` es el mismo número ya
    // formateado, con el punto de miles que le toque al idioma. Con uno solo
    // habría que elegir entre plural correcto y «1834» sin separadores.
    return {
      plantilla,
      objeto: m.actividad_rafaga({ cantidad, texto: cifra(cantidad) }),
      href: null
    };
  }

  return {
    plantilla,
    objeto: e.titulo,
    href: e.obraId === null ? null : `/obra/${e.obraId}`
  };
}
