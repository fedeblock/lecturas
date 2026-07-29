CREATE TABLE "etiqueta_lista" (
	"id" serial PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"nombre_norm" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lista_etiqueta" (
	"lista_id" integer NOT NULL,
	"etiqueta_id" integer NOT NULL,
	CONSTRAINT "lista_etiqueta_lista_id_etiqueta_id_pk" PRIMARY KEY("lista_id","etiqueta_id")
);
--> statement-breakpoint
ALTER TABLE "lista" ADD COLUMN "imagen_ruta" text;--> statement-breakpoint
ALTER TABLE "lista_etiqueta" ADD CONSTRAINT "lista_etiqueta_lista_id_lista_id_fk" FOREIGN KEY ("lista_id") REFERENCES "public"."lista"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_etiqueta" ADD CONSTRAINT "lista_etiqueta_etiqueta_id_etiqueta_lista_id_fk" FOREIGN KEY ("etiqueta_id") REFERENCES "public"."etiqueta_lista"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "etiqueta_lista_norm_uq" ON "etiqueta_lista" USING btree ("nombre_norm");