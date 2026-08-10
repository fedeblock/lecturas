<script lang="ts">
  /**
   * Cuánto lleva un libro fuera de casa: la fecha, el tiempo transcurrido, y una
   * raya que se llena.
   *
   * Dice las DOS fechas —«desde el 3 de marzo · hace 4 meses»— y no solo la
   * relativa: para decidir si pedirlo de vuelta hace falta el número («cuatro
   * meses»), y para escribirle a quien lo tiene hace falta la fecha.
   *
   * La raya es el único gráfico que el sistema se permite, el mismo de
   * `Progreso`: 3px. Acá no hay un total real —un préstamo no tiene plazo— así
   * que la escala es una CONVENCIÓN de la casa, ver `DIAS_LARGO`.
   */
  import { diasEntre, haceCuanto } from '$lib/tiempo';
  import { fecha as formatearFecha } from '$lib/formatos';

  let { desde, hasta = null }: { desde: Date | string; hasta?: Date | string | null } = $props();

  /**
   * A partir de acá un préstamo se considera largo: la raya se llena y pasa a
   * `--alarma`.
   *
   * NO sale de ninguna medición ni de ninguna regla del producto: es una
   * convención, elegida porque tres meses es cuando en esta casa alguien ya se
   * olvidó de que tiene el libro. Cambiarlo es cambiar este número y nada más.
   */
  const DIAS_LARGO = 90;

  const inicio = $derived(new Date(desde));
  const fin = $derived(hasta === null ? null : new Date(hasta));
  // El cálculo vive en `$lib/tiempo` porque la tabla de «Ya volvieron» cuenta los
  // mismos préstamos y contaba distinto: acá `Math.floor`, allá
  // `Math.max(1, Math.round(…))`, y el mismo préstamo daba «0 días» y «1 d».
  const dias = $derived(diasEntre(desde, hasta));

  const cuanto = $derived(haceCuanto(dias));

  const fecha = $derived(
    formatearFecha(inicio, { day: 'numeric', month: 'long' })
  );

  const pct = $derived(Math.min(100, Math.round((dias / DIAS_LARGO) * 100)));
  const largo = $derived(fin === null && dias >= DIAS_LARGO);
</script>

<p class="antiguedad dato" class:largo>
  desde el {fecha} · {fin === null ? cuanto : `${dias === 1 ? '1 día' : `${dias} días`}`}
</p>

<!-- `aria-hidden`: la raya no dice nada que el texto de arriba no diga ya, y un
     lector de pantalla leyendo un porcentaje de una escala inventada estorba. -->
<div class="raya-antiguedad" class:largo aria-hidden="true">
  <span style="width: {pct}%"></span>
</div>

<style>
  .antiguedad {
    margin: 0 0 0.25rem;
    color: var(--texto-apagado);
  }

  /* El color nunca va solo: al lado siempre está el número de meses. */
  .antiguedad.largo {
    color: var(--alarma);
  }

  .raya-antiguedad {
    height: 3px;
    background: var(--superficie-hundida);
    border-radius: 0;
  }

  .raya-antiguedad > span {
    display: block;
    height: 100%;
    background: var(--acento);
  }

  .raya-antiguedad.largo > span {
    background: var(--alarma);
  }
</style>
