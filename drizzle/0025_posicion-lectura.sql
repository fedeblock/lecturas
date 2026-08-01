CREATE TABLE "posicion_lectura" (
	"id" serial PRIMARY KEY NOT NULL,
	"usuario_id" integer NOT NULL,
	"edicion_id" integer NOT NULL,
	"formato" text NOT NULL,
	"cfi" text NOT NULL,
	"fraccion" integer DEFAULT 0 NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "posicion_fraccion_ck" CHECK ("posicion_lectura"."fraccion" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "posicion_lectura" ADD CONSTRAINT "posicion_lectura_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posicion_lectura" ADD CONSTRAINT "posicion_lectura_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "posicion_lectura_uq" ON "posicion_lectura" USING btree ("usuario_id","edicion_id","formato");