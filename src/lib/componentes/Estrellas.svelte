<script lang="ts">
  /**
   * **Las estrellas del sistema.** El único sitio donde vive la forma de una
   * estrella, por la misma regla que hace de `FichaLibro` la única ficha: si
   * cada pantalla compone las suyas, en la tercera ya son de otro tamaño.
   *
   * Dos modos, y la diferencia entre ellos es la que ordena toda la función:
   *
   * - **promedio** (`interactivo = false`): lo que opina la casa. Inerte, con
   *   relleno FRACCIONARIO, así un 4,2 se ve como 4,2 y no como 4 ni como 5.
   *   Es lo que va en las fichas de `/explorar`, `/buscar` y el inicio.
   * - **interactivo**: lo que opinás vos. Cinco botones, el hover previsualiza
   *   hasta dónde va a llegar el clic. Solo en la página de obra.
   *
   * En una ficha las estrellas INFORMAN y llevan a la sección de reseñas; en la
   * obra son un control. Es la distinción que resuelve la ambigüedad de
   * clickear la tercera estrella de un promedio de 4,2, que no querría decir
   * nada.
   *
   * `★` es uno de los caracteres que el sistema admite (§7) y ya se usaba en el
   * sello de la ficha. `☆` NO está admitido, y por eso el hueco no es un glifo
   * distinto sino la misma estrella en `--tinta-tenue`: dos capas, la de abajo
   * completa y apagada, la de arriba recortada y en acento.
   */
  const ESTRELLAS = '★★★★★';

  let {
    valor,
    interactivo = false,
    tamano = 'ficha',
    onelegir = undefined,
    etiqueta = null
  }: {
    /** 0-5, con decimales si es un promedio. `null` dibuja las cinco apagadas. */
    valor: number | null;
    interactivo?: boolean;
    /** 11px en una ficha, 20px cuando es el control de la página de obra. */
    tamano?: 'ficha' | 'control';
    /** Solo en modo interactivo: qué hacer con el puntaje elegido, 1-5. */
    onelegir?: (puntaje: number) => void;
    /** Para lectores de pantalla en modo promedio. El interactivo se rotula solo. */
    etiqueta?: string | null;
  } = $props();

  // Lo que el mouse está señalando ahora, o null. Manda sobre `valor` mientras
  // dura, que es lo que hace que apuntar a la cuarta muestre cuatro llenas
  // aunque tengas dos puestas.
  let apuntada = $state<number | null>(null);

  const mostrado = $derived(apuntada ?? valor ?? 0);
  // El recorte va acotado a 0-100 y no confía en el dato: `avg` de Postgres no
  // se sale de 1-5, pero un `valor` fuera de rango dibujaría una capa dorada
  // más ancha que la caja y se comería lo que tenga al lado.
  const relleno = $derived(Math.min(100, Math.max(0, (mostrado / 5) * 100)));
</script>

{#if interactivo}
  <!--
    Botones de verdad y no un `<input type="range">` ni cinco radios: el gesto es
    «apunto a la cuarta y hago clic», y un radio pide `label` por estrella para
    que el clic funcione, que es más HTML por el mismo resultado.

    `onmouseleave` en el contenedor y no en cada botón: saliendo de una estrella
    hacia la de al lado el mouse pasa por el hueco entre las dos, y limpiar la
    previsualización en cada salida hacía parpadear la fila entera.
  -->
  <span
    class="estrellas {tamano} interactivo"
    onmouseleave={() => (apuntada = null)}
    role="group"
    aria-label="Tu puntaje"
  >
    {#each [1, 2, 3, 4, 5] as n (n)}
      <button
        type="button"
        class="estrella"
        class:llena={n <= mostrado}
        aria-label="{n} {n === 1 ? 'estrella' : 'estrellas'}"
        aria-pressed={valor !== null && n <= valor}
        onmouseenter={() => (apuntada = n)}
        onfocus={() => (apuntada = n)}
        onblur={() => (apuntada = null)}
        onclick={() => onelegir?.(n)}
      >★</button>
    {/each}
  </span>
{:else}
  <!--
    Dos capas superpuestas y no cinco caracteres calculados: es lo que permite el
    relleno fraccionario. La de abajo lleva las cinco apagadas y es la que ocupa
    sitio; la de arriba es la misma cadena en acento, recortada por `width` con
    `overflow: hidden`.

    `aria-hidden` en las dos y el texto en el `aria-label` del contenedor: leer
    «estrella estrella estrella estrella estrella estrella estrella…» diez veces
    no dice el promedio.
  -->
  <span class="estrellas {tamano}" aria-label={etiqueta ?? `${mostrado} de 5`}>
    <span class="apagadas" aria-hidden="true">{ESTRELLAS}</span>
    <span class="llenas" aria-hidden="true" style="width: {relleno}%">{ESTRELLAS}</span>
  </span>
{/if}

<style>
  /* IBM Plex Mono no trae el glifo ★ (U+2605) y a 11px el sustituto de la fuente
     de respaldo se lee como un asterisco — el mismo motivo por el que
     `.sello.estrellas` de `app.css` cambia de familia. Acá se hereda esa
     decisión en vez de repetirla a ojo. */
  .estrellas {
    position: relative;
    display: inline-block;
    font-family: var(--fuente-interfaz);
    letter-spacing: 0.08em;
    line-height: 1;
    /* Sin esto, el ancho de la capa recortada se calcula sobre una caja que
       incluye el espacio en blanco del final del renglón. */
    white-space: nowrap;
  }

  .estrellas.ficha {
    font-size: var(--texto-menor);
  }
  .estrellas.control {
    font-size: 1.25rem;
  }

  .apagadas {
    color: var(--tinta-tenue);
  }

  .llenas {
    position: absolute;
    top: 0;
    left: 0;
    overflow: hidden;
    color: var(--acento);
  }

  /* El control interactivo. Los botones pierden todo el cromo: lo que se ve es
     la estrella, no una caja con una estrella adentro. */
  .interactivo {
    display: inline-flex;
    gap: 0.15rem;
  }

  .estrella {
    /* `min-height` a 0 y no el `--alto-control` del sistema: acá el blanco lo
       da el `padding`, y los 44px de la fila entera salen del contenedor de la
       sección, no de cinco cajas de 44px pegadas. */
    min-height: 0;
    padding: 0.15rem;
    border: none;
    background: none;
    color: var(--tinta-tenue);
    font: inherit;
    line-height: 1;
    cursor: pointer;
    /* Solo el color: mover o escalar la estrella al apuntarla hace saltar a las
       otras cuatro, porque comparten renglón. */
    transition: color 120ms ease;
  }

  .estrella.llena {
    color: var(--acento);
  }

  .estrella:focus-visible {
    outline: 2px solid var(--acento-activo);
    outline-offset: 1px;
    border-radius: var(--radio-sello);
  }
</style>
