CREATE TYPE "public"."tipo_marca" AS ENUM('marcapagina', 'subrayado', 'nota');--> statement-breakpoint
CREATE TABLE "marca" (
	"id" serial PRIMARY KEY NOT NULL,
	"usuario_id" integer NOT NULL,
	"edicion_id" integer NOT NULL,
	"formato" text NOT NULL,
	"tipo" "tipo_marca" NOT NULL,
	"cfi" text NOT NULL,
	"fraccion" integer DEFAULT 0 NOT NULL,
	"extracto" text,
	"texto" text,
	"visibilidad" "visibilidad" DEFAULT 'privada' NOT NULL,
	"creada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marca_fraccion_ck" CHECK ("marca"."fraccion" between 0 and 100),
	CONSTRAINT "marca_nota_ck" CHECK ("marca"."tipo" <> 'nota' or ("marca"."texto" is not null and length(trim("marca"."texto")) > 0)),
	CONSTRAINT "marca_marcapagina_ck" CHECK ("marca"."tipo" <> 'marcapagina' or ("marca"."texto" is null and "marca"."extracto" is null))
);
--> statement-breakpoint
ALTER TABLE "marca" ADD CONSTRAINT "marca_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marca" ADD CONSTRAINT "marca_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marca_uq" ON "marca" USING btree ("usuario_id","edicion_id","formato","cfi");--> statement-breakpoint
CREATE INDEX "marca_libro_idx" ON "marca" USING btree ("usuario_id","edicion_id","formato");