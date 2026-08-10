<script lang="ts">
  import type { Snippet } from 'svelte';
  import { decimal } from '$lib/formatos';
  import { m } from '$lib/paraglide/messages.js';
  import Lomo from './Lomo.svelte';
  import Progreso from './Progreso.svelte';
  import Estrellas from './Estrellas.svelte';
  import type { ResultadoBusqueda } from '$lib/server/busqueda/texto';
  import type { Promedio } from '$lib/server/social/resenas';

  /**
   * **La única ficha de libro del sistema.**
   *
   * Un libro aparece en siete sitios —buscar, explorar, mis lecturas, una
   * lista, préstamos, recomendaciones y el inicio— y en todos se ve igual. No
   * compongas otra a mano con portada + título + subtítulo + sello: lo que la
   * pantalla quiera sumar entra por `datos`, `nota`, `progreso`, `resena`
   * o `acciones`.
   *
   * Es la regla que el sistema de diseño pone en primer lugar, y sale de un
   * defecto real: el mismo libro se veía con tapa y estado en `/buscar` y como
   * un renglón de texto dentro de una lista, y parecía otra cosa.
   */
  type Dato = { etiqueta: string; valor: string };

  let {
    libro,
    datos = [],
    progreso = null,
    resena = null,
    nota = null,
    acciones
  }: {
    libro: ResultadoBusqueda & { paginas?: number | null };
    /** Líneas extra de metadatos, en orden. La puerta para lo que venga. */
    datos?: Dato[];
    /** 0-100. Dibuja la raya de 3px. `null` la omite. */
    progreso?: number | null;
    /**
     * El promedio de la CASA sobre esta obra, o `null` si nadie la puntuó.
     *
     * De todas las cuentas y no la tuya: en la ficha las estrellas informan, y
     * por eso son un enlace a la sección de reseñas de la obra. Las tuyas —el
     * control con el que se puntúa— viven solo ahí, en `/obra/N`. La distinción
     * es lo que evita que clickear la tercera estrella de un promedio de 4,2
     * signifique algo ambiguo.
     */
    resena?: Promedio | null;
    /** Una línea suelta: «Agregado por Marina · para la playa». */
    nota?: string | null;
    /**
     * Botones al margen. Con acciones la ficha DEJA de ser clickeable entera y
     * el clic queda solo en el título: un botón bajo el enlace estirado sería
     * inalcanzable, porque lo taparía.
     */
    acciones?: Snippet;
  } = $props();

  // `tienePortada` dice lo que sabía la base en el último sync. Si el fichero
  // desapareció de Calibre desde entonces, la ruta devuelve 404 y el navegador
  // dibuja su icono de imagen rota — un icono, que es justo lo que el sistema
  // no tiene. Al fallar, caemos al lomo como si nunca hubiera habido portada.
  let sinPortada = $state(false);

  // Una cifra, no dos decimales: «4,2» y no «4,20». Con tres reseñas en una casa
  // el segundo decimal es ruido, y el promedio ya se dibuja además con el
  // relleno fraccionario de las estrellas.
  const media = $derived(resena ? decimal(resena.media) : '');
</script>

<!--
  ENLACE ESTIRADO, y no un `<a>` envolviendo la ficha como antes.

  Las estrellas tienen que llevar a `/obra/N#resenas` y el resto de la ficha a
  `/obra/N`. Un `<a>` dentro de otro `<a>` es HTML inválido —el mismo problema
  que este componente ya documentaba para los botones de `acciones`—, así que el
  enlace pasa a ser el TÍTULO y se estira sobre la tarjeta entera con un
  `::after` absoluto. Las estrellas se levantan por encima con `z-index`.

  La alternativa era mudar el enlace al título y dejarlo ahí, que es lo que ya
  pasa cuando hay `acciones`: se descartó porque achica el blanco de clic de una
  tapa entera a tres palabras, en las siete pantallas a la vez.
-->
<div class="tarjeta con-portada" class:enlazada={!acciones}>
  {#if libro.tienePortada && !sinPortada}
    <!--
      `loading="lazy"` importa acá de verdad: hojear una inicial puede devolver
      cien resultados, y cada miniatura que el navegador no pide es una que el
      servidor no genera. Las medidas van en el atributo, no solo en CSS, para
      que la rejilla no salte mientras cargan. Caja de 44×66, la de lista.
    -->
    <img
      class="portada portada-lista"
      src="/portada/{libro.edicionId}/96"
      alt=""
      width="44"
      height="66"
      loading="lazy"
      decoding="async"
      onerror={() => (sinPortada = true)}
    />
  {:else}
    <!-- Sin portada va el lomo, nunca un marcador genérico. -->
    <Lomo titulo={libro.titulo} autor={libro.autores} paginas={libro.paginas ?? null} alto={66} />
  {/if}

  <div class="datos">
    <strong><a class="titulo" href="/obra/{libro.obraId}">{libro.titulo}</a></strong>
    <span class="autores">{libro.autores}</span>

    {#each datos as d (d.etiqueta)}
      <p class="dato-extra"><span class="conteo">{d.etiqueta}</span> {d.valor}</p>
    {/each}

    {#if nota}<p class="dato-extra">{nota}</p>{/if}

    {#if progreso !== null}
      <Progreso pct={progreso} paginas={libro.paginas ?? null} />
    {/if}

    {#if resena}
      <p>
        <a class="resenas" href="/obra/{libro.obraId}#resenas">
          <Estrellas
            valor={resena.media}
            etiqueta={m.ficha_resenas_casa({
              media,
              cuantas: m.ficha_resenas({ cantidad: resena.cuantas })
            })}
          />
          <span class="conteo">{media} · {resena.cuantas}</span>
        </a>
      </p>
    {/if}

    <div class="formatos">
      <!--
        El formato es un dato, así que va en sello neutro. Lo que se colorea es
        la disponibilidad, que estas pantallas todavía no responden.
      -->
      {#if libro.tieneFisico}<span class="sello">{m.formato_fisico()}</span>{/if}
      {#if libro.tieneDigital}<span class="sello">{m.formato_ebook()}</span>{/if}
    </div>

    {#if acciones}<div class="acciones">{@render acciones()}</div>{/if}
  </div>
</div>

<style>
  /* Los botones van debajo de los datos y no al costado: al costado, en una
     columna de 21rem, comprimían el título a dos palabras por renglón. */
  .acciones {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .titulo {
    color: inherit;
    text-decoration: none;
  }

  /* El `::after` que estira el enlace del título sobre la ficha entera. Va solo
     en `.enlazada` —sin `acciones`—: con botones dentro, esta capa los taparía y
     el clic en «Prestar» abriría la obra. */
  .enlazada .titulo::after {
    content: '';
    position: absolute;
    inset: 0;
    /* Debajo de las estrellas, que se levantan a 2. */
    z-index: 1;
  }

  /* Las estrellas por encima de la capa del título, que si no se las come. El
     `position` es lo que hace que el `z-index` cuente. */
  .resenas {
    position: relative;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: inherit;
    text-decoration: none;
  }

  .resenas:hover .conteo {
    color: var(--acento);
  }
</style>
