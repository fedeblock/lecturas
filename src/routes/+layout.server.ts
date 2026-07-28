import type { LayoutServerLoad } from './$types';

// `locals.usuario` es la fila entera de la tabla `usuario`, hash de argon2
// incluido (`Usuario = typeof usuario.$inferSelect`). Todo lo que un `load`
// devuelve se serializa en el HTML que llega al navegador, así que nunca se
// pasa `locals.usuario` completo — solo los campos que la interfaz usa.
export const load: LayoutServerLoad = async ({ locals }) => ({
  usuario: locals.usuario
    ? {
        id: locals.usuario.id,
        nombre: locals.usuario.nombre,
        rol: locals.usuario.rol,
        hogarId: locals.usuario.hogarId
      }
    : null
});
