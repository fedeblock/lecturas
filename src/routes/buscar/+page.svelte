<script lang="ts">
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import { nombreDeIdioma } from '$lib/idiomas';
  import { porLocalizacion } from '$lib/localizaciones';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // La avanzada se abre sola si la búsqueda actual usa algo de ella: al volver
  // atrás desde un resultado, el formulario tiene que mostrar con qué se
  // filtró, no esconderlo.
  const usaAvanzada = $derived(
    Boolean(data.donde || data.filtros.formato || data.filtros.idioma ||
      data.filtros.anioDesde || data.filtros.anioHasta)
  );
</script>

<svelte:head><title>Buscar · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Buscar</h1>
    <p class="bajada">
      Para cuando ya sabés qué querés: título, autor, editorial o una palabra de
      la sinopsis. Si no sabés, el camino es <a href="/explorar/etiqueta">Explorar</a>.
    </p>
  </div>
</div>

<form class="medida" method="GET" role="search">
  <!--
    La consulta y su botón en el MISMO renglón, como en el inicio y como en el kit.
    `form` es una columna en app.css, así que acá se pisa igual que allá: era el
    mismo control con dos formas en la misma aplicación — apilado acá, en línea en
    el inicio— y el botón quedaba además al otro lado de la búsqueda avanzada, a
    dos pantallas de scroll del campo que envía.
  -->
  <div class="consulta">
    <input
      name="q"
      type="search"
      value={data.q}
      placeholder="Título, autor o palabra de la sinopsis"
      autocomplete="off"
      aria-label="Buscar libros"
    />
    <button type="submit">Buscar</button>
  </div>

  <!--
    La avanzada es un `<details>`, el único patrón de revelación del sistema, y
    va DENTRO del formulario: así sus campos viajan en el mismo envío y todo
    funciona sin JavaScript.
  -->
  <details open={usaAvanzada}>
    <summary>Búsqueda avanzada</summary>

    <div class="campo">
      <label for="formato">Formato</label>
      <select id="formato" name="formato">
        <option value="">Cualquiera</option>
        <option value="fisico" selected={data.filtros.formato === 'fisico'}>Físico</option>
        <option value="digital" selected={data.filtros.formato === 'digital'}>Ebook</option>
      </select>
    </div>

    <!--
      Dónde está, para los de papel.

      La casa entera y cada uno de sus estantes son opciones hermanas del mismo
      desplegable, agrupadas con `<optgroup>` porque «estante 3» se repite entre
      casas — el motivo por el que existe `porLocalizacion`.

      Elegir cualquiera fuerza «Físico» en el servidor: solo un ejemplar físico
      tiene sitio.

      Solo aparece si hay algún sitio cargado: sin ninguno, el desplegable
      ofrecería «Todas» y nada más.
    -->
    {#if data.sitios.length > 0}
      <div class="campo">
        <label for="donde">Dónde está</label>
        <select id="donde" name="donde">
          <option value="">Todas</option>
          {#each porLocalizacion(data.sitios) as casa (casa.id)}
            <option value="casa:{casa.id}" selected={data.donde === `casa:${casa.id}`}>
              {casa.nombre}
            </option>
            <optgroup label={casa.nombre}>
              {#each casa.dentro as s (s.id)}
                <option value="sitio:{s.id}" selected={data.donde === `sitio:${s.id}`}>
                  {s.nombre}
                </option>
              {/each}
            </optgroup>
          {/each}
        </select>
      </div>
    {/if}

    <div class="campo">
      <label for="idioma">Idioma</label>
      <select id="idioma" name="idioma">
        <option value="">Cualquiera</option>
        {#each data.idiomas as i (i.valor)}
          <option value={i.valor} selected={data.filtros.idioma === i.valor}>
            {nombreDeIdioma(i.valor)} ({i.conteo})
          </option>
        {/each}
      </select>
    </div>

    <div class="campo">
      <span class="etiqueta-rango">Año</span>
      <span class="rango">
        <label class="oculto" for="desde">Año desde</label>
        <input id="desde" name="desde" class="dato" type="number" placeholder="desde"
          value={data.filtros.anioDesde ?? ''} />
        <span aria-hidden="true">—</span>
        <label class="oculto" for="hasta">Año hasta</label>
        <input id="hasta" name="hasta" class="dato" type="number" placeholder="hasta"
          value={data.filtros.anioHasta ?? ''} />
      </span>
    </div>

    <p class="subtitulo">
      También se puede escribir directo en la caja de arriba:
      <span class="dato">autor:Bronner</span>,
      <span class="dato">etiqueta:ensayo</span>,
      <span class="dato">anio:1990-1999</span>.
      Funcionan en español y en inglés.
    </p>
  </details>
</form>

{#if data.q || data.resultados.length > 0}
  <p class="conteo">
    {data.resultados.length} resultado{data.resultados.length === 1 ? '' : 's'}
    {#if data.consultaEquivalente && data.consultaEquivalente !== data.q}
      · <span class="dato">{data.consultaEquivalente}</span>
    {/if}
  </p>
{/if}

<ul class="rejilla">
  {#each data.resultados as r (r.edicionId)}
    <li><FichaLibro libro={r} resena={r.resena} /></li>
  {:else}
    {#if data.q}<li class="vacio">No encontramos nada con «{data.q}».</li>{/if}
  {/each}
</ul>

<style>
  .consulta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .consulta input {
    flex: 1;
    min-width: 10rem;
  }

  .rango {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .rango input {
    width: 6rem;
  }

  .etiqueta-rango {
    font-size: var(--texto-secundario);
    font-weight: var(--peso-medio);
  }

  /* El rango lleva un rótulo visible y, además, una etiqueta propia para cada
     campo: «Año» a secas no dice cuál de los dos es cuál a un lector de
     pantalla. Se ocultan a la vista, no al árbol de accesibilidad. */
  .oculto {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
