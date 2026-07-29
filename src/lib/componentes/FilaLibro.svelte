<script lang="ts">
  import Lomo from './Lomo.svelte';
  import type { ResultadoBusqueda } from '$lib/server/busqueda/texto';

  /**
   * Un dato suelto de la ficha, debajo de los autores. Es una lista y no una
   * prop por cada cosa a propósito: sumar «prestado a Ana» o «Living, estante
   * 3» más adelante no debería obligar a tocar este componente.
   */
  type Dato = { etiqueta: string; valor: string };

  let {
    libro,
    datos = [],
    progreso = null,
    valoracion = null
  }: {
    libro: ResultadoBusqueda;
    /** Líneas extra de metadatos, en orden. */
    datos?: Dato[];
    /** 0-100. Lo pasa «Lecturas» para el estado «leyendo». */
    progreso?: number | null;
    /** 1-5. Lo pasa «Lecturas» para el estado «terminado». */
    valoracion?: number | null;
  } = $props();

  // `tienePortada` dice lo que sabía la base en el último sync. Si el fichero
  // desapareció de Calibre desde entonces, la ruta devuelve 404 y el navegador
  // dibuja su icono de imagen rota — un icono, que es justo lo que el sistema
  // no tiene. Al fallar, caemos al lomo como si nunca hubiera habido portada.
  let sinPortada = $state(false);
</script>

<a class="tarjeta con-portada" href="/obra/{libro.obraId}">
  {#if libro.tienePortada && !sinPortada}
    <!--
      `loading="lazy"` importa acá de verdad: hojear una inicial puede devolver
      cien resultados, y cada miniatura que el navegador no pide es una que el
      servidor no genera. Las medidas van en el atributo, no solo en CSS, para
      que la lista no salte mientras cargan. Caja de 44×66, la de lista.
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
    <Lomo titulo={libro.titulo} autor={libro.autores} alto={66} />
  {/if}
  <span class="datos">
    <strong>{libro.titulo}</strong>
    <span class="autores">{libro.autores}</span>

    <!-- Zona extensible: cada pantalla pasa los datos que le importan sin que
         este componente tenga que conocerlos. -->
    {#each datos as d (d.etiqueta)}
      <span class="dato-extra"><span class="conteo">{d.etiqueta}</span> {d.valor}</span>
    {/each}

    {#if progreso !== null}
      <!--
        El único gráfico del sistema: una raya de 3px. `progreso_pct` está en
        el esquema y la ficha lo edita desde hace tiempo, pero hasta acá
        ninguna pantalla lo dibujaba. La cifra va al lado porque el color nunca
        puede ser el único portador de la información.
      -->
      <span class="progreso">
        <span class="barra"><span class="hecho" style="width:{progreso}%"></span></span>
        <span class="conteo">{progreso}%</span>
      </span>
    {/if}

    {#if valoracion !== null}
      <span class="sello estrellas" aria-label="Valoración: {valoracion} de 5"
      >{'★'.repeat(valoracion)}</span>
    {/if}

    <span class="formatos">
      <!--
        El formato es un dato, así que va en sello neutro. Lo que se colorea es
        la disponibilidad, que esta pantalla todavía no responde.
      -->
      {#if libro.tieneFisico}<span class="sello">Físico</span>{/if}
      {#if libro.tieneDigital}<span class="sello">Ebook</span>{/if}
    </span>
  </span>
</a>
