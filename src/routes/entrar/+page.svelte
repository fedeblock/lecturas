<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { m } from '$lib/paraglide/messages.js';
  import Marca from '$lib/componentes/Marca.svelte';
  let { form } = $props();
</script>

<svelte:head><title>{m.entrar_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="entrar">
  <h1 class="marca-entrar"><Marca /></h1>
  {#if page.url.searchParams.get('clave') === 'guardada'}
    <p role="status">{m.clave_guardada()}</p>
  {/if}
  <form method="POST" use:enhance>
    <label for="email">{m.entrar_campo_email()}</label>
    <input id="email" name="email" type="email" value={form?.email ?? ''} required autocomplete="username" />

    <label for="password">{m.entrar_campo_clave()}</label>
    <input id="password" name="password" type="password" required autocomplete="current-password" />

    {#if form?.error}<p class="error">{form.error}</p>{/if}
    <!-- `bloque` porque esta pantalla ES el formulario: es el único caso que
         el sistema admite a ancho completo. -->
    <button type="submit" class="bloque">{m.entrar_boton()}</button>
  </form>
</div>

<style>
  /* 2.125rem: es la única pantalla donde el nombre del producto ES el título, así
     que pesa más que un h1 normal. Lo fija el kit. */
  .marca-entrar {
    font-size: 2.125rem;
  }

  .marca-entrar :global(.block) {
    font-weight: var(--peso-normal);
    color: var(--texto-apagado);
  }
</style>
