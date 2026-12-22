-- Acceso por equipo: el correo y la contraseña del administrador autorizan el equipo una sola vez;
-- después cada persona elige su nombre y entra con su código (PIN). Cada usuario conserva su propia
-- sesión, así que los permisos los sigue imponiendo la base de datos y no la pantalla.

-- ---------- Permisos por usuario ----------
alter table public.perfiles
  add column permisos text[] not null default '{facturar,preventa,credito,cobrar,clientes,exportar}'
    check (permisos <@ '{facturar,preventa,credito,cobrar,clientes,exportar,limites,inventario,costos,ver_todo,aprobar,anular}'::text[]),
  add column con_pin boolean not null default false;

create function private.puede(p text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles where id = (select auth.uid()) and activo and (rol = 'admin' or p = any(permisos))) $$;
create function private.ve_todo() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles where id = (select auth.uid()) and activo and (rol = 'admin' or permisos && '{ver_todo,aprobar,anular}'::text[])) $$;
create function private.exigir_permiso(p text) returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.activo() then raise exception 'Usuario sin acceso o desactivado'; end if;
  if not private.puede(p) then raise exception 'No tiene permiso para hacer esto. Pídalo al administrador'; end if;
  return auth.uid();
end $$;

drop policy leer on public.producto_costos;
create policy leer on public.producto_costos for select to authenticated using ((select private.puede('costos')));
drop policy leer on public.movimientos;
create policy leer on public.movimientos for select to authenticated using ((select private.puede('inventario')));
drop policy crear on public.rutas;
create policy crear on public.rutas for insert to authenticated with check ((select private.puede('limites')));
drop policy editar on public.rutas;
create policy editar on public.rutas for update to authenticated
  using ((select private.puede('limites'))) with check ((select private.puede('limites')));
drop policy leer on public.ventas;
create policy leer on public.ventas for select to authenticated using (
  (select private.ve_todo()) or ((select private.activo()) and
  (vendedor_id = (select auth.uid()) or creado_por = (select auth.uid())
   or (tipo = 'factura' and condicion = 'credito'))));

-- Cambia una sola línea de cada función y falla si no la encuentra.
create function pg_temp.cambiar(f regprocedure, de text, a text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(f); n text := replace(d, de, a);
begin
  if n = d then raise exception 'No se encontró el texto a cambiar en %', f; end if;
  execute n;
end $$;
select pg_temp.cambiar('public.guardar_producto(jsonb)', 'private.exigir(true)', 'private.exigir_permiso(''inventario'')');
select pg_temp.cambiar('public.guardar_producto(jsonb)', 'set costo = excluded.costo',
  'set costo = case when private.puede(''costos'') then excluded.costo else producto_costos.costo end');
select pg_temp.cambiar('public.ajustar_inventario(uuid,text,numeric,text)', 'private.exigir(true)', 'private.exigir_permiso(''inventario'')');
select pg_temp.cambiar('public.importar_productos(jsonb,boolean)', 'private.exigir(true)', 'private.exigir_permiso(''inventario'')');
select pg_temp.cambiar('public.importar_clientes(jsonb,jsonb)', 'private.exigir(true)', 'private.exigir_permiso(''limites'')');
select pg_temp.cambiar('public.resolver_pedido(uuid,boolean,text)', 'private.exigir(true)', 'private.exigir_permiso(''aprobar'')');
select pg_temp.cambiar('public.anular_factura(uuid,text)', 'private.exigir(true)', 'private.exigir_permiso(''anular'')');
select pg_temp.cambiar('public.anular_pago(uuid)', 'private.exigir(true)', 'private.exigir_permiso(''anular'')');
select pg_temp.cambiar('public.marcar_revisada(uuid)', 'private.exigir(true)', 'private.exigir_permiso(''anular'')');
select pg_temp.cambiar('public.guardar_cliente(jsonb)', 'adm boolean := private.es_admin()', 'adm boolean := private.puede(''limites'')');
-- Un cliente nuevo siempre entra: puede venir con una venta hecha sin internet.
select pg_temp.cambiar('public.guardar_cliente(jsonb)', E'begin\n', E'begin\n  if not adm and not private.puede(''clientes'') and exists (select 1 from public.clientes where id = v_id) then perform private.exigir_permiso(''clientes''); end if;\n');
-- Lo vendido o cobrado sin internet ya ocurrió: si faltaba el permiso se registra y se marca para revisión.
select pg_temp.cambiar('public.registrar_venta(jsonb)', 'if v_imp <> cfg.impuesto_pct then',
  'if v_tipo = ''factura'' and not private.puede(''facturar'') then al := al || ''Facturado por un usuario sin ese permiso''::text; end if;
  if v_tipo = ''factura'' and v_cond = ''credito'' and ped.id is null and not private.puede(''credito'') then al := al || ''Crédito dado por un usuario sin ese permiso''::text; end if;
  if v_imp <> cfg.impuesto_pct then');
select pg_temp.cambiar('public.registrar_venta(jsonb)', '(adm or ped.vendedor_id = u)', '(private.ve_todo() or ped.vendedor_id = u)');
select pg_temp.cambiar('public.registrar_pago(jsonb)', '''Cobrado de más: saldo a favor del cliente'') else alerta end',
  '''Cobrado de más: saldo a favor del cliente'') when not private.puede(''cobrar'') then concat_ws('' · '', nullif(alerta,''''), ''Cobro de un usuario sin ese permiso'') else alerta end');

-- ---------- Códigos y equipos (nadie los lee desde la app) ----------
create table private.pines (
  usuario_id uuid primary key references public.perfiles(id) on delete cascade,
  hash text not null, fallos int not null default 0, bloqueado_hasta timestamptz
);
create table private.equipos (
  id uuid primary key default gen_random_uuid(), token_hash text not null unique, nombre text not null default '',
  creado_en timestamptz not null default now(), usado_en timestamptz not null default now(), activo boolean not null default true
);
create table private.equipo_usuarios (
  equipo_id uuid not null references private.equipos(id) on delete cascade,
  usuario_id uuid not null references public.perfiles(id) on delete cascade, primary key (equipo_id, usuario_id)
);
create index on private.equipo_usuarios(usuario_id);
alter table private.pines enable row level security;
alter table private.equipos enable row level security;
alter table private.equipo_usuarios enable row level security;

-- Todas las srv_* las llama solo la función del servidor (service_role).
create function public.srv_poner_pin(p_usuario uuid, p_pin text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_pin !~ '^[0-9]{4,6}$' then return 'El código debe tener de 4 a 6 números'; end if;
  if p_pin ~ '^(.)\1+$' or position(p_pin in '01234567890') > 0 or position(p_pin in '09876543210') > 0 then
    return 'Ese código es muy fácil de adivinar. Use otro'; end if;
  perform pg_advisory_xact_lock(hashtext('alice.pines'));
  if exists (select 1 from private.pines where usuario_id <> p_usuario and hash = extensions.crypt(p_pin, hash)) then
    return 'Ese código no está disponible. Use otro'; end if;
  insert into private.pines(usuario_id, hash) values (p_usuario, extensions.crypt(p_pin, extensions.gen_salt('bf', 9)))
  on conflict (usuario_id) do update set hash = excluded.hash, fallos = 0, bloqueado_hasta = null;
  update public.perfiles set con_pin = true where id = p_usuario;
  return '';
end $$;

create function public.srv_autorizar_equipo(p_token_hash text, p_nombre text) returns void language sql security definer set search_path = '' as
$$ insert into private.equipos(token_hash, nombre) values (p_token_hash, left(coalesce(p_nombre,''), 60)) $$;

create function public.srv_equipo(p_token_hash text) returns uuid language sql security definer set search_path = '' as
$$ update private.equipos set usado_en = now() where token_hash = p_token_hash and activo returning id $$;

-- Devuelve '' si el código es correcto. Tras 5 fallos espera 1 minuto, y el doble con cada fallo más (máximo 1 hora).
create function public.srv_revisar_pin(p_equipo uuid, p_usuario uuid, p_pin text) returns text language plpgsql security definer set search_path = '' as $$
declare k private.pines; n int;
begin
  if not exists (select 1 from public.perfiles where id = p_usuario and activo) then return 'Su usuario está desactivado. Hable con el administrador'; end if;
  select * into k from private.pines where usuario_id = p_usuario for update;
  if k.usuario_id is null then return 'Este usuario aún no tiene código. Pídalo al administrador'; end if;
  if k.bloqueado_hasta > now() then
    return 'Demasiados intentos. Espere ' || ceil(extract(epoch from k.bloqueado_hasta - now()) / 60)::int || ' min'; end if;
  if k.hash = extensions.crypt(p_pin, k.hash) then
    update private.pines set fallos = 0, bloqueado_hasta = null where usuario_id = p_usuario;
    insert into private.equipo_usuarios values (p_equipo, p_usuario) on conflict do nothing;
    return '';
  end if;
  n := k.fallos + 1;
  update private.pines set fallos = n, bloqueado_hasta = case when n >= 5 then now() + make_interval(mins => least(60, (2 ^ least(n - 5, 6))::int)) end
  where usuario_id = p_usuario;
  return 'Código incorrecto';
end $$;

create function public.srv_equipos() returns table(id uuid, nombre text, creado_en timestamptz, usado_en timestamptz, usuarios text)
language sql stable security definer set search_path = '' as
$$ select e.id, e.nombre, e.creado_en, e.usado_en, coalesce((select string_agg(p.nombre, ', ' order by p.nombre)
     from private.equipo_usuarios x join public.perfiles p on p.id = x.usuario_id where x.equipo_id = e.id), '')
   from private.equipos e where e.activo order by e.usado_en desc $$;

create function public.srv_cerrar_sesiones(p_usuario uuid) returns void language sql security definer set search_path = '' as
$$ delete from auth.sessions where user_id = p_usuario $$;

-- Un equipo perdido deja de servir y quienes entraron ahí deben poner su código otra vez en los demás.
create function public.srv_quitar_equipo(p_equipo uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update private.equipos set activo = false where id = p_equipo;
  delete from auth.sessions where user_id in (select usuario_id from private.equipo_usuarios where equipo_id = p_equipo);
end $$;

revoke execute on function private.puede(text), private.ve_todo(), private.exigir_permiso(text),
  public.srv_poner_pin(uuid,text), public.srv_autorizar_equipo(text,text), public.srv_equipo(text), public.srv_revisar_pin(uuid,uuid,text),
  public.srv_equipos(), public.srv_cerrar_sesiones(uuid), public.srv_quitar_equipo(uuid) from public, anon, authenticated;
grant execute on function private.puede(text), private.ve_todo() to authenticated;
grant execute on function public.srv_poner_pin(uuid,text), public.srv_autorizar_equipo(text,text), public.srv_equipo(text), public.srv_revisar_pin(uuid,uuid,text),
  public.srv_equipos(), public.srv_cerrar_sesiones(uuid), public.srv_quitar_equipo(uuid) to service_role;
