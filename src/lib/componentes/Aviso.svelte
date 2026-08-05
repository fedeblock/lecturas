<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * **La confirmación que se va sola.** «Vuelta borrada», «Reseña guardada»,
   * «Estado quitado»: los 32 avisos de éxito del producto pasan por acá.
   *
   * Solo el ÉXITO. Los errores no se desvanecen y no deben: un error es algo que
   * hay que leer y a veces corregir, y uno que se borra mientras lo estás
   * leyendo es peor que uno que se queda. `.error` sigue siendo markup pelado.
   *
   * Se va porque ya cumplió: la confirmación existe para el segundo siguiente al
   * clic, y a partir de ahí es una línea que empuja el contenido hacia abajo y
   * que además miente si te quedaste en la página un rato —«Reseña guardada»
   * sigue ahí veinte minutos después de guardarla—.
   */
  let {
    clave,
    segundos = 5,
    children
  }: {
    /**
     * Lo que reinicia el reloj. **Pasale `form`.**
     *
     * Sin esto el aviso se rompe en el caso de repetir: borrar dos vueltas
     * seguidas deja la misma condición en `true` las dos veces, así que Svelte
     * REUSA el elemento —no lo vuelve a crear— y sin una dependencia que cambie
     * el `$effect` no vuelve a correr: el segundo aviso no aparecería nunca.
     *
     * `form` sirve porque SvelteKit devuelve un objeto nuevo por cada respuesta
     * de acción, así que su identidad cambia aunque el mensaje sea idéntico.
     */
    clave?: unknown;
    segundos?: number;
    children: Snippet;
  } = $props();

  let visible = $state(true);
  let apagandose = $state(false);

  $effect(() => {
    // Leer `clave` es lo que suscribe el efecto: sin esta línea no hay
    // dependencia y el reloj no se reinicia nunca. No es código muerto.
    clave;

    visible = true;
    apagandose = false;

    // Dos tiempos y no uno: primero se apaga —una transición CSS, que el
    // `prefers-reduced-motion` de `app.css` ya desactiva para quien lo pide— y
    // recién después se saca del DOM. Sacarlo de golpe hace saltar el contenido
    // de abajo, que es justo lo que este componente vino a evitar.
    const seApaga = setTimeout(() => (apagandose = true), segundos * 1000);
    const seVa = setTimeout(() => (visible = false), segundos * 1000 + 300);

    return () => {
      clearTimeout(seApaga);
      clearTimeout(seVa);
    };
  });
</script>

{#if visible}
  <!--
    `role="status"` es una mejora que entra de paso: estos avisos eran `<p>`
    pelados, así que un lector de pantalla no anunciaba nunca que la operación
    había salido bien. `polite` y no `assertive` porque no interrumpe nada.
  -->
  <p class="exito" class:apagandose role="status">{@render children()}</p>
{/if}

<style>
  .exito {
    transition: opacity 300ms ease;
  }

  .apagandose {
    opacity: 0;
  }
</style>
