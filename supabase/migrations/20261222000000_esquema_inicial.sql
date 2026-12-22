-- Distribución Alice: esquema inicial
-- Regla general: la app solo LEE tablas (filtradas por RLS). Todo lo que mueve
-- dinero o inventario se escribe por funciones que validan y son idempotentes,
-- para que un reenvío después de estar sin internet nunca duplique nada.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.perfiles (
  id uuid primary key references auth.users(id),
  nombre text not null,
  email text not null,
  rol text not null check (rol in ('admin','vendedor')),
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

create table private.setup (codigo_hash text primary key, usado boolean not null default false);

create table public.configuracion (
  id int primary key default 1 check (id = 1),
  empresa text not null default 'Distribución Alice',
  identificacion text not null default '',
  direccion text not null default '',
  telefono text not null default '',
  moneda text not null default 'C$',
  impuesto_nombre text not null default 'IVA',
  impuesto_pct numeric(5,2) not null default 0 check (impuesto_pct between 0 and 100),
  descuento_max numeric(5,2) not null default 0 check (descuento_max between 0 and 100),
  papel text not null default '80' check (papel in ('58','80','carta')),
  pie text not null default '¡Gracias por su compra!'
);
insert into public.configuracion default values;

-- Cada navegador/celular recibe su propia serie: dos equipos sin internet nunca repiten número.
create table public.dispositivos (
  id uuid primary key,
  usuario_id uuid not null references public.perfiles(id),
  serie int generated always as identity unique,
  creado_en timestamptz not null default now()
);
create index on public.dispositivos(usuario_id);

create table public.rutas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  dias text not null default '',
  activo boolean not null default true
);

create table public.clientes (
  id uuid primary key,
  nombre text not null check (length(trim(nombre)) > 0),
  identificacion text not null default '',
  telefono text not null default '',
  direccion text not null default '',
  ruta_id uuid references public.rutas(id),
  limite_credito numeric(14,2) not null default 0 check (limite_credito >= 0),
  dias_credito int not null default 0 check (dias_credito between 0 and 365),
  activo boolean not null default true,
  creado_por uuid references public.perfiles(id),
  creado_en timestamptz not null default now()
);
create index on public.clientes(ruta_id);
create index on public.clientes(creado_por);

create table public.productos (
  id uuid primary key,
  codigo text not null unique,
  nombre text not null check (length(trim(nombre)) > 0),
  categoria text not null default '',
  unidad text not null default 'Unidad',
  precio numeric(14,2) not null check (precio >= 0),
  stock numeric(14,3) not null default 0,
  stock_min numeric(14,3) not null default 0,
  grava boolean not null default true,
  activo boolean not null default true
);
-- El costo va aparte: solo lo ve el administrador.
create table public.producto_costos (
  producto_id uuid primary key references public.productos(id),
  costo numeric(14,2) not null default 0 check (costo >= 0)
);

create table public.ventas (
  id uuid primary key,
  tipo text not null check (tipo in ('pedido','factura')),
  numero text not null unique,
  dispositivo_id uuid not null references public.dispositivos(id),
  consecutivo int not null check (consecutivo > 0),
  vendedor_id uuid not null references public.perfiles(id),
  creado_por uuid not null references public.perfiles(id),
  cliente_id uuid not null references public.clientes(id),
  cliente_nombre text not null,
  condicion text not null check (condicion in ('contado','credito')),
  metodo text not null default 'efectivo' check (metodo in ('efectivo','transferencia','tarjeta')),
  subtotal numeric(14,2) not null,
  descuento_pct numeric(5,2) not null default 0,
  descuento numeric(14,2) not null default 0,
  impuesto_pct numeric(5,2) not null default 0,
  impuesto numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  saldo numeric(14,2) not null default 0,
  estado text not null check (estado in ('pendiente','aprobado','facturado','emitida','anulado')),
  fecha timestamptz not null,
  vence date,
  pedido_id uuid references public.ventas(id),
  notas text not null default '',
  alerta text not null default '',
  motivo_anulacion text not null default '',
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (tipo, dispositivo_id, consecutivo)
);
create index on public.ventas(actualizado_en);
create index on public.ventas(fecha);
create index on public.ventas(vendedor_id);
create index on public.ventas(creado_por);
create index on public.ventas(cliente_id);
create index on public.ventas(pedido_id);
create index on public.ventas(dispositivo_id);

create table public.venta_items (
  venta_id uuid not null references public.ventas(id),
  linea int not null,
  producto_id uuid not null references public.productos(id),
  descripcion text not null,
  unidad text not null default '',
  cantidad numeric(14,3) not null check (cantidad > 0),
  precio numeric(14,2) not null check (precio >= 0),
  grava boolean not null,
  total numeric(14,2) not null,
  primary key (venta_id, linea)
);
create index on public.venta_items(producto_id);

create table public.pagos (
  id uuid primary key,
  numero text not null unique,
  dispositivo_id uuid not null references public.dispositivos(id),
  consecutivo int not null check (consecutivo > 0),
  venta_id uuid not null references public.ventas(id),
  cliente_id uuid not null references public.clientes(id),
  creado_por uuid not null references public.perfiles(id),
  monto numeric(14,2) not null check (monto > 0),
  metodo text not null default 'efectivo' check (metodo in ('efectivo','transferencia','tarjeta')),
  nota text not null default '',
  anulado boolean not null default false,
  fecha timestamptz not null,
  actualizado_en timestamptz not null default now(),
  unique (dispositivo_id, consecutivo)
);
create index on public.pagos(venta_id);
create index on public.pagos(cliente_id);
create index on public.pagos(creado_por);
create index on public.pagos(actualizado_en);

create table public.movimientos (
  id bigint generated always as identity primary key,
  producto_id uuid not null references public.productos(id),
  tipo text not null check (tipo in ('entrada','salida','conteo','venta','anulacion')),
  cantidad numeric(14,3) not null,
  existencia numeric(14,3) not null,
  venta_id uuid references public.ventas(id),
  nota text not null default '',
  usuario_id uuid not null references public.perfiles(id),
  fecha timestamptz not null default now()
);
create index on public.movimientos(producto_id, fecha desc);
create index on public.movimientos(venta_id);
create index on public.movimientos(usuario_id);

-- ---------- Permisos ----------
create function private.activo() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles where id = (select auth.uid()) and activo) $$;
create function private.es_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles where id = (select auth.uid()) and activo and rol = 'admin') $$;

do $$ declare t text; begin
  foreach t in array array['perfiles','configuracion','dispositivos','rutas','clientes','productos',
    'producto_costos','ventas','venta_items','pagos','movimientos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
alter table private.setup enable row level security;
grant update on public.configuracion to authenticated;
grant insert, update on public.rutas to authenticated;

create policy leer on public.perfiles for select to authenticated using ((select private.activo()));
create policy leer on public.configuracion for select to authenticated using ((select private.activo()));
create policy editar on public.configuracion for update to authenticated
  using ((select private.es_admin())) with check ((select private.es_admin()));
create policy leer on public.dispositivos for select to authenticated
  using (usuario_id = (select auth.uid()) or (select private.es_admin()));
create policy leer on public.rutas for select to authenticated using ((select private.activo()));
create policy crear on public.rutas for insert to authenticated with check ((select private.es_admin()));
create policy editar on public.rutas for update to authenticated
  using ((select private.es_admin())) with check ((select private.es_admin()));
create policy leer on public.clientes for select to authenticated using ((select private.activo()));
create policy leer on public.productos for select to authenticated using ((select private.activo()));
create policy leer on public.producto_costos for select to authenticated using ((select private.es_admin()));
create policy leer on public.movimientos for select to authenticated using ((select private.es_admin()));
-- El vendedor ve lo suyo y las facturas a crédito, porque también cobra en ruta.
create policy leer on public.ventas for select to authenticated using (
  (select private.es_admin()) or ((select private.activo()) and
  (vendedor_id = (select auth.uid()) or creado_por = (select auth.uid())
   or (tipo = 'factura' and condicion = 'credito'))));
create policy leer on public.venta_items for select to authenticated using (
  exists (select 1 from public.ventas v where v.id = venta_id));
create policy leer on public.pagos for select to authenticated using ((select private.activo()));

-- ---------- Funciones internas ----------
create function private.exigir(solo_admin boolean) returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.activo() then raise exception 'Usuario sin acceso o desactivado'; end if;
  if solo_admin and not private.es_admin() then raise exception 'Solo el administrador puede hacer esto'; end if;
  return auth.uid();
end $$;

create function private.mover(p_producto uuid, p_cant numeric, p_tipo text, p_venta uuid, p_nota text, p_uid uuid)
returns numeric language plpgsql security definer set search_path = '' as $$
declare s numeric;
begin
  update public.productos set stock = stock + p_cant where id = p_producto returning stock into s;
  if not found then raise exception 'Producto no encontrado'; end if;
  insert into public.movimientos(producto_id, tipo, cantidad, existencia, venta_id, nota, usuario_id)
  values (p_producto, p_tipo, p_cant, s, p_venta, coalesce(p_nota,''), p_uid);
  return s;
end $$;

-- ---------- Funciones que usa la app ----------
create function public.registrar_dispositivo(p_id uuid) returns int language plpgsql security definer set search_path = '' as $$
declare u uuid := private.exigir(false); s int;
begin
  insert into public.dispositivos(id, usuario_id) values (p_id, u) on conflict (id) do nothing;
  select serie into s from public.dispositivos where id = p_id and usuario_id = u;
  if s is null then raise exception 'El dispositivo pertenece a otro usuario'; end if;
  return s;
end $$;

create function public.guardar_cliente(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.exigir(false); adm boolean := private.es_admin(); v_id uuid := (p->>'id')::uuid;
begin
  insert into public.clientes(id, nombre, identificacion, telefono, direccion, ruta_id, limite_credito, dias_credito, creado_por)
  values (v_id, trim(p->>'nombre'), coalesce(p->>'identificacion',''), coalesce(p->>'telefono',''),
    coalesce(p->>'direccion',''), nullif(p->>'ruta_id','')::uuid,
    case when adm then coalesce((p->>'limite_credito')::numeric,0) else 0 end,
    case when adm then coalesce((p->>'dias_credito')::int,0) else 0 end, u)
  on conflict (id) do update set
    nombre = excluded.nombre, identificacion = excluded.identificacion, telefono = excluded.telefono,
    direccion = excluded.direccion, ruta_id = excluded.ruta_id,
    limite_credito = case when adm then excluded.limite_credito else clientes.limite_credito end,
    dias_credito = case when adm then excluded.dias_credito else clientes.dias_credito end,
    activo = case when adm then coalesce((p->>'activo')::boolean, clientes.activo) else clientes.activo end;
end $$;

create function public.guardar_producto(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.exigir(true); v_id uuid := (p->>'id')::uuid; nuevo boolean; ini numeric;
begin
  nuevo := not exists (select 1 from public.productos where id = v_id);
  if exists (select 1 from public.productos where codigo = trim(p->>'codigo') and id <> v_id) then
    raise exception 'Ya existe un producto con el código %', trim(p->>'codigo'); end if;
  insert into public.productos(id, codigo, nombre, categoria, unidad, precio, stock_min, grava, activo)
  values (v_id, trim(p->>'codigo'), trim(p->>'nombre'), coalesce(trim(p->>'categoria'),''), coalesce(trim(p->>'unidad'),'Unidad'),
    (p->>'precio')::numeric, coalesce((p->>'stock_min')::numeric,0), coalesce((p->>'grava')::boolean,true), coalesce((p->>'activo')::boolean,true))
  on conflict (id) do update set codigo = excluded.codigo, nombre = excluded.nombre, categoria = excluded.categoria,
    unidad = excluded.unidad, precio = excluded.precio, stock_min = excluded.stock_min, grava = excluded.grava, activo = excluded.activo;
  insert into public.producto_costos values (v_id, coalesce((p->>'costo')::numeric,0))
  on conflict (producto_id) do update set costo = excluded.costo;
  ini := coalesce((p->>'stock_inicial')::numeric,0);
  if nuevo and ini > 0 then perform private.mover(v_id, ini, 'entrada', null, 'Inventario inicial', u); end if;
end $$;

create function public.ajustar_inventario(p_producto uuid, p_tipo text, p_cantidad numeric, p_nota text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare u uuid := private.exigir(true); s numeric;
begin
  if p_cantidad is null or p_cantidad < 0 or (p_cantidad = 0 and p_tipo <> 'conteo') then raise exception 'Cantidad inválida'; end if;
  select stock into s from public.productos where id = p_producto for update;
  return private.mover(p_producto, case p_tipo when 'entrada' then p_cantidad when 'salida' then -p_cantidad
    when 'conteo' then p_cantidad - s end, p_tipo, null, p_nota, u);
end $$;

create function public.registrar_venta(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.exigir(false); adm boolean := private.es_admin();
  v_id uuid := (p->>'id')::uuid; v_tipo text := p->>'tipo'; v_cond text := p->>'condicion';
  v_disp uuid := (p->>'dispositivo_id')::uuid; v_cons int := (p->>'consecutivo')::int;
  v_desc numeric := coalesce((p->>'descuento_pct')::numeric,0); v_imp numeric := coalesce((p->>'impuesto_pct')::numeric,0);
  v_fecha timestamptz := least((p->>'fecha')::timestamptz, now());
  v_serie int; cli public.clientes; ped public.ventas; cfg public.configuracion; it record; prod public.productos;
  v_sub numeric := 0; v_grav numeric := 0; v_d numeric; v_i numeric; v_tot numeric; v_deuda numeric;
  v_vendedor uuid := u; al text[] := '{}';
begin
  -- Si dos envíos del mismo documento llegan a la vez, el segundo espera y sale sin hacer nada.
  perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));
  if exists (select 1 from public.ventas where id = v_id) then return; end if;

  select serie into v_serie from public.dispositivos where id = v_disp and usuario_id = u;
  if v_serie is null then raise exception 'Dispositivo no registrado'; end if;
  select * into cli from public.clientes where id = (p->>'cliente_id')::uuid for update;
  if cli.id is null then raise exception 'Cliente no encontrado'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La venta no tiene productos'; end if;
  if v_desc not between 0 and 100 or v_imp not between 0 and 100 then raise exception 'Porcentaje inválido'; end if;
  select * into cfg from public.configuracion where id = 1;

  if v_tipo = 'factura' and nullif(p->>'pedido_id','') is not null then
    select * into ped from public.ventas where id = (p->>'pedido_id')::uuid and tipo = 'pedido' for update;
    if ped.id is null or not (adm or ped.vendedor_id = u) then raise exception 'Pedido no encontrado'; end if;
    v_vendedor := ped.vendedor_id;
    if ped.estado = 'facturado' then al := al || 'El pedido ya estaba facturado'::text;
    elsif ped.estado <> 'aprobado' then al := al || 'El pedido no estaba aprobado'::text; end if;
    update public.ventas set estado = 'facturado', actualizado_en = now() where id = ped.id;
  end if;

  for it in select * from jsonb_to_recordset(p->'items') as x(producto_id uuid, cantidad numeric, precio numeric, grava boolean) loop
    if it.cantidad is null or it.cantidad <= 0 or it.precio is null or it.precio < 0 then raise exception 'Cantidad o precio inválido'; end if;
    v_sub := v_sub + round(it.cantidad * it.precio, 2);
    if it.grava then v_grav := v_grav + round(it.cantidad * it.precio, 2); end if;
  end loop;
  v_d := round(v_sub * v_desc / 100, 2);
  v_i := round(v_grav * (100 - v_desc) * v_imp / 10000, 2);
  v_tot := v_sub - v_d + v_i;
  -- Una factura hecha sin internet ya se entregó: no se rechaza, se marca para revisión.
  if abs(v_tot - (p->>'total')::numeric) > 0.01 then al := al || 'El total impreso no coincide'::text; end if;
  if v_imp <> cfg.impuesto_pct then al := al || 'Impuesto distinto al configurado'::text; end if;
  if not adm and v_desc > cfg.descuento_max then al := al || 'Descuento mayor al permitido'::text; end if;
  if v_tipo = 'factura' and v_cond = 'credito' then
    select coalesce(sum(saldo),0) into v_deuda from public.ventas where cliente_id = cli.id and tipo = 'factura' and estado = 'emitida';
    if v_deuda + v_tot > cli.limite_credito then al := al || 'Supera el límite de crédito'::text; end if;
  end if;

  insert into public.ventas(id, tipo, numero, dispositivo_id, consecutivo, vendedor_id, creado_por, cliente_id, cliente_nombre,
    condicion, metodo, subtotal, descuento_pct, descuento, impuesto_pct, impuesto, total, saldo, estado, fecha, vence, pedido_id, notas)
  values (v_id, v_tipo, case v_tipo when 'factura' then 'F' else 'P' end || lpad(v_serie::text, greatest(2, length(v_serie::text)), '0')
      || '-' || lpad(v_cons::text, greatest(6, length(v_cons::text)), '0'),
    v_disp, v_cons, v_vendedor, u, cli.id, cli.nombre, v_cond, coalesce(p->>'metodo','efectivo'),
    v_sub, v_desc, v_d, v_imp, v_i, v_tot,
    case when v_tipo = 'factura' and v_cond = 'credito' then v_tot else 0 end,
    case v_tipo when 'factura' then 'emitida' else 'pendiente' end, v_fecha,
    case when v_cond = 'credito' then coalesce((p->>'vence')::date, (v_fecha + make_interval(days => cli.dias_credito))::date) end,
    ped.id, coalesce(p->>'notas',''));

  -- Orden fijo por producto: evita bloqueos cruzados entre dos ventas simultáneas.
  for it in select x.producto_id, x.cantidad, x.precio, x.grava, x.linea from
      (select (e->>'producto_id')::uuid producto_id, (e->>'cantidad')::numeric cantidad, (e->>'precio')::numeric precio,
        coalesce((e->>'grava')::boolean,false) grava, o::int linea from jsonb_array_elements(p->'items') with ordinality t(e,o)) x
      order by x.producto_id, x.linea loop
    select * into prod from public.productos where id = it.producto_id;
    if prod.id is null then raise exception 'Producto no encontrado'; end if;
    insert into public.venta_items values (v_id, it.linea, prod.id, prod.nombre, prod.unidad, it.cantidad, it.precio, it.grava, round(it.cantidad * it.precio, 2));
    if not adm and it.precio < prod.precio and ped.id is null then al := al || ('Precio menor al de lista: ' || prod.nombre); end if;
    if v_tipo = 'factura' and private.mover(prod.id, -it.cantidad, 'venta', v_id, '', u) < 0 then
      al := al || ('Existencia negativa: ' || prod.nombre); end if;
  end loop;
  if v_tipo = 'factura' and cardinality(al) > 0 then
    update public.ventas set alerta = array_to_string(al, ' · ') where id = v_id; end if;
end $$;

create function public.resolver_pedido(p_id uuid, p_aprobar boolean, p_motivo text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.exigir(true);
  update public.ventas set estado = case when p_aprobar then 'aprobado' else 'anulado' end,
    motivo_anulacion = case when p_aprobar then '' else coalesce(p_motivo,'') end, actualizado_en = now()
  where id = p_id and tipo = 'pedido' and estado in ('pendiente','aprobado');
  if not found then raise exception 'El pedido ya fue facturado o anulado'; end if;
end $$;

create function public.anular_factura(p_id uuid, p_motivo text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.exigir(true); v public.ventas; it record;
begin
  if length(trim(coalesce(p_motivo,''))) = 0 then raise exception 'Escriba el motivo de la anulación'; end if;
  select * into v from public.ventas where id = p_id and tipo = 'factura' for update;
  if v.id is null or v.estado <> 'emitida' then raise exception 'La factura no existe o ya está anulada'; end if;
  if exists (select 1 from public.pagos where venta_id = p_id and not anulado) then
    raise exception 'La factura tiene abonos: anule primero los recibos'; end if;
  for it in select producto_id, cantidad from public.venta_items where venta_id = p_id order by producto_id, linea loop
    perform private.mover(it.producto_id, it.cantidad, 'anulacion', p_id, p_motivo, u);
  end loop;
  update public.ventas set estado = 'anulado', saldo = 0, motivo_anulacion = p_motivo, actualizado_en = now() where id = p_id;
end $$;

create function public.registrar_pago(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.exigir(false); v_id uuid := (p->>'id')::uuid; v public.ventas; v_serie int;
  v_cons int := (p->>'consecutivo')::int; m numeric := round((p->>'monto')::numeric, 2);
begin
  perform pg_advisory_xact_lock(hashtextextended(v_id::text, 0));
  if exists (select 1 from public.pagos where id = v_id) then return; end if;
  select serie into v_serie from public.dispositivos where id = (p->>'dispositivo_id')::uuid and usuario_id = u;
  if v_serie is null then raise exception 'Dispositivo no registrado'; end if;
  select * into v from public.ventas where id = (p->>'venta_id')::uuid and tipo = 'factura' for update;
  if v.id is null or v.estado <> 'emitida' or v.condicion <> 'credito' then raise exception 'La factura no existe o está anulada'; end if;
  insert into public.pagos(id, numero, dispositivo_id, consecutivo, venta_id, cliente_id, creado_por, monto, metodo, nota, fecha)
  values (v_id, 'R' || lpad(v_serie::text, greatest(2, length(v_serie::text)), '0') || '-' || lpad(v_cons::text, greatest(6, length(v_cons::text)), '0'),
    (p->>'dispositivo_id')::uuid, v_cons, v.id, v.cliente_id, u, m, coalesce(p->>'metodo','efectivo'), coalesce(p->>'nota',''),
    least((p->>'fecha')::timestamptz, now()));
  -- Dos cobros sin internet pueden pasarse del saldo: el dinero se recibió, así que se registra y se avisa.
  update public.ventas set saldo = saldo - m, actualizado_en = now(),
    alerta = case when saldo - m < 0 then concat_ws(' · ', nullif(alerta,''), 'Cobrado de más: saldo a favor del cliente') else alerta end
  where id = v.id;
end $$;

create function public.anular_pago(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.pagos; v_venta uuid;
begin
  perform private.exigir(true);
  -- Mismo orden de bloqueo que registrar_pago: primero la factura.
  select venta_id into v_venta from public.pagos where id = p_id;
  perform 1 from public.ventas where id = v_venta for update;
  update public.pagos set anulado = true, actualizado_en = now() where id = p_id and not anulado returning * into g;
  if g.id is null then raise exception 'El recibo no existe o ya está anulado'; end if;
  update public.ventas set saldo = saldo + g.monto, actualizado_en = now() where id = g.venta_id;
end $$;

create function public.marcar_revisada(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.exigir(true);
  update public.ventas set alerta = '', actualizado_en = now() where id = p_id;
end $$;

-- Código de un solo uso para crear el primer administrador (solo lo llama la función del servidor).
create function public.usar_codigo_setup(p_codigo text, p_revertir boolean default false) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not p_revertir and exists (select 1 from public.perfiles where rol = 'admin') then return false; end if;
  update private.setup set usado = not p_revertir
  where codigo_hash = encode(sha256(convert_to(p_codigo,'UTF8')),'hex') and usado = p_revertir;
  return found;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.activo(), private.es_admin() to authenticated;
grant execute on function public.registrar_dispositivo(uuid), public.guardar_cliente(jsonb), public.guardar_producto(jsonb),
  public.ajustar_inventario(uuid,text,numeric,text), public.registrar_venta(jsonb), public.resolver_pedido(uuid,boolean,text),
  public.anular_factura(uuid,text), public.registrar_pago(jsonb), public.anular_pago(uuid), public.marcar_revisada(uuid) to authenticated;
grant execute on function public.usar_codigo_setup(text,boolean) to service_role;
