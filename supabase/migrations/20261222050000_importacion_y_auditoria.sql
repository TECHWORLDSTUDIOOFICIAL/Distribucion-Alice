-- 1) Importación desde Excel. Reutiliza las mismas validaciones; se puede reintentar sin duplicar.
create function public.importar_productos(p jsonb, p_fijar boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare e jsonb; s numeric;
begin
  perform private.exigir(true);
  for e in select value from jsonb_array_elements(p) loop
    select stock into s from public.productos where id = (e->>'id')::uuid;
    if found and p_fijar and nullif(e->>'existencia','') is not null and s <> (e->>'existencia')::numeric then
      perform public.ajustar_inventario((e->>'id')::uuid, 'conteo', (e->>'existencia')::numeric, 'Importado de Excel');
    end if;
    perform public.guardar_producto(e);
  end loop;
end $$;

create function public.importar_clientes(p jsonb, p_rutas jsonb default '[]') returns void language plpgsql security definer set search_path = '' as $$
declare e jsonb;
begin
  perform private.exigir(true);
  insert into public.rutas(id, nombre) select (x->>'id')::uuid, trim(x->>'nombre') from jsonb_array_elements(p_rutas) x
  on conflict (id) do nothing;
  for e in select value from jsonb_array_elements(p) loop perform public.guardar_cliente(e); end loop;
end $$;
revoke execute on function public.importar_productos(jsonb,boolean), public.importar_clientes(jsonb,jsonb) from public, anon;
grant execute on function public.importar_productos(jsonb,boolean), public.importar_clientes(jsonb,jsonb) to authenticated;

alter table public.productos add constraint productos_codigo_no_vacio check (length(trim(codigo)) > 0);

-- 2) Al anular la factura de un pedido, el pedido vuelve a "aprobado" para poder facturarlo de nuevo.
create function private.reabrir_pedido() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.ventas p set estado = 'aprobado', actualizado_en = now()
  where p.id = new.pedido_id and p.estado = 'facturado'
    and not exists (select 1 from public.ventas f where f.pedido_id = p.id and f.id <> new.id and f.estado = 'emitida');
  return null;
end $$;
revoke execute on function private.reabrir_pedido() from public, anon, authenticated;
create trigger reabrir_pedido after update of estado on public.ventas for each row
  when (new.tipo = 'factura' and new.pedido_id is not null and old.estado = 'emitida' and new.estado = 'anulado')
  execute function private.reabrir_pedido();

-- 3) Controles que faltaban en registrar_venta: precio menor al del pedido aprobado,
--    producto enviado sin su impuesto y facturas que llegan con mucho atraso.
do $$
declare d text := pg_get_functiondef('public.registrar_venta(jsonb)'::regprocedure); n text;
begin
  n := replace(d, 'if not adm and it.precio < prod.precio and ped.id is null then',
    'if it.grava <> prod.grava then al := al || (''Impuesto del producto modificado: '' || prod.nombre); end if;
    if not adm and it.precio < coalesce((select min(i.precio) from public.venta_items i where i.venta_id = ped.id and i.producto_id = prod.id), prod.precio) then');
  if n = d then raise exception 'No se pudo actualizar el control de precio'; end if;
  d := n;
  n := replace(d, 'if v_imp <> cfg.impuesto_pct then',
    'if v_fecha < now() - interval ''7 days'' then al := al || ''Llegó con más de 7 días de atraso''::text; end if;
  if v_imp <> cfg.impuesto_pct then');
  if n = d then raise exception 'No se pudo actualizar el control de fecha'; end if;
  execute n;
end $$;
