<script lang="ts">
  import '../app.css';
  import { page } from '$app/state';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();
</script>

<div class="app">
  <!-- div, no <main>: /entrar ya trae su propio <main class="entrar"> y un
       documento no debería anidar dos landmarks <main>. -->
  <div class="contenido">{@render children()}</div>

  {#if data.usuario}
    <nav aria-label="Principal">
      <a href="/" class:activo={page.url.pathname === '/'}>Inicio</a>
      <a href="/buscar" class:activo={page.url.pathname.startsWith('/buscar')}>Buscar</a>
      <a href="/listas" class:activo={page.url.pathname.startsWith('/listas')}>Listas</a>
      <a href="/prestamos" class:activo={page.url.pathname.startsWith('/prestamos')}>Préstamos</a>
      {#if data.usuario.rol === 'admin'}
        <a href="/admin" class:activo={page.url.pathname.startsWith('/admin')}>Admin</a>
      {/if}
    </nav>
  {/if}
</div>
