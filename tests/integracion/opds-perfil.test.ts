import { beforeEach, describe, expect, it } from 'vitest';
import { actions, load } from '../../src/routes/perfil/+page.server';
import { crearCredencial, listarCredenciales, validarCredencial } from '../../src/lib/server/opds/credenciales';
import { contextoOpds } from '../ayudas/opds';
import { limpiarTablas } from '../ayudas/db';
import { db } from '../../src/lib/server/db';
import { usuario } from '../../src/lib/server/db/schema';
beforeEach(limpiarTablas);
function evento(u: unknown, datos: Record<string,string> = {}) {
  const headers: Record<string,string> = {};
  return { locals:{usuario:u}, url:new URL('https://libros.example/perfil'), request:new Request('https://libros.example/perfil',{method:'POST',body:new URLSearchParams(datos)}), setHeaders:(h:Record<string,string>) => Object.assign(headers,h), headers };
}
describe('claves OPDS desde perfil', () => {
  it('crea y devuelve la clave una vez, sin secreto ni hash en cargas posteriores', async () => {
    const {u} = await contextoOpds(), e=evento(u,{nombre:'Kobo'});
    const r=await actions.crearClaveOpds!(e as never) as {claveOpds:string};
    expect(r.claveOpds).toMatch(/^opds_/); expect(e.headers['cache-control']).toContain('no-store');
    const datos=await load(evento(u) as never) as Record<string,unknown>;
    expect(datos.urlOpds).toMatch(/\/opds$/); expect(datos.credencialesOpds).toHaveLength(1);
    expect(JSON.stringify(datos)).not.toContain(r.claveOpds); expect(JSON.stringify(datos)).not.toContain('hashClave');
    const [c]=await listarCredenciales(u.id);
    await actions.revocarClaveOpds!(evento(u,{id:String(c.id)}) as never);
    expect(await validarCredencial(u.email,r.claveOpds)).toBeNull();
  });
  it('rechaza nombre vacío, límite, ids inválidos y revocación de otro dueño', async () => {
    const {u}=await contextoOpds();
    for (const nombre of ['', 'a'.repeat(81)]) expect(await actions.crearClaveOpds!(evento(u,{nombre}) as never)).toMatchObject({status:400});
    const [otro]=await db.insert(usuario).values({nombre:'Otro',email:'otro@ejemplo.com',hashPassword:'x',localizacionId:u.localizacionId}).returning();
    const c=await crearCredencial(otro.id,'Kindle');
    expect(await actions.revocarClaveOpds!(evento(u,{id:String(c.id)}) as never)).toMatchObject({status:400});
    expect(await validarCredencial(otro.email,c.clave)).not.toBeNull();
    expect(await actions.revocarClaveOpds!(evento(u,{id:'1e3'}) as never)).toMatchObject({status:400});
    for(let i=0;i<10;i++) await crearCredencial(u.id,'Dispositivo '+i);
    expect(await actions.crearClaveOpds!(evento(u,{nombre:'Once'}) as never)).toMatchObject({status:400});
    expect(await actions.crearClaveOpds!(evento(null,{nombre:'Kobo'}) as never)).toMatchObject({status:401});
  });
});
