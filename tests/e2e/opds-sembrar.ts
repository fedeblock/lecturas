import { mkdirSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { db } from '../../src/lib/server/db';
import { usuario, obra, autor, obraAutor, edicion, ejemplar, tag, edicionTag } from '../../src/lib/server/db/schema';
/** Solo se llama desde la configuración E2E dedicada: no cambia el catálogo de los demás E2E. */
export async function sembrarOpds() {
  const [u] = await db.select().from(usuario).where(eq(usuario.email,'opds-http@ejemplo.com'));
  await db.delete(ejemplar).where(eq(ejemplar.tipo,'digital'));
  const libros=Array.from({length:51},(_,i)=>({id:9000+i,title:`OPDS ${String(i).padStart(2,'0')} Cien años`,author:'García de prueba',formats:['EPUB','PDF'],cover:i===0}));
  const fixture=crearLibreriaFixture(libros), destino=resolve('.cache/opds-e2e/calibre');
  mkdirSync(resolve('.cache/opds-e2e'),{recursive:true});
  rmSync(destino,{recursive:true,force:true}); cpSync(fixture,destino,{recursive:true});
  const pdf=readFileSync(new URL('../fixtures/opds.pdf',import.meta.url));
  const epub=readFileSync(new URL('../fixtures/opds.epub',import.meta.url));
  const [o]=await db.insert(obra).values({tituloCanonico:'OPDS Cien años',tituloNorm:'opds cien anos'}).returning();
  const [a]=await db.insert(autor).values({nombre:'García de prueba',nombreNorm:'garcia de prueba'}).returning();
  await db.insert(obraAutor).values({obraId:o.id,autorId:a.id,orden:0});
  const [t]=await db.insert(tag).values({nombre:'OPDS Prueba'}).returning();
  for(const l of libros) {
    const carpeta=join(destino,`${l.author}/${l.title} (${l.id})`); mkdirSync(carpeta,{recursive:true});
    if(l.cover) await sharp({create:{width:600,height:900,channels:3,background:'white'}}).jpeg().toFile(join(carpeta,'cover.jpg'));
    writeFileSync(join(carpeta,l.title+'.epub'),epub); writeFileSync(join(carpeta,l.title+'.pdf'),pdf);
    const [e]=await db.insert(edicion).values({obraId:o.id,titulo:l.title,tituloNorm:l.title.toLowerCase(),idioma:'spa',autoresTexto:a.nombre,portadaRuta:l.cover?`${l.author}/${l.title} (${l.id})/cover.jpg`:null}).returning();
    await db.insert(ejemplar).values({edicionId:e.id,propietarioId:u.id,tipo:'digital',calibreBookId:l.id,formatos:[{formato:'EPUB',bytes:epub.length},{formato:'PDF',bytes:pdf.length}]});
    await db.insert(edicionTag).values({edicionId:e.id,tagId:t.id});
  }
}
