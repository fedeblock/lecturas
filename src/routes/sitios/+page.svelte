<script lang="ts">
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { porLocalizacion } from '$lib/localizaciones';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  /* UNA operación abierta a la vez, y en el renglón del sitio al que le toca.
     Antes cada sitio era una tarjeta con su <details> «Borrar «Estudio»» —que
     abierto mostraba un párrafo, un selector, otro párrafo de ayuda y un botón
     rojo— y cada localización cerraba con otro <details> «Nuevo sitio en «Casa»»
     con su propio formulario etiquetado. Cuatro sitios eran una pantalla de
     scroll de formularios y ni uno mostraba lo único que se viene a ver: cómo se
     llama y cuántos ejemplares tiene. */
  type Op = 'renombrar' | 'borrar';
  let op = $state<{ id: number; tipo: Op } | null>(null);
  const abrir = (id: number, tipo: Op) => {
    op = op && op.id === id && op.tipo === tipo ? null : { id, tipo };
  };
  const activo = (id: number, tipo: Op) => Boolean(op && op.id === id && op.tipo === tipo);

  // Cuando el servidor contesta, la operación ya pasó: el renglón se cierra.
  $effect(() => {
    if (form) op = null;
  });

  const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
</script>

<svelte:head><title>Sitios · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Sitios</h1>
    <p class="bajada">
      Dónde está cada libro físico: «Living, estante 3», «Caja del altillo». Un
      sitio vive dentro de una <strong>localización</strong> —la casa, la oficina— y
      un ejemplar se puede mover a cualquiera: un libro se lleva a la oficina y ahí
      se queda.
    </p>
  </div>
</div>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.localizacionCreada}
  <Aviso clave={form}>Localización «{form.localizacionCreada}» creada. Ya podés crear sitios en ella.</Aviso>
{/if}
{#if form?.creado}<Aviso clave={form}>Sitio «{form.creado}» creado.</Aviso>{/if}
{#if form?.renombrado}<Aviso clave={form}>Nombre cambiado.</Aviso>{/if}
{#if form?.borrado}
  <Aviso clave={form}>
    Sitio borrado.{#if form.borrado.movidos > 0}
      {' '}Sus {plural(form.borrado.movidos, 'ejemplar', 'ejemplares')}
      {form.borrado.aSitio === null ? 'quedaron sin sitio' : 'se movieron al sitio elegido'}.
    {/if}
  </Aviso>
{/if}

{#each data.localizaciones as loc (loc.id)}
  <!-- El grupo es la localización: su nombre es el rótulo y la cifra dice cuántos
       sitios tiene. Con una sola se lee igual; con dos, se ve a cuál pertenece
       cada estante sin tener que deducirlo. -->
  <Rotulo contador={loc.sitios.length}>{loc.nombre}</Rotulo>

  <ul class="ops">
    {#each loc.sitios as s (s.id)}
      {#if activo(s.id, 'renombrar')}
        <li class="op">
          <!-- El rótulo de la operación es un `<label>` de verdad y no un `<span>`
               cuando nombra a UN control: así el campo tiene nombre accesible sin
               un `aria-label` que duplique lo que ya está escrito al lado. -->
          <label class="rotulo-op" for="nombre-{s.id}">Nombre</label>
          <form method="POST" action="?/renombrar" class="en-linea" use:enhance>
            <input type="hidden" name="id" value={s.id} />
            <input
              id="nombre-{s.id}"
              name="nombre"
              type="text"
              value={s.nombre}
              required
            />
            <button type="submit" class="chico">Guardar</button>
            <button type="button" class="secundario chico" onclick={() => (op = null)}>Cancelar</button>
          </form>
        </li>
      {:else}
        <li class="op">
          <span class="cuerpo">
            <strong>{s.nombre}</strong>
            <span class="subtitulo">{plural(s.ejemplares, 'ejemplar', 'ejemplares')}</span>
          </span>
          <span class="acciones">
            <button type="button" class="secundario chico" onclick={() => abrir(s.id, 'renombrar')}>
              Renombrar
            </button>
            <button
              type="button"
              class="secundario chico"
              class:activo={activo(s.id, 'borrar')}
              onclick={() => abrir(s.id, 'borrar')}
            >Borrar</button>
          </span>
        </li>

        {#if activo(s.id, 'borrar')}
          <!-- El renglón del sitio NO se reemplaza: una confirmación destructiva
               tiene que decir qué se borra, y con varios estantes que se llaman
               parecido —«Living, estante 3», «estante 4»— el nombre es el único
               dato que los distingue. Va también en el botón, que es lo último
               que se lee antes de tocarlo. -->
          <li class="op">
            <span class="rotulo-op">Sus libros</span>
            <form method="POST" action="?/borrar" class="en-linea" use:enhance>
              <input type="hidden" name="id" value={s.id} />
              {#if s.ejemplares === 0}
                <span class="cuerpo"><span class="subtitulo">Está vacío: no hay ningún libro que mover.</span></span>
              {:else}
                <!--
                  Los destinos son TODOS los sitios, de todas las localizaciones,
                  igual que en «Mover»: vaciar un estante es mover libros. Con
                  `loc.sitios` —una sola localización— quien vaciaba el último
                  estante de la oficina no tenía más opción que dejar los libros
                  sin sitio, aunque el servidor ya aceptaba mandarlos al living.
                  Un solo campo: `aDonde` lleva el id cuando se elige un sitio y
                  el literal `sin-sitio` cuando no.
                -->
                <select id="adonde-{s.id}" name="aDonde" aria-label="A dónde van sus libros">
                  {#each porLocalizacion(data.destinos.filter((o) => o.id !== s.id)) as grupo (grupo.id)}
                    <optgroup label={grupo.nombre}>
                      {#each grupo.dentro as otro (otro.id)}
                        <option value={otro.id}>Al sitio «{otro.nombre}»</option>
                      {/each}
                    </optgroup>
                  {/each}
                  <option value="sin-sitio">Quedan sin sitio</option>
                </select>
              {/if}
              <button type="submit" class="peligro chico">Borrar «{s.nombre}»</button>
              <button type="button" class="secundario chico" onclick={() => (op = null)}>Cancelar</button>
            </form>
            {#if s.ejemplares > 0}
              <p class="ayuda">
                Tiene {plural(s.ejemplares, 'ejemplar', 'ejemplares')} y los libros no se
                borran: hay que decir dónde van. «Sin sitio» es un estado válido —así
                entran los lotes de un CSV, que no traen estante.
              </p>
            {/if}
          </li>
        {/if}
      {/if}
    {/each}

    <!-- Agregar es el último renglón de la lista, no una sección aparte con su
         propio <details>: es donde se agrega una fila en una tabla. Y como es un
         renglón más, una localización sin sitios ya no necesita su estado vacío:
         la lista nunca está vacía, siempre tiene el renglón de alta. -->
    <li class="op">
      <label class="rotulo-op" for="nuevo-{loc.id}">Nuevo</label>
      <form method="POST" action="?/crear" class="en-linea" use:enhance>
        <input type="hidden" name="localizacionId" value={loc.id} />
        <input
          id="nuevo-{loc.id}"
          name="nombre"
          type="text"
          placeholder="Living, estante 3"
          required
        />
        <button type="submit" class="chico">Crear sitio</button>
      </form>
    </li>
  </ul>
{/each}

<!--
  Crear una localización desde acá, sin ser admin.
  ---------------------------------------------------------------------------
  Es donde hace falta: quien ordena sus libros descubre que necesita «Oficina» justo
  cuando va a crear el primer estante que va ahí. Antes esto solo existía en
  `/admin/localizaciones`, que un miembro no puede abrir — o sea que hacía falta un
  admin para decir «tengo libros en otra casa». Lo reportó el uso real, así que
  entra en el patrón nuevo como un renglón más y no se saca.

  Borrar sigue siendo cosa de la administración: es destructivo y afecta a las
  cuentas que la tienen asignada.
-->
<Rotulo>Crear una localización</Rotulo>
<ul class="ops">
  <li class="op">
    <label class="rotulo-op" for="nombre-localizacion">Nombre</label>
    <form method="POST" action="?/crearLocalizacion" class="en-linea" use:enhance>
      <input id="nombre-localizacion" name="nombre" placeholder="Oficina" required />
      <button type="submit" class="chico">Crear localización</button>
    </form>
    <p class="ayuda">
      Una localización es un lugar del mundo donde hay libros: la casa, la oficina,
      la consulta. Los estantes van dentro de una.
    </p>
  </li>
</ul>

{#if data.esAdmin}
  <p class="ayuda ayuda-localizaciones">
    Las localizaciones se renombran y se borran en
    <a href="/admin/localizaciones">Administración → Localizaciones</a>.
  </p>
{/if}

<style>
  /* Cada localización es un grupo, así que la lista de sitios necesita aire
     abajo antes del rótulo de la siguiente. */
  .ops {
    margin-bottom: var(--espacio-10);
  }

  .op > .cuerpo strong {
    display: block;
    font-family: var(--fuente-titulo);
    font-weight: 600;
    letter-spacing: var(--letra-titulo);
  }

  .op > .cuerpo .subtitulo {
    display: block;
  }

  .ayuda-localizaciones {
    margin-top: var(--espacio-10);
  }
</style>
