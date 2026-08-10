<script lang="ts">
  import { diasEntre } from '$lib/tiempo';
  import { fecha as formatearFecha } from '$lib/formatos';
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import Antiguedad from '$lib/componentes/Antiguedad.svelte';
  import Lomo from '$lib/componentes/Lomo.svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  // Si la portada desapareció de Calibre desde el último sync, la ruta da 404 y el
  // navegador dibujaría su icono de imagen rota. Caemos al lomo, como en el inicio.
  let sinPortada = $state<number[]>([]);

  /* UNA operación abierta a la vez, y en el renglón del préstamo al que le toca.
     Antes cada préstamo abría tres <details> —Devolver, Borrar, Se lo pasó— y los
     tres podían estar abiertos a la vez, cada uno con su título, su párrafo de
     explicación y su botón rojo: un solo libro prestado ocupaba media pantalla de
     escritorio y había que leer 60 palabras para devolverlo. Y las tres se
     ofrecían con el mismo peso, que es lo peor: devolver pasa siempre, borrar del
     registro casi nunca. Ninguna se saca; se saca el alto. */
  type Op = 'devolver' | 'pasar' | 'borrar';
  let op = $state<{ id: number; tipo: Op } | null>(null);
  const abrir = (id: number, tipo: Op) => {
    op = op && op.id === id && op.tipo === tipo ? null : { id, tipo };
  };
  const activo = (id: number, tipo: Op) => Boolean(op && op.id === id && op.tipo === tipo);

  // Cuando el servidor contesta, la operación ya pasó: el renglón se cierra.
  $effect(() => {
    if (form) op = null;
  });

  const fecha = (d: Date | string) =>
    formatearFecha(d, { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<svelte:head><title>Préstamos · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Préstamos</h1>
    <p class="bajada">
      Qué falta en casa y quién lo tiene. Devolver cierra el préstamo con la fecha
      de hoy; borrar es para cuando se cargó por error.
    </p>
  </div>
</div>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.devuelto}<Aviso clave={form}>Devuelto. Queda en el registro de abajo.</Aviso>{/if}
{#if form?.traspasado}<Aviso clave={form}>Anotado: cambió de manos sin volver a casa.</Aviso>{/if}
{#if form?.borrado}<Aviso clave={form}>Préstamo borrado del registro.</Aviso>{/if}

<!--
  Los abiertos van del MÁS VIEJO al más nuevo: el que lleva ocho meses afuera es
  el que hay que mirar, no el que salió ayer.
-->
<Rotulo contador={data.prestamos.length}>Fuera de casa</Rotulo>
{#if data.prestamos.length === 0}
  <p class="vacio">No hay ejemplares prestados ahora mismo.</p>
{:else}
  <ul class="lista-simple">
    {#each data.prestamos as p (p.prestamoId)}
      <li class="tarjeta">
        <!-- Con TAPA: un libro se reconoce por su portada antes que por su título,
             y esta pantalla se abre justamente para saber cuál falta. Las tres
             operaciones son acciones de ESTE renglón, así que van al lado. -->
        <div class="cabecera-prestamo">
          <a class="tapa-prestamo" href="/obra/{p.obraId}" tabindex="-1" aria-hidden="true">
            {#if p.tienePortada && !sinPortada.includes(p.edicionId)}
              <img
                class="portada"
                src="/portada/{p.edicionId}/288"
                alt=""
                width="44"
                height="66"
                loading="lazy"
                decoding="async"
                onerror={() => (sinPortada = [...sinPortada, p.edicionId])}
              />
            {:else}
              <Lomo titulo={p.titulo} autor={p.aUsuario ?? p.aTexto ?? ''} paginas={p.paginas} alto={66} />
            {/if}
          </a>
          <span class="datos-prestamo">
            <a class="titulo-obra" href="/obra/{p.obraId}">{p.titulo}</a>
            <span class="subtitulo">
              A {p.aUsuario ?? p.aTexto}{#if p.traspaso} · se lo pasaron, no volvió a casa{/if}
            </span>
          </span>
          <span class="acciones-prestamo">
            <button
              type="button"
              class="chico"
              class:activo={activo(p.prestamoId, 'devolver')}
              onclick={() => abrir(p.prestamoId, 'devolver')}
            >Devolver</button>
            <button
              type="button"
              class="secundario chico"
              class:activo={activo(p.prestamoId, 'pasar')}
              onclick={() => abrir(p.prestamoId, 'pasar')}
            >Se lo pasó a…</button>
            <button
              type="button"
              class="secundario chico"
              class:activo={activo(p.prestamoId, 'borrar')}
              onclick={() => abrir(p.prestamoId, 'borrar')}
            >Borrar</button>
          </span>
        </div>

        <!-- El tiempo, con su fecha y su raya. Pasados tres meses se pone en
             alarma, y el número de meses está al lado: el color nunca va solo. -->
        <Antiguedad desde={p.desde} />

        {#if p.nota}<p class="subtitulo nota-prestamo">«{p.nota}»</p>{/if}

        {#if activo(p.prestamoId, 'devolver')}
          <ul class="ops">
            <li class="op">
              <span class="rotulo-op">Devolver</span>
              <span class="cuerpo">
                <span class="subtitulo">
                  El ejemplar vuelve a estar disponible y el préstamo de
                  {p.aUsuario ?? p.aTexto} queda en «Ya volvieron», con fecha de hoy.
                </span>
              </span>
              <form method="POST" action="?/devolver" class="en-linea" use:enhance>
                <input type="hidden" name="ejemplarId" value={p.ejemplarId} />
                <button type="submit" class="chico">Sí, ya lo devolvió</button>
              </form>
              <p class="ayuda">
                Si te equivocaste, prestarlo de nuevo va a decir que salió hoy, no
                {fecha(p.desde)} — para arreglarlo del
                todo hay que borrar el préstamo.
              </p>
            </li>
          </ul>
        {/if}

        {#if activo(p.prestamoId, 'pasar')}
          <ul class="ops">
            <li class="op">
              <span class="rotulo-op">Ahora lo tiene</span>
              <form method="POST" action="?/traspasar" class="en-linea" use:enhance>
                <input type="hidden" name="ejemplarId" value={p.ejemplarId} />
                <select name="destinoUsuarioId" aria-label="A quién se lo pasó">
                  <option value="">— Otra persona —</option>
                  {#each data.miembros as m (m.id)}
                    <option value={m.id}>{m.nombre}</option>
                  {/each}
                </select>
                <!-- `aria-label` y no solo `placeholder`: un placeholder no es un
                     nombre accesible, y desaparece al escribir. -->
                <input name="destinoTexto" type="text" placeholder="o un nombre" aria-label="O escribí un nombre" />
                <input name="nota" type="text" placeholder="Nota (opcional)" aria-label="Nota (opcional)" />
                <button type="submit" class="chico">Anotar el cambio</button>
              </form>
              <p class="ayuda">
                El libro no vuelve a casa: cambia de manos. Se cierra el préstamo de
                {p.aUsuario ?? p.aTexto} y se abre uno nuevo, y las dos etapas quedan
                en el registro.
              </p>
            </li>
          </ul>
        {/if}

        {#if activo(p.prestamoId, 'borrar')}
          <ul class="ops">
            <li class="op">
              <span class="rotulo-op">Borrar</span>
              <span class="cuerpo">
                <span class="subtitulo">
                  <strong>No queda registro</strong> — no es lo mismo que devolver. Es
                  para cuando el préstamo se cargó por error: se anotó a quien no era,
                  o el libro nunca salió de casa.
                </span>
              </span>
              <form method="POST" action="?/borrar" class="en-linea" use:enhance>
                <input type="hidden" name="prestamoId" value={p.prestamoId} />
                <button type="submit" class="peligro chico">Borrar del registro</button>
              </form>
            </li>
          </ul>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<!--
  El registro. Existe porque «devolver» escribe una fecha y no borra nada, así que
  el dato ya estaba en la base y no había ninguna pantalla que lo mostrara.
-->
<Rotulo contador={data.devueltos.length}>Ya volvieron</Rotulo>
{#if data.devueltos.length === 0}
  <p class="vacio">Todavía no volvió ningún libro.</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr>
          <th>Libro</th><th>Quién lo tuvo</th><th>Desde</th><th>Hasta</th><th>Cuánto</th><th></th>
        </tr>
      </thead>
      <tbody>
        {#each data.devueltos as d (d.prestamoId)}
          <tr>
            <td><a href="/obra/{d.obraId}">{d.titulo}</a></td>
            <td>
              <span class="quien-lo-tuvo">
                {d.aUsuario ?? d.aTexto}
                {#if d.traspaso}<span class="sello">Se lo pasaron</span>{/if}
              </span>
            </td>
            <td class="dato">{fecha(d.desde)}</td>
            <td class="dato">{fecha(d.hasta!)}</td>
            <!-- El mismo cálculo que `Antiguedad`, que dibuja estos mismos préstamos
                 cerrados en la ficha de la obra. Acá se abrevia a «d» porque es una
                 columna de tabla, pero el NÚMERO es el de allá. -->
            <td class="dato">{diasEntre(d.desde, d.hasta)} d</td>
            <td>
              <!-- También se borra un préstamo ya cerrado: el error de carga se
                   descubre casi siempre después de devolver. Acá sí queda como
                   <details>: es una celda de tabla, no hay renglón donde abrir. -->
              <details>
                <summary>Borrar</summary>
                <p class="subtitulo">Se saca del registro. No queda rastro.</p>
                <form method="POST" action="?/borrar" use:enhance>
                  <input type="hidden" name="prestamoId" value={d.prestamoId} />
                  <button type="submit" class="peligro chico">Borrar</button>
                </form>
              </details>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="subtitulo">Los últimos {data.devueltos.length}, del más reciente al más viejo.</p>
{/if}

<style>
  /* La tapa a la izquierda, el título con el destinatario al lado y las
     operaciones a la derecha. La tapa lleva `aria-hidden` y `tabindex="-1"`: es
     el MISMO destino que el título de al lado, y un lector de pantalla
     anunciando dos enlaces seguidos al mismo sitio es ruido. Se ve, no se lee. */
  .cabecera-prestamo {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    margin-bottom: 0.5rem;
  }

  .tapa-prestamo {
    flex: 0 0 auto;
    line-height: 0;
  }

  .datos-prestamo {
    flex: 1 1 10rem;
    min-width: 0;
  }

  .datos-prestamo .titulo-obra,
  .datos-prestamo .subtitulo {
    display: block;
  }

  /* Las tres operaciones, en el renglón del préstamo. Se envuelven antes de
     empujar al título: en un teléfono caen debajo, en fila. */
  .acciones-prestamo {
    flex: 0 1 auto;
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-3);
    margin-left: auto;
  }

  /* El nombre de quien lo tuvo y, al lado, el sello de que se lo pasaron.
     `.sello` trae `margin: 0.375rem 0.375rem 0 0` —pensado para una fila DE
     sellos— y `min-height` sobre un `inline-flex`, que en una línea de texto de
     15px estira el renglón. Acá el sello está al lado de un nombre: el hueco lo
     pone el contenedor por los dos lados y el margen se anula. */
  .quien-lo-tuvo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
  }
  .quien-lo-tuvo .sello {
    margin: 0;
  }

  /* La nota es una cita, como en la ficha. */
  .nota-prestamo {
    font-family: var(--fuente-titulo);
    font-style: italic;
  }

  /* El renglón de la operación abierta, pegado a la ficha que lo abrió. */
  .tarjeta .ops {
    margin-top: var(--espacio-5);
  }
</style>
