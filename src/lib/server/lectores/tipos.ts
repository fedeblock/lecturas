export type AdquisicionLectores = { ejemplarId: number; formato: string; tipo: string; bytes: number | null };
export type PublicacionLectores = {
  edicionId: number; obraId: number; titulo: string; autores: { id: number; nombre: string }[];
  idioma: string; editorial: string | null; anio: number | null; isbn: string | null;
  sinopsis: string | null; actualizado: Date; tienePortada: boolean;
  etiquetas: { id: number; nombre: string }[]; adquisiciones: AdquisicionLectores[];
};
export type ConsultaLectores = {
  pagina: number; porPagina: 20 | 50; orden: 'titulo' | 'recientes'; q?: string; autorId?: number; etiquetaId?: number;
};
