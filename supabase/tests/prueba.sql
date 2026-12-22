\set ON_ERROR_STOP on
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALLA: %', m; end if; raise notice 'ok: %', m; end $$;
create function pg_temp.falla(q text, m text) returns void language plpgsql as $$ begin begin execute q; exception when others then raise notice 'ok: % (%)', m, sqlerrm; return; end; raise exception 'FALLA, debió rechazar: %', m; end $$;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c');
insert into perfiles(id,nombre,email,rol) values ('00000000-0000-0000-0000-00000000000a','Admin','a@x','admin'),('00000000-0000-0000-0000-00000000000b','Vend','b@x','vendedor');
set role authenticated;
-- administrador prepara catálogo
set request.uid='00000000-0000-0000-0000-00000000000a';
select guardar_producto('{"id":"10000000-0000-0000-0000-000000000001","codigo":"A1","nombre":"Arroz","precio":10.35,"costo":7,"stock_inicial":100}');
select guardar_cliente('{"id":"20000000-0000-0000-0000-000000000001","nombre":"Pulpería","limite_credito":100,"dias_credito":15}');
select registrar_dispositivo('30000000-0000-0000-0000-00000000000a');
-- vendedor
set request.uid='00000000-0000-0000-0000-00000000000b';
select registrar_dispositivo('30000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*)=0 from producto_costos),'vendedor no ve costos');
select pg_temp.falla($$update productos set stock=9999$$,'vendedor no edita stock directo');
select pg_temp.falla($$insert into ventas(id) values (gen_random_uuid())$$,'sin insert directo en ventas');
select pg_temp.falla($$select guardar_producto('{}')$$,'vendedor no crea productos');
select pg_temp.falla($$select usar_codigo_setup('x')$$,'código de setup cerrado');
select pg_temp.falla($$select private.mover('10000000-0000-0000-0000-000000000001',5,'entrada',null,'','00000000-0000-0000-0000-00000000000b')$$,'mover es interno');
select guardar_cliente('{"id":"20000000-0000-0000-0000-000000000001","nombre":"Pulpería","limite_credito":999999}');
select pg_temp.ok((select limite_credito=100 from clientes),'vendedor no sube límite de crédito');
select set_config('t.v','{"id":"40000000-0000-0000-0000-000000000001","tipo":"factura","condicion":"credito","dispositivo_id":"30000000-0000-0000-0000-00000000000b","consecutivo":1,"cliente_id":"20000000-0000-0000-0000-000000000001","fecha":"' || now() || '","total":31.05,"items":[{"producto_id":"10000000-0000-0000-0000-000000000001","cantidad":3,"precio":10.35,"grava":true}]}',false);
select registrar_venta(current_setting('t.v')::jsonb);
select registrar_venta(current_setting('t.v')::jsonb);
select pg_temp.ok((select stock=97 from productos),'reenvío no descuenta doble');
select pg_temp.ok((select numero='F02-000001' and saldo=31.05 and alerta='' from ventas),'número, saldo y sin alerta');
select pg_temp.falla($$select registrar_venta(current_setting('t.v')::jsonb || '{"id":"40000000-0000-0000-0000-000000000009"}')$$,'número repetido rechazado');
select set_config('t.g','{"id":"50000000-0000-0000-0000-000000000001","dispositivo_id":"30000000-0000-0000-0000-00000000000b","consecutivo":1,"venta_id":"40000000-0000-0000-0000-000000000001","monto":11.05,"fecha":"2026-12-02T10:00:00Z"}',false);
select registrar_pago(current_setting('t.g')::jsonb); select registrar_pago(current_setting('t.g')::jsonb);
select pg_temp.ok((select saldo=20 from ventas),'abono aplicado una sola vez');
select pg_temp.falla($$select anular_factura('40000000-0000-0000-0000-000000000001','x')$$,'vendedor no anula');
-- alertas: crédito, precio y existencia
select registrar_venta(current_setting('t.v')::jsonb || '{"id":"40000000-0000-0000-0000-000000000002","consecutivo":2,"total":1000,"items":[{"producto_id":"10000000-0000-0000-0000-000000000001","cantidad":100,"precio":10,"grava":true}]}');
select pg_temp.ok((select alerta like '%límite%' and alerta like '%Precio menor%' and alerta like '%negativa%' from ventas where consecutivo=2),'venta offline irregular queda marcada');
-- preventa
select registrar_venta(current_setting('t.v')::jsonb || '{"id":"40000000-0000-0000-0000-000000000003","tipo":"pedido","condicion":"contado"}');
select pg_temp.ok((select stock=-3 from productos),'pedido no descuenta inventario');
select pg_temp.falla($$select resolver_pedido('40000000-0000-0000-0000-000000000003',true)$$,'vendedor no aprueba');
set request.uid='00000000-0000-0000-0000-00000000000a';
select resolver_pedido('40000000-0000-0000-0000-000000000003',true);
select registrar_venta(current_setting('t.v')::jsonb || '{"id":"40000000-0000-0000-0000-000000000004","condicion":"contado","dispositivo_id":"30000000-0000-0000-0000-00000000000a","pedido_id":"40000000-0000-0000-0000-000000000003"}');
select pg_temp.ok((select estado='facturado' from ventas where id='40000000-0000-0000-0000-000000000003'),'pedido facturado');
select pg_temp.ok((select vendedor_id='00000000-0000-0000-0000-00000000000b' and saldo=0 from ventas where id='40000000-0000-0000-0000-000000000004'),'venta se acredita al vendedor');
select pg_temp.falla($$select anular_factura('40000000-0000-0000-0000-000000000001','error')$$,'con abonos no se anula');
select anular_pago('50000000-0000-0000-0000-000000000001');
select anular_factura('40000000-0000-0000-0000-000000000001','error');
select pg_temp.ok((select stock=-3 from productos),'anular devuelve inventario');
select ajustar_inventario('10000000-0000-0000-0000-000000000001','conteo',50,'');
select pg_temp.ok((select stock=50 from productos),'conteo físico');
select pg_temp.ok((select sum(cantidad)=50 from movimientos),'kardex cuadra con existencia');
-- intruso con cuenta pero sin perfil
set request.uid='00000000-0000-0000-0000-00000000000c';
select pg_temp.ok((select count(*)=0 from ventas) and (select count(*)=0 from clientes) and (select count(*)=0 from perfiles) and (select count(*)=0 from pagos),'cuenta sin perfil no ve nada');
select pg_temp.falla($$select registrar_dispositivo(gen_random_uuid())$$,'cuenta sin perfil no opera');

-- ---------- importación y correcciones de auditoría ----------
set role authenticated; set request.uid='00000000-0000-0000-0000-00000000000a';
select anular_factura('40000000-0000-0000-0000-000000000004','error');
select pg_temp.ok((select estado='aprobado' from ventas where id='40000000-0000-0000-0000-000000000003'),'anular la factura reabre el pedido');
select importar_productos('[{"id":"10000000-0000-0000-0000-000000000001","codigo":"A1","nombre":"Arroz","precio":11,"existencia":70},{"id":"10000000-0000-0000-0000-000000000002","codigo":"B1","nombre":"Frijol","precio":20,"stock_inicial":30,"existencia":30}]', true);
select importar_productos('[{"id":"10000000-0000-0000-0000-000000000002","codigo":"B1","nombre":"Frijol","precio":20,"stock_inicial":30,"existencia":30}]', false);
select pg_temp.ok((select array_agg(stock order by codigo)='{70,30}' from productos),'importar fija existencia y reintentar no duplica');
select pg_temp.ok((select sum(cantidad)=100 from movimientos),'kardex cuadra tras importar');
select pg_temp.falla($$select importar_productos('[{"id":"10000000-0000-0000-0000-000000000003","codigo":" ","nombre":"X","precio":1}]')$$,'código vacío');
select importar_clientes('[{"id":"20000000-0000-0000-0000-000000000002","nombre":"Nueva","ruta_id":"60000000-0000-0000-0000-000000000001","limite_credito":50}]','[{"id":"60000000-0000-0000-0000-000000000001","nombre":"Norte"}]');
select pg_temp.ok((select r.nombre='Norte' from clientes c join rutas r on r.id=c.ruta_id),'importar cliente crea su ruta');
set request.uid='00000000-0000-0000-0000-00000000000b';
select pg_temp.falla($$select importar_productos('[]')$$,'vendedor no importa');
select registrar_venta(current_setting('t.v')::jsonb || '{"id":"40000000-0000-0000-0000-000000000005","consecutivo":5,"condicion":"contado","fecha":"2026-01-01T10:00:00Z","pedido_id":"40000000-0000-0000-0000-000000000003","total":3,"items":[{"producto_id":"10000000-0000-0000-0000-000000000001","cantidad":3,"precio":1,"grava":false}]}');
select pg_temp.ok((select alerta like '%atraso%' and alerta like '%Impuesto del producto%' and alerta like '%Precio menor%' from ventas where id='40000000-0000-0000-0000-000000000005'),'detecta precio, impuesto y fecha alterados');
set role anon;
select pg_temp.falla($$select * from clientes$$,'anónimo no lee');
-- permisos por usuario y códigos (PIN)
reset role;
update producto_costos set costo=7 where producto_id='10000000-0000-0000-0000-000000000001'; -- la importación anterior lo dejó en 0
insert into auth.users values ('00000000-0000-0000-0000-00000000000d');
insert into perfiles(id,nombre,email,rol,permisos) values ('00000000-0000-0000-0000-00000000000d','Bodega','d@x','vendedor','{inventario}');
select pg_temp.falla($$update perfiles set permisos='{todo}' where nombre='Bodega'$$,'permiso inexistente rechazado');
set role authenticated; set request.uid='00000000-0000-0000-0000-00000000000d';
select pg_temp.ok((select count(*)=0 from producto_costos),'sin permiso no ve costos');
select guardar_producto('{"id":"10000000-0000-0000-0000-000000000001","codigo":"A1","nombre":"Arroz","precio":11,"costo":0}');
select pg_temp.falla($$select anular_factura('40000000-0000-0000-0000-000000000001','x')$$,'sin permiso no anula');
select pg_temp.falla($$select resolver_pedido('40000000-0000-0000-0000-000000000003',true)$$,'sin permiso no aprueba');
select pg_temp.falla($$select importar_clientes('[]')$$,'sin permiso no importa clientes');
select pg_temp.falla($$select guardar_cliente('{"id":"20000000-0000-0000-0000-000000000001","nombre":"X"}')$$,'sin permiso no edita clientes');
select pg_temp.falla($$insert into rutas(nombre) values ('x')$$,'sin permiso no crea rutas');
select pg_temp.falla($$update perfiles set permisos='{anular}'$$,'nadie se da permisos');
select pg_temp.falla($$select srv_poner_pin('00000000-0000-0000-0000-00000000000a','9999')$$,'la app no cambia códigos directo');
select pg_temp.falla($$select * from private.pines$$,'los códigos no se pueden leer');
select registrar_dispositivo('30000000-0000-0000-0000-00000000000d');
select registrar_venta(current_setting('t.v')::jsonb || '{"id":"40000000-0000-0000-0000-0000000000dd","dispositivo_id":"30000000-0000-0000-0000-00000000000d"}');
select pg_temp.ok((select alerta like '%Facturado por un usuario sin ese permiso%' and alerta like '%Crédito dado%' from ventas where id='40000000-0000-0000-0000-0000000000dd'),'venta sin permiso queda marcada');
reset role; set role service_role;
select pg_temp.ok(srv_poner_pin('00000000-0000-0000-0000-00000000000d','4826')='','código válido');
select pg_temp.ok(srv_poner_pin('00000000-0000-0000-0000-00000000000b','4826')<>'' and srv_poner_pin('00000000-0000-0000-0000-00000000000b','2345')<>'' and srv_poner_pin('00000000-0000-0000-0000-00000000000b','777777')<>'' and srv_poner_pin('00000000-0000-0000-0000-00000000000b','12a4')<>'','rechaza repetido, seguido, igual y letras');
reset role;
select pg_temp.ok((select costo=7 from producto_costos where producto_id='10000000-0000-0000-0000-000000000001'),'editar sin ver costos conserva el costo');
