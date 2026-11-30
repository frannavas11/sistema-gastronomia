-- Migración: quitar las policies de escritura de Storage (corrige 20261103_storage_and_options.sql)
-- Dentro del EXISTS, "name" se resolvía como stores.name (editable por el dueño) en lugar de
-- objects.name: un dueño podía escribir o borrar imágenes de cualquier local.
-- No se recrean: la app sube imágenes sólo desde el servidor con service_role.
-- No volver a ejecutar 20261103 sin correr después esta migración.

DROP POLICY IF EXISTS store_assets_owner_insert ON storage.objects;
DROP POLICY IF EXISTS store_assets_owner_update ON storage.objects;
DROP POLICY IF EXISTS store_assets_owner_delete ON storage.objects;
