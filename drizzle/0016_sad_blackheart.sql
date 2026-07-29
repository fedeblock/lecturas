CREATE TYPE "public"."estado_goodreads" AS ENUM('ok', 'sin-coincidencia', 'error');--> statement-breakpoint
CREATE TYPE "public"."via_goodreads" AS ENUM('calibre', 'isbn', 'asin', 'titulo-autor');--> statement-breakpoint
CREATE TABLE "goodreads_obra" (
	"obra_id" integer PRIMARY KEY NOT NULL,
	"edicion_id" integer,
	"legacy_id" text,
	"work_id" text,
	"via" "via_goodreads",
	"estado" "estado_goodreads" NOT NULL,
	"valoracion" real,
	"valoraciones" integer DEFAULT 0 NOT NULL,
	"resenas" integer DEFAULT 0 NOT NULL,
	"descripcion" text,
	"generos" jsonb,
	"serie_titulo" text,
	"serie_posicion" text,
	"paginas" integer,
	"consultado" timestamp with time zone DEFAULT now() NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"proximo_intento" timestamp with time zone DEFAULT now() NOT NULL,
	"ultimo_error" text
);
--> statement-breakpoint
ALTER TABLE "edicion" ADD COLUMN "asin" text;--> statement-breakpoint
ALTER TABLE "edicion" ADD COLUMN "goodreads_id" text;--> statement-breakpoint
ALTER TABLE "goodreads_obra" ADD CONSTRAINT "goodreads_obra_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goodreads_obra" ADD CONSTRAINT "goodreads_obra_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE set null ON UPDATE no action;