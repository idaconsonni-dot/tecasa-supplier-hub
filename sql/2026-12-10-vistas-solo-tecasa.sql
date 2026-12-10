-- Las vistas de compras salían como UNRESTRICTED en Supabase: cualquier usuario
-- identificado (Jiulong incluido) podía leerlas, porque una vista normal se
-- ejecuta con los permisos de su dueño y se salta el RLS de las tablas.
-- Con security_invoker se ejecutan con los permisos de quien consulta, así que
-- heredan el RLS de sap_inventory, sap_sales_demand y sap_purchase_supply.
-- Comprobado: TECASA sigue viendo 311 y 14 filas; Jiulong ve 0 y 0.
alter view public.purchase_needs set (security_invoker = on);
alter view public.purchase_needs_other set (security_invoker = on);
