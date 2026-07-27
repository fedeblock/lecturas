ALTER TABLE "prestamo" DROP CONSTRAINT "prestamo_ejemplar_id_ejemplar_id_fk";
--> statement-breakpoint
ALTER TABLE "prestamo" ADD CONSTRAINT "prestamo_ejemplar_id_ejemplar_id_fk" FOREIGN KEY ("ejemplar_id") REFERENCES "public"."ejemplar"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prestamo" ADD CONSTRAINT "prestamo_destinatario_ck" CHECK ("prestamo"."a_usuario_id" is not null or "prestamo"."a_texto" is not null);