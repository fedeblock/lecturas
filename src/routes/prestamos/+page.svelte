<script lang="ts">
  import { diasEntre } from '$lib/tiempo';
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import Antiguedad from '$lib/componentes/Antiguedad.svelte';
  import Lomo from '$lib/componentes/Lomo.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // Si la portada desapareció de Calibre desde el último sync, la ruta da 404 y el
  // navegador dibujaría su icono de imagen rota. Caemos al lomo, como en el inicio.
  let sinPortada = $state<number[]>([]);

  const fecha = (d: Date | string) =>
    new Date(d).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<svelte:head><title>Préstamos · BlockReads</title></svelte:head>

<h1>Préstamos</h1>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.devuelto}<p class="exito">Devuelto. Queda en el registro de abajo.</p>{/if}
{#if form?.traspasado}<p class="exito">Anotado: cambió de manos sin volver a casa.</p>{/if}
{#if form?.borrado}<p class="exito">Préstamo borrado del registro.</p>{/if}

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
        <!-- Con TAPA, como la dibuja el kit: un libro se reconoce por su portada
             antes que por su título, y esta pantalla se abre justamente para saber
             cuál falta. Sin portada cae al lomo, igual que en el inicio. -->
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
        </div>

        <!-- El tiempo, con su fecha y su raya. Pasados tres meses se pone en
             alarma, y el número de meses está al lado: el color nunca va solo. -->
        <Antiguedad desde={p.desde} />

        {#if p.nota}<p class="subtitulo nota-prestamo">«{p.nota}»</p>{/if}

        <div class="acciones-prestamo">
          <!--
            Devolver va detrás de un desplegable con su aviso, que es el patrón que
            el producto usa para todo lo que termina algo —el mismo que borrar una
            lista—. Dice qué pasa ANTES de que pase: cierra el préstamo, y si fue
            un error hay que volver a prestarlo con la fecha de hoy, que ya no es
            la de verdad.
          -->
          <details>
            <summary>Devolver</summary>
            <p class="subtitulo">
              Cierra el préstamo de {p.aUsuario ?? p.aTexto} con fecha de hoy y el
              ejemplar vuelve a estar disponible. Queda en «Ya volvieron». Si te
              equivocaste, prestarlo de nuevo va a decir que salió hoy, no
              {new Date(p.desde).toLocaleDateString('es-AR')} — para arreglarlo del
              todo hay que borrar el préstamo.
            </p>
            <form method="POST" action="?/devolver" use:enhance>
              <input type="hidden" name="ejemplarId" value={p.ejemplarId} />
              <button type="submit" class="peligro">Sí, ya lo devolvió</button>
            </form>
          </details>

          <!--
            Borrar es lo ÚNICO que destruye: saca el préstamo de la historia como
            si no hubiera existido. Es para el error de carga, no para cerrar un
            préstamo real.
          -->
          <details>
            <summary>Borrar este préstamo</summary>
            <p class="subtitulo">
              Para cuando el préstamo se cargó por error: se anotó a quien no era, o
              nunca salió de casa. <strong>No queda registro</strong> — no es lo
              mismo que devolver. El ejemplar vuelve a estar disponible.
            </p>
            <form method="POST" action="?/borrar" use:enhance>
              <input type="hidden" name="prestamoId" value={p.prestamoId} />
              <button type="submit" class="peligro">Borrar del registro</button>
            </form>
          </details>

          <details>
            <summary>Se lo pasó a otra persona</summary>
            <p class="subtitulo">
              El libro no vuelve a casa: cambia de manos. Se cierra el préstamo de
              {p.aUsuario ?? p.aTexto} y se abre uno nuevo, y las dos etapas quedan
              en el registro.
            </p>
            <form method="POST" action="?/traspasar" class="en-linea" use:enhance>
              <input type="hidden" name="ejemplarId" value={p.ejemplarId} />
              <label for="a-{p.prestamoId}">Ahora lo tiene</label>
              <select id="a-{p.prestamoId}" name="destinoUsuarioId">
                <option value="">— Otra persona —</option>
                {#each data.miembros as m (m.id)}
                  <option value={m.id}>{m.nombre}</option>
                {/each}
              </select>
              <!-- `aria-label` y no solo `placeholder`: un placeholder no es un nombre
                           accesible, y desaparece al escribir. -->
                      <input
                        name="destinoTexto"
                        type="text"
                        placeholder="o un nombre"
                        aria-label="O escribí un nombre"
                      />
              <input
                        name="nota"
                        type="text"
                        placeholder="Nota (opcional)"
                        aria-label="Nota (opcional)"
                      />
              <button type="submit" class="secundario">Anotar el cambio</button>
            </form>
          </details>
        </div>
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
                 columna de tabla, pero el NÚMERO es el de allá: cuando cada pantalla
                 hacía su propia cuenta, un préstamo devuelto el mismo día decía «1 d»
                 acá y «0 días» en la ficha. -->
            <td class="dato">{diasEntre(d.desde, d.hasta)} d</td>
            <td>
              <!-- También se borra un préstamo ya cerrado: el error de carga se
                   descubre casi siempre después de devolver. -->
              <details>
                <summary>Borrar</summary>
                <p class="subtitulo">Se saca del registro. No queda rastro.</p>
                <form method="POST" action="?/borrar" use:enhance>
                  <input type="hidden" name="prestamoId" value={d.prestamoId} />
                  <button type="submit" class="peligro">Borrar</button>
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
  .acciones-prestamo {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--espacio-6) var(--espacio-9);
    margin-top: var(--espacio-6);
  }

  /* La tapa a la izquierda y el título con el destinatario al lado. La tapa lleva
     `aria-hidden` y `tabindex="-1"`: es el MISMO destino que el título de al lado, y
     un lector de pantalla anunciando dos enlaces seguidos al mismo sitio es ruido.
     Se ve, no se lee. */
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

  /* El nombre de quien lo tuvo y, al lado, el sello de que se lo pasaron.
     -------------------------------------------------------------------------
     El sello suelto dentro de la celda quedaba mal, y se midió por qué: pegado al
     nombre sin un hueco (0px), colgando 4,2px por debajo de su línea de base, y con
     la celda en 47px contra los 38,7 de una fila normal. Tres síntomas, una causa:
     `.sello` trae `margin: 0.375rem 0.375rem 0 0` —pensado para una fila DE sellos,
     donde el hueco de arriba los separa al envolver y no hace falta el de la
     izquierda porque el anterior ya puso el suyo— y `min-height: 24px` sobre un
     `inline-flex`, que en una línea de texto de 15px estira el renglón.

     Acá el sello no está en una fila de sellos: está al lado de un nombre. Así que
     el hueco lo pone el contenedor por los dos lados, el centrado vertical lo pone
     `align-items: center` en vez de la línea de base, y el margen se anula. El
     `wrap` es para un nombre largo: baja el sello a otro renglón en vez de ensanchar
     la columna. */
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
</style>
