<script lang="ts">
  import Lomo from './Lomo.svelte';

  /**
   * Una tirada de libros apoyados en una repisa de 2px, con scroll
   * horizontal.
   *
   * Cada libro es su portada si la tiene y su lomo si no: en un estante real
   * conviven los dos, así que el hueco de una edición sin tapa no es un
   * agujero, es un canto.
   *
   * Sirve para «terminado este año» y para el contenido de una lista: dice
   * cuántos hay sin gastar una pantalla de fichas. Cuando hace falta LEER
   * autor, estado y ubicación, la respuesta es una lista de fichas, no esto:
   * el estante es para ver el conjunto, no para comparar datos.
   *
   * Es el único sitio del sistema con scroll horizontal, y es deliberado — un
   * estante se recorre de lado.
   */
  export type LibroEnEstante = {
    id: number;
    obraId: number;
    titulo: string;
    autor: string;
    paginas: number | null;
    tienePortada: boolean;
    edicionId: number;
    estado?: 'prestado' | 'terminado' | null;
  };

  let {
    libros = [],
    alto = 132
  }: {
    libros?: LibroEnEstante[];
    alto?: number;
  } = $props();

  // Las portadas van a la proporción 2:3 del sistema, derivada del alto de la
  // repisa en vez de fijarse aparte.
  const ancho = $derived(Math.round(alto / 1.5));

  // Si la portada desapareció de Calibre desde el último sync, la ruta da 404
  // y el navegador dibujaría su icono de imagen rota. Caemos al lomo.
  let sinPortada = $state<number[]>([]);
</script>

<div class="estante">
  <div class="repisa">
    {#each libros as l (l.id)}
      <a href="/obra/{l.obraId}" class="libro" title="{l.titulo} — {l.autor}">
        {#if l.tienePortada && !sinPortada.includes(l.id)}
          <img
            class="portada"
            src="/portada/{l.edicionId}/96"
            alt=""
            width={ancho}
            height={alto}
            loading="lazy"
            decoding="async"
            onerror={() => (sinPortada = [...sinPortada, l.id])}
          />
        {:else}
          <Lomo titulo={l.titulo} autor={l.autor} paginas={l.paginas} {alto} estado={l.estado ?? null} />
        {/if}
      </a>
    {/each}
  </div>
</div>

<style>
  .estante {
    overflow-x: auto;
    padding-bottom: 2px;
  }

  /* La repisa: un filete de 2px sobre el que los libros se apoyan. Van
     alineados abajo, como en un estante de verdad, no centrados. */
  .repisa {
    display: flex;
    gap: 4px;
    align-items: flex-end;
    border-bottom: 2px solid var(--linea-fuerte);
    padding-bottom: 3px;
    width: max-content;
    min-width: 100%;
  }

  .libro {
    flex: none;
    display: block;
    line-height: 0;
  }

  .portada {
    display: block;
    object-fit: cover;
    background: var(--superficie-hundida);
    border: var(--borde);
    border-radius: var(--radio);
  }
</style>
