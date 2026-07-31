<script lang="ts">
  /**
   * Cómo se reparten las valoraciones de Goodreads, de 5 a 1 estrella.
   *
   * Sigue el idioma de `Progreso`, que es el único gráfico que el sistema se
   * permitía hasta ahora: una raya de 3px, la pista en `--linea`, lo lleno en
   * `--acento`, y LA CIFRA SIEMPRE AL LADO — el color no puede ser el único
   * portador de la información, y una barra sin número no dice cuánto.
   *
   * De 5 a 1 y no al revés: se lee de arriba abajo y lo que se busca es «¿cuánta
   * gente lo puso muy bien?». El vector llega al revés —índice 0 es una
   * estrella— y se invierte acá, en el único sitio que lo dibuja.
   *
   * Es la población de Goodreads, no la de esta casa: las valoraciones de la
   * familia viven en `lectura.valoracion` y en «Tu lectura». Por eso vive dentro
   * del bloque «En Goodreads», que ya lo atribuye.
   */
  let { distribucion }: { distribucion: number[] } = $props();

  const total = $derived(distribucion.reduce((a, n) => a + n, 0));

  /**
   * Los porcentajes suman 100 exacto.
   *
   * Redondear cada uno por su cuenta no lo garantiza: [1,1,1,1,2] da 101,
   * [1,2,2,2,2] da 99 y [2,3,3,3,3] da 98 —medido con `Math.round`, que redondea
   * hacia arriba; ojo al comprobarlo en Python, que redondea a par y da otros
   * números—. Con las tiradas grandes de un libro popular suele caer
   * en 100 por suerte —las tres distribuciones reales que se probaron lo
   * hacen—, pero un libro con veinte valoraciones es justo el caso donde falla,
   * y cinco cifras a la vista que no suman cien se notan sin saber por qué.
   * El reparto por mayor resto lo vuelve cierto siempre: se reparten los
   * enteros y los puntos que sobran van a las filas con mayor parte decimal.
   */
  const filas = $derived.by(() => {
    if (total === 0) return [];
    const exactos = distribucion.map((n) => (n / total) * 100);
    const pct = exactos.map(Math.floor);
    const sobran = 100 - pct.reduce((a, n) => a + n, 0);
    [...exactos.keys()]
      .sort((a, b) => (exactos[b] - pct[b]) - (exactos[a] - pct[a]))
      .slice(0, sobran)
      .forEach((i) => (pct[i] += 1));

    // De 5 a 1 estrella.
    return [4, 3, 2, 1, 0].map((i) => ({
      estrellas: i + 1,
      cantidad: distribucion[i],
      pct: pct[i]
    }));
  });
</script>

{#if filas.length > 0}
  <ul class="desglose">
    {#each filas as f (f.estrellas)}
      <li>
        <span class="estrellas">{f.estrellas} ★</span>
        <span class="barra"><span class="hecho" style="width:{f.pct}%"></span></span>
        <span class="cifra">{f.pct}%</span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .desglose {
    list-style: none;
    margin: var(--espacio-5) 0 0;
    padding: 0;
    max-width: var(--ancho-lectura);
  }

  .desglose li {
    display: flex;
    align-items: center;
    gap: var(--espacio-4);
    /* El renglón es bajo a propósito: son cinco, y con el alto de un control se
       comerían la columna entera. */
    padding: 0.15rem 0;
  }

  /* Las dos cifras en mono y tabular, y con ancho fijo: sin esto las barras
     empiezan y terminan en sitios distintos según si el número tiene una cifra
     o tres, y cinco barras desalineadas no se comparan de un vistazo. */
  .estrellas,
  .cifra {
    flex: none;
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    letter-spacing: var(--letra-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }

  .estrellas {
    width: 2.6rem;
  }

  .cifra {
    width: 2.4rem;
    text-align: right;
  }

  .barra {
    flex: 1;
    min-width: 0;
    height: 3px;
    background: var(--linea);
    border-radius: 2px;
    overflow: hidden;
  }

  .hecho {
    display: block;
    height: 100%;
    background: var(--acento);
  }
</style>
