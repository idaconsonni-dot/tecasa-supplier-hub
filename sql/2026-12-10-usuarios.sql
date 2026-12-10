-- Pantalla de Usuarios: para listarlos hace falta que un usuario interno pueda
-- leer los perfiles de los demás (hasta ahora cada uno solo veía el suyo) y
-- tener el correo a mano sin entrar en auth.users. Todo aditivo.
alter table public.profiles add column if not exists email text;
update public.profiles p set email = u.email from auth.users u where u.id = p.user_id and p.email is null;

create policy profiles_internal_read on public.profiles
  for select to authenticated using (is_internal_user());
create policy profiles_internal_write on public.profiles
  for update to authenticated using (is_internal_user()) with check (is_internal_user());
