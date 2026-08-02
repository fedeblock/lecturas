<script lang="ts">
  /**
   * «Leer» y el marcador de marcas, para el hueco `acciones` de `FichaLibro`.
   *
   * Es un componente y no dos líneas copiadas en cada pantalla porque lo usan
   * Lecturas y Listas, y porque la regla de la ficha única del sistema dice que
   * lo que la pantalla suma entra por `acciones` — pero no dice que cada
   * pantalla tenga que redactar lo suyo.
   *
   * Sin `Descargar`: leer es lo que se hace con un libro en curso, y descargar
   * es lo excepcional. Su sitio, con el selector de formato y los tamaños, sigue
   * siendo la ficha de obra.
   */
  import Icono from './Icono.svelte';

  let {
    resumen
  }: {
    /** `undefined` cuando el lector no abre este libro: no se dibuja nada. */
    resumen?: { ejemplarId: number; formato: string; marcas: number };
  } = $props();

  // Singular y plural escritos a mano: nunca «marca(s)».
  const rotulo = (n: number) => (n === 1 ? '1 marca' : `${n} marcas`);
</script>

{#if resumen}
  <a class="leer" href="/leer/{resumen.ejemplarId}"><Icono nombre="libro-abierto" />Leer</a>

  <!-- Solo si tiene: un «0 marcas» no es información, es ruido. Lleva al mismo
       lector pero con el riel abierto en Marcas, que es lo que se fue a ver. -->
  {#if resumen.marcas > 0}
    <a class="marcas" href="/leer/{resumen.ejemplarId}?ver=marcas">
      <Icono nombre="marca" />{rotulo(resumen.marcas)}
    </a>
  {/if}
{/if}

<style>
  /* Icono + palabra: `inline-flex` centra por el alto de la caja, así que el
     trazo y el texto quedan alineados aunque cambie el cuerpo de letra. */
  .leer,
  .marcas {
    display: inline-flex;
    align-items: center;
    gap: var(--espacio-2);
  }

  .leer {
    white-space: nowrap;
  }

  /* El contador va en la voz del catálogo, como el resto de las cifras del
     sistema, y apagado: acompaña a «Leer», no compite con él. */
  .marcas {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
