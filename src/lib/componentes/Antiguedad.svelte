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

  const DIA = 24 * 60 * 60 * 1000;

  const inicio = $derived(new Date(desde));
  const fin = $derived(hasta === null ? null : new Date(hasta));
  const dias = $derived(
    Math.max(0, Math.floor(((fin ?? new Date()).getTime() - inicio.getTime()) / DIA))
  );

  /** Español a mano, con singular y plural escritos: nunca «1 días». */
  const cuanto = $derived.by(() => {
    if (dias === 0) return 'hoy';
    if (dias === 1) return 'hace 1 día';
    if (dias < 31) return `hace ${dias} días`;
    const meses = Math.round(dias / 30);
    if (meses === 1) return 'hace 1 mes';
    if (meses < 12) return `hace ${meses} meses`;
    const anios = Math.floor(dias / 365);
    return anios === 1 ? 'hace más de 1 año' : `hace más de ${anios} años`;
  });

  const fecha = $derived(
    inicio.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })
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
