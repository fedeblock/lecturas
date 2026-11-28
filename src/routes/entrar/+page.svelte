<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { m } from '$lib/paraglide/messages.js';
  let { form } = $props();
</script>

<!-- «BlockReads» no se traduce: es el nombre del producto, no una cadena. -->
<svelte:head><title>{m.entrar_titulo()} · BlockReads</title></svelte:head>

<div class="entrar">
  <!-- La marca del kit: «Block» en tinta apagada y peso normal, «Reads» en plena.
       No es un logotipo —el sistema no tiene ninguno— es el nombre compuesto con la
       tipografía del producto. Estaba plano acá y en el riel. -->
  <h1 class="marca-entrar"><span class="block">Block</span>Reads</h1>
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

  .marca-entrar .block {
    font-weight: var(--peso-normal);
    color: var(--texto-apagado);
  }
</style>
