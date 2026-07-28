<script lang="ts">
  import { nombreDeIdioma } from '$lib/idiomas';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // El índice de idiomas guarda el código ISO como valor —es lo que filtra—
  // pero muestra el nombre: «spa» es un dato de Calibre, no algo para leer.
  const comoSeLee = (valor: string, etiqueta: string) =>
    data.clave === 'idioma' ? nombreDeIdioma(valor) : etiqueta;

  // El enlace a otra página conserva la inicial elegida, y el de otra inicial
  // vuelve a la página 1: cambiar de letra y quedarse en la página 7 dejaría
  // la lista vacía sin explicación.
  const enlacePagina = (n: number) =>
    data.inicial ? `?inicial=${encodeURIComponent(data.inicial)}&pagina=${n}` : `?pagina=${n}`;
</script>

<svelte:head><title>{data.rotuloCorto} · Explorar · Lecturas</title></svelte:head>

<p class="conteo"><a href="/explorar">← Explorar</a></p>
<h1>{data.rotuloCorto}</h1>

{#if data.porInicial}
  <nav class="letras" aria-label="Iniciales">
    {#each data.iniciales as i (i.valor)}
      <a
        href="?inicial={encodeURIComponent(i.valor)}"
        class:activo={i.valor === data.inicial}
        aria-current={i.valor === data.inicial ? 'true' : undefined}
      >{i.etiqueta}</a>
    {/each}
  </nav>
{/if}

{#if data.clave === 'titulo'}
  <!-- La fila de letras ES el índice de títulos: no hay nivel intermedio
       entre «la T» y los libros que empiezan con T. -->
  {#if data.inicial}
    {@const cuantos = data.iniciales.find((i) => i.valor === data.inicial)?.conteo ?? 0}
    <p>
      <a href="/explorar/titulo/{encodeURIComponent(data.inicial)}">
        Ver {cuantos} {cuantos === 1 ? 'libro' : 'libros'} con {data.inicial.toUpperCase()} →
      </a>
    </p>
  {:else}
    <p class="vacio">Todavía no hay ningún libro en el catálogo.</p>
  {/if}
{:else}
  <ul class="indice">
    {#each data.entradas as e, i (e.valor)}
      <!-- Solo la faceta de año trae `decada`, y solo se dibuja cuando cambia:
           es el encabezado que agrupa los años sueltos. `h3` es el rótulo del
           sistema (mono, versalitas, con raya), no un título. -->
      {#if e.decada && e.decada !== data.entradas[i - 1]?.decada}
        <li class="encabezado-grupo"><h3>Años {e.decada}</h3></li>
      {/if}
      <li>
        <a href="/explorar/{data.clave}/{encodeURIComponent(e.valor)}">
          <span class="nombre">{comoSeLee(e.valor, e.etiqueta)}</span>
          <span class="conteo">{e.conteo}</span>
        </a>
      </li>
    {:else}
      <li class="vacio">Todavía no hay nada acá.</li>
    {/each}
  </ul>

  {#if data.pagina > 1 || data.hayMas}
    <div class="paginacion">
      {#if data.pagina > 1}
        <a href={enlacePagina(data.pagina - 1)}>← Anterior</a>
      {:else}<span></span>{/if}
      <span class="conteo">Página {data.pagina}</span>
      {#if data.hayMas}
        <a href={enlacePagina(data.pagina + 1)}>Siguiente →</a>
      {:else}<span></span>{/if}
    </div>
  {/if}
{/if}
