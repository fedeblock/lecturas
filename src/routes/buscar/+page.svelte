<script lang="ts">
  import { page } from '$app/state';
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import { m } from '$lib/paraglide/messages.js';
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

<svelte:head><title>{m.buscar_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.buscar_titulo()}</h1>
    <p class="bajada">
      {m.buscar_bajada_antes()} <a href="/explorar/etiqueta">{m.buscar_bajada_enlace()}</a>.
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
      placeholder={m.buscar_placeholder()}
      autocomplete="off"
      aria-label={m.buscar_aria_campo()}
    />
    <button type="submit">{m.buscar_boton()}</button>
  </div>

  <!--
    La avanzada es un `<details>`, el único patrón de revelación del sistema, y
    va DENTRO del formulario: así sus campos viajan en el mismo envío y todo
    funciona sin JavaScript.
  -->
  <details open={usaAvanzada}>
    <summary>{m.buscar_avanzada()}</summary>

    <div class="campo">
      <label for="formato">{m.buscar_formato()}</label>
      <select id="formato" name="formato">
        <option value="">{m.buscar_cualquiera()}</option>
        <option value="fisico" selected={data.filtros.formato === 'fisico'}>{m.buscar_formato_fisico()}</option>
        <option value="digital" selected={data.filtros.formato === 'digital'}>{m.buscar_formato_digital()}</option>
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
        <label for="donde">{m.buscar_donde()}</label>
        <select id="donde" name="donde">
          <option value="">{m.buscar_donde_todas()}</option>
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
      <label for="idioma">{m.buscar_idioma()}</label>
      <select id="idioma" name="idioma">
        <option value="">{m.buscar_cualquiera()}</option>
        {#each data.idiomas as i (i.valor)}
          <option value={i.valor} selected={data.filtros.idioma === i.valor}>
            {nombreDeIdioma(i.valor)} ({i.conteo})
          </option>
        {/each}
      </select>
    </div>

    <div class="campo">
      <span class="etiqueta-rango">{m.buscar_anio()}</span>
      <span class="rango">
        <label class="oculto" for="desde">{m.buscar_anio_desde()}</label>
        <input id="desde" name="desde" class="dato" type="number" placeholder={m.buscar_desde()}
          value={data.filtros.anioDesde ?? ''} />
        <span aria-hidden="true">—</span>
        <label class="oculto" for="hasta">{m.buscar_anio_hasta()}</label>
        <input id="hasta" name="hasta" class="dato" type="number" placeholder={m.buscar_hasta()}
          value={data.filtros.anioHasta ?? ''} />
      </span>
    </div>

    <p class="subtitulo">
      {m.buscar_ayuda_prefijos()}
      <span class="dato">autor:Bronner</span>,
      <span class="dato">etiqueta:ensayo</span>,
      <span class="dato">anio:1990-1999</span>.
      {m.buscar_ayuda_idiomas()}
    </p>
  </details>
</form>

{#if data.q || data.resultados.length > 0}
  <p class="conteo">
    {m.buscar_resultados({ cantidad: data.resultados.length })}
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
