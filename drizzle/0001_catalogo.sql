CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
--> statement-breakpoint
CREATE TABLE "autor" (
	"id" serial PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"nombre_norm" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "edicion" (
	"id" serial PRIMARY KEY NOT NULL,
	"obra_id" integer NOT NULL,
	"titulo" text NOT NULL,
	"titulo_norm" text NOT NULL,
	"idioma" text DEFAULT 'spa' NOT NULL,
	"isbn13" text,
	"isbn10" text,
	"editorial" text,
	"anio" integer,
	"paginas" integer,
	"portada_ruta" text,
	"sinopsis" text,
	"fuente_metadatos" text DEFAULT 'manual' NOT NULL,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL,
	"busqueda" "tsvector" GENERATED ALWAYS AS (to_tsvector('spanish',
      coalesce("titulo", '') || ' ' ||
      coalesce("editorial", '') || ' ' ||
      coalesce("sinopsis", ''))) STORED
);
--> statement-breakpoint
CREATE TABLE "edicion_tag" (
	"edicion_id" integer NOT NULL,
	"tag_id" integer NOT NULL,
	CONSTRAINT "edicion_tag_edicion_id_tag_id_pk" PRIMARY KEY("edicion_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "obra" (
	"id" serial PRIMARY KEY NOT NULL,
	"titulo_canonico" text NOT NULL,
	"titulo_norm" text NOT NULL,
	"serie_id" integer,
	"serie_num" text
);
--> statement-breakpoint
CREATE TABLE "obra_autor" (
	"obra_id" integer NOT NULL,
	"autor_id" integer NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "obra_autor_obra_id_autor_id_pk" PRIMARY KEY("obra_id","autor_id")
);
--> statement-breakpoint
CREATE TABLE "serie" (
	"id" serial PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"nombre_norm" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tag" (
	"id" serial PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "edicion" ADD CONSTRAINT "edicion_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edicion_tag" ADD CONSTRAINT "edicion_tag_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edicion_tag" ADD CONSTRAINT "edicion_tag_tag_id_tag_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tag"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obra" ADD CONSTRAINT "obra_serie_id_serie_id_fk" FOREIGN KEY ("serie_id") REFERENCES "public"."serie"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obra_autor" ADD CONSTRAINT "obra_autor_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obra_autor" ADD CONSTRAINT "obra_autor_autor_id_autor_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."autor"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "autor_norm_uq" ON "autor" USING btree ("nombre_norm");--> statement-breakpoint
CREATE INDEX "autor_norm_trgm" ON "autor" USING gin ("nombre_norm" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "edicion_isbn13_uq" ON "edicion" USING btree ("isbn13");--> statement-breakpoint
CREATE INDEX "edicion_obra_idx" ON "edicion" USING btree ("obra_id");--> statement-breakpoint
CREATE INDEX "edicion_norm_idx" ON "edicion" USING btree ("titulo_norm");--> statement-breakpoint
CREATE INDEX "edicion_busqueda_idx" ON "edicion" USING gin ("busqueda");--> statement-breakpoint
CREATE INDEX "obra_norm_idx" ON "obra" USING btree ("titulo_norm");--> statement-breakpoint
CREATE INDEX "obra_norm_trgm" ON "obra" USING gin ("titulo_norm" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "serie_norm_uq" ON "serie" USING btree ("nombre_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "tag_nombre_uq" ON "tag" USING btree ("nombre");