CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."estado_propuesta_enriquecimiento" AS ENUM('pendiente', 'aplicada', 'rechazada');--> statement-breakpoint
CREATE TYPE "public"."tipo_documento_semantico" AS ENUM('catalogo', 'nota');--> statement-breakpoint
CREATE TYPE "public"."tipo_fragmento_semantico" AS ENUM('identidad', 'temas', 'editorial', 'sinopsis');--> statement-breakpoint
CREATE TABLE "propuesta_enriquecimiento" (
	"id" serial PRIMARY KEY NOT NULL,
	"edicion_id" integer NOT NULL,
	"proveedor" text NOT NULL,
	"clave_externa" text,
	"portada_url" text,
	"propuesta" jsonb NOT NULL,
	"campos_aplicados" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"estado" "estado_propuesta_enriquecimiento" DEFAULT 'pendiente' NOT NULL,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documento_semantico" (
	"id" serial PRIMARY KEY NOT NULL,
	"edicion_id" integer NOT NULL,
	"usuario_id" integer,
	"tipo" "tipo_documento_semantico" NOT NULL,
	"origen_id" integer,
	"texto" text NOT NULL,
	"huella" text NOT NULL,
	"modelo" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fragmento_semantico" (
	"id" serial PRIMARY KEY NOT NULL,
	"edicion_id" integer NOT NULL,
	"tipo" "tipo_fragmento_semantico" NOT NULL,
	"indice" integer DEFAULT 0 NOT NULL,
	"idioma" text DEFAULT 'und' NOT NULL,
	"texto" text NOT NULL,
	"huella" text NOT NULL,
	"espacio" text NOT NULL,
	"modelo_generacion" text NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "propuesta_enriquecimiento" ADD CONSTRAINT "propuesta_enriquecimiento_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_semantico" ADD CONSTRAINT "documento_semantico_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_semantico" ADD CONSTRAINT "documento_semantico_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fragmento_semantico" ADD CONSTRAINT "fragmento_semantico_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "propuesta_enriquecimiento_fuente_uq" ON "propuesta_enriquecimiento" USING btree ("edicion_id","proveedor","clave_externa");--> statement-breakpoint
CREATE UNIQUE INDEX "documento_semantico_origen_uq" ON "documento_semantico" USING btree ("tipo","origen_id");--> statement-breakpoint
CREATE INDEX "documento_semantico_edicion_idx" ON "documento_semantico" USING btree ("edicion_id");--> statement-breakpoint
CREATE INDEX "documento_semantico_usuario_idx" ON "documento_semantico" USING btree ("usuario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fragmento_semantico_identidad_uq" ON "fragmento_semantico" USING btree ("edicion_id","tipo","indice","idioma","espacio");--> statement-breakpoint
CREATE INDEX "fragmento_semantico_edicion_idx" ON "fragmento_semantico" USING btree ("edicion_id");--> statement-breakpoint
CREATE INDEX "documento_semantico_embedding_hnsw" ON "documento_semantico" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "fragmento_semantico_embedding_hnsw" ON "fragmento_semantico" USING hnsw ("embedding" vector_cosine_ops);
