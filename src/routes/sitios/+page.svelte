<script lang="ts">
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { porLocalizacion } from '$lib/localizaciones';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // Qué sitio tiene el formulario de renombrar abierto. null = ninguno.
  let renombrando = $state<number | null>(null);

  const plural = (n: number, uno: string, varios: string) =>
    `${n} ${n === 1 ? uno : varios}`;
</script>

<svelte:head><title>Sitios · BlockReads</title></svelte:head>

<h1>Sitios</h1>
<p class="subtitulo">
  Dónde está cada libro físico: «Living, estante 3», «Caja del altillo». Un sitio
  está siempre <strong>dentro de una localización</strong> —la casa, la oficina— y
  acá se ven agrupados así. Un ejemplar se puede mover a cualquier sitio, de la
  localización que sea: un libro se lleva a la oficina y ahí se queda.
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.localizacionCreada}
  <p class="exito">Localización «{form.localizacionCreada}» creada. Ya podés crear sitios en ella.</p>
{/if}
{#if form?.creado}<p class="exito">Sitio «{form.creado}» creado.</p>{/if}
{#if form?.renombrado}<p class="exito">Nombre cambiado.</p>{/if}
{#if form?.borrado}
  <p class="exito">
    Sitio borrado.{#if form.borrado.movidos > 0}
      {' '}Sus {plural(form.borrado.movidos, 'ejemplar', 'ejemplares')}
      {form.borrado.aSitio === null ? 'quedaron sin sitio' : 'se movieron al sitio elegido'}.
    {/if}
  </p>
{/if}

{#each data.localizaciones as loc (loc.id)}
  <!-- El grupo es la localización: su nombre es el rótulo, y la cifra dice cuántos
       sitios tiene. Con una sola localización se lee igual; con dos, se ve a cuál
       pertenece cada estante sin tener que deducirlo. -->
  <Rotulo contador={loc.sitios.length}>{loc.nombre}</Rotulo>

  {#if loc.sitios.length === 0}
    <p class="vacio">Todavía no hay ningún sitio acá. Creá el primero abajo.</p>
  {:else}
    <ul class="lista-simple">
      {#each loc.sitios as s (s.id)}
        <li class="tarjeta">
          {#if renombrando === s.id}
            <form
              method="POST"
              action="?/renombrar"
              class="en-linea"
              use:enhance={() => async ({ update }) => {
                await update();
                renombrando = null;
              }}
            >
              <input type="hidden" name="id" value={s.id} />
              <label for="nombre-{s.id}">Nuevo nombre</label>
              <input id="nombre-{s.id}" name="nombre" type="text" value={s.nombre} required />
              <button type="submit">Guardar</button>
              <button type="button" class="secundario" onclick={() => (renombrando = null)}>
                Cancelar
              </button>
            </form>
          {:else}
            <div class="fila">
              <span>
                <strong>{s.nombre}</strong>
                <span class="subtitulo">{plural(s.ejemplares, 'ejemplar', 'ejemplares')}</span>
              </span>
              <button type="button" class="secundario" onclick={() => (renombrando = s.id)}>
                Renombrar
              </button>
            </div>

            <!--
              Borrar pide decidir qué pasa con los libros que estaban dentro, y no
              lo decide solo: `ejemplar.sitio_id` apunta acá, así que borrar a
              ciegas dejaría cuarenta libros sin estante sin que nadie lo pidiera.
            -->
            <details>
              <summary>Borrar «{s.nombre}»</summary>
              <form method="POST" action="?/borrar" use:enhance>
                <input type="hidden" name="id" value={s.id} />

                {#if s.ejemplares === 0}
                  <p class="subtitulo">Está vacío: no hay ningún libro que mover.</p>
                {:else}
                  <p class="subtitulo">
                    Tiene {plural(s.ejemplares, 'ejemplar', 'ejemplares')}. Los libros
                    no se borran: hay que decir dónde van.
                  </p>
                  <div class="campo">
                    <label for="adonde-{s.id}">Sus libros</label>
                    <!--
                      Los destinos son TODOS los sitios, de todas las localizaciones,
                      igual que en «Mover»: vaciar un estante es mover libros. Antes
                      se armaba con `loc.sitios`, la lista de una sola localización,
                      así que quien vaciaba el último estante de la oficina no tenía
                      más opción que dejar los libros sin sitio — aunque el servidor
                      ya aceptaba mandarlos al living.
                    -->
                    <select id="adonde-{s.id}" name="aDonde">
                      {#each porLocalizacion(data.destinos.filter((o) => o.id !== s.id)) as grupo (grupo.id)}
                        <optgroup label={grupo.nombre}>
                          {#each grupo.dentro as otro (otro.id)}
                            <option value={otro.id}>Al sitio «{otro.nombre}»</option>
                          {/each}
                        </optgroup>
                      {/each}
                      <option value="sin-sitio">Quedan sin sitio</option>
                    </select>
                    <small class="subtitulo">
                      «Sin sitio» es un estado válido: así entran los lotes de un CSV,
                      que no traen estante. Se les asigna después.
                    </small>
                  </div>
                  <!--
                    Un solo campo: `aDonde` lleva el id cuando se elige un sitio y el
                    literal `sin-sitio` cuando no. Son opciones excluyentes de la
                    misma pregunta, así que dos campos solo daban lugar a que uno
                    quedara vacío — que es exactamente lo que pasó.
                  -->
                {/if}

                <button type="submit" class="peligro">Borrar el sitio</button>
              </form>
            </details>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <details>
    <summary>Nuevo sitio en «{loc.nombre}»</summary>
    <form method="POST" action="?/crear" class="en-linea" use:enhance>
      <input type="hidden" name="localizacionId" value={loc.id} />
      <label for="nuevo-{loc.id}">Nombre</label>
      <input
        id="nuevo-{loc.id}"
        name="nombre"
        type="text"
        placeholder="Living, estante 3"
        required
      />
      <button type="submit">Crear sitio</button>
    </form>
  </details>
{/each}

{#if data.esAdmin}
  <hr class="separador" />
  <p class="subtitulo">
    Las localizaciones se crean, renombran y borran en
    <a href="/admin/localizaciones">Administración → Localizaciones</a>.
  </p>
{/if}

<hr class="separador" />

<!--
  Crear una localización desde acá, sin ser admin.
  ---------------------------------------------------------------------------
  Es donde hace falta: quien ordena sus libros descubre que necesita «Oficina» justo
  cuando va a crear el primer estante que va ahí. Antes esto solo existía en
  `/admin/localizaciones`, que un miembro no puede abrir — o sea que hacía falta un
  admin para decir «tengo libros en otra casa». Lo reportó el uso real.

  Borrar sigue siendo cosa de la administración: es destructivo y afecta a las cuentas
  que la tienen asignada.
-->
<Rotulo>Crear una localización</Rotulo>
<p class="subtitulo">
  Una localización es un lugar del mundo donde hay libros: la casa, la oficina, la
  consulta. Los estantes van dentro de una.
</p>
<form method="POST" action="?/crearLocalizacion" use:enhance>
  <div class="campo">
    <label for="nombre-localizacion">Nombre</label>
    <input id="nombre-localizacion" name="nombre" placeholder="Oficina" required />
  </div>
  <button type="submit" class="secundario">Crear localización</button>
</form>
