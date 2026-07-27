ALTER TABLE "lectura" DROP CONSTRAINT "lectura_edicion_id_edicion_id_fk";
--> statement-breakpoint
ALTER TABLE "lectura" ADD CONSTRAINT "lectura_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE restrict ON UPDATE no action;