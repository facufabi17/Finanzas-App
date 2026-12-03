-- ==============================================================================
-- LIMPIEZA Y UNIFICACIÓN DE CATEGORÍAS VIEJAS -> ÁRBOL WALLET (SIN PERDER DATOS)
-- Reasigna automáticamente movimientos, presupuestos, plantillas, pagos planificados
-- y listas de compras a su equivalente Wallet y elimina las 8 categorías viejas
-- + las 2 subcategorías viejas que habían quedado dentro de "Transporte".
-- ==============================================================================
create or replace function public.cleanup_legacy_categories_for_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_map record;
  v_old_cat uuid;
  v_new_cat uuid;
  v_old_sub uuid;
  v_new_sub uuid;
  v_cat_transporte uuid;
  v_cat_vehiculo uuid;
begin
  -- 1. Reasignar subcategorías viejas específicas antes de borrar categorías viejas
  for v_map in
    select * from (values
      ('Alimentación y Supermercado', 'Supermercado',            'Comida y bebidas',       'Comestibles'),
      ('Alimentación y Supermercado', 'Restaurantes y Delivery', 'Comida y bebidas',       'Restaurante, comida rápida'),
      ('Alimentación y Supermercado', 'Café y Kiosco',           'Comida y bebidas',       'Bar, cafetería'),
      ('Vivienda y Servicios',        'Alquiler / Expensas',     'Vivienda',               'Alquiler'),
      ('Vivienda y Servicios',        'Luz, Agua y Gas',         'Vivienda',               'Energía, servicios públicos'),
      ('Vivienda y Servicios',        'Internet y Celular',      'Comunicación, PC',       'Internet'),
      ('Transporte',                  'Combustible',             'Vehículo',               'Combustible'),
      ('Transporte',                  'Transporte Público / Apps','Transporte',            'Transporte público'),
      ('Compras y Ropa',              'Indumentaria',            'Compras',                'Ropa y calzado'),
      ('Compras y Ropa',              'Regalos',                 'Compras',                'Regalos, alegrías'),
      ('Compras y Ropa',              'Tecnología',              'Compras',                'Electrónica, accesorios'),
      ('Ocio y Salidas',              'Suscripciones',           'Vida y entretenimiento', 'TV, Streaming'),
      ('Ocio y Salidas',              'Salidas',                 'Vida y entretenimiento', 'Cultura, eventos deportivos'),
      ('Salud y Bienestar',           'Farmacia',                'Compras',                'Droguería, farmacia'),
      ('Impuestos y Finanzas',        'Cuotas y Tarjetas',       'Gastos financieros',     'Préstamos, intereses'),
      ('Mascotas',                    'Comida y Veterinaria',    'Compras',                'Mascotas, animales'),
      ('Ingresos y Sueldo',           'Sueldo',                  'Ingreso',                'Salario, facturas'),
      ('Ingresos y Sueldo',           'Freelance / Proyectos',   'Ingreso',                'Salario, facturas'),
      ('Ingresos y Sueldo',           'Reembolsos',              'Ingreso',                'Reembolsos y devoluciones')
    ) as t(old_cat_name, old_sub_name, new_cat_name, new_sub_name)
  loop
    select id into v_old_cat from public.categories where user_id = p_user_id and name = v_map.old_cat_name limit 1;
    select id into v_new_cat from public.categories where user_id = p_user_id and name = v_map.new_cat_name limit 1;
    if v_old_cat is null or v_new_cat is null then
      continue;
    end if;

    select id into v_old_sub from public.subcategories where user_id = p_user_id and category_id = v_old_cat and name = v_map.old_sub_name limit 1;
    select id into v_new_sub from public.subcategories where user_id = p_user_id and category_id = v_new_cat and name = v_map.new_sub_name limit 1;

    if v_old_sub is not null and v_new_sub is not null then
      update public.transactions set category_id = v_new_cat, subcategory_id = v_new_sub where user_id = p_user_id and subcategory_id = v_old_sub;
      update public.budgets set category_id = v_new_cat, subcategory_id = v_new_sub where user_id = p_user_id and subcategory_id = v_old_sub;
      update public.planned_payments set category_id = v_new_cat, subcategory_id = v_new_sub where user_id = p_user_id and subcategory_id = v_old_sub;
      update public.templates set category_id = v_new_cat, subcategory_id = v_new_sub where user_id = p_user_id and subcategory_id = v_old_sub;
    end if;
  end loop;

  -- 2. Reasignar cualquier registro que apuntara solo a la categoría principal vieja (sin subcategoría)
  for v_map in
    select * from (values
      ('Alimentación y Supermercado', 'Comida y bebidas'),
      ('Vivienda y Servicios',        'Vivienda'),
      ('Compras y Ropa',              'Compras'),
      ('Ocio y Salidas',              'Vida y entretenimiento'),
      ('Salud y Bienestar',           'Vida y entretenimiento'),
      ('Impuestos y Finanzas',        'Gastos financieros'),
      ('Mascotas',                    'Compras'),
      ('Ingresos y Sueldo',           'Ingreso')
    ) as t(old_cat_name, new_cat_name)
  loop
    select id into v_old_cat from public.categories where user_id = p_user_id and name = v_map.old_cat_name limit 1;
    select id into v_new_cat from public.categories where user_id = p_user_id and name = v_map.new_cat_name limit 1;
    if v_old_cat is null or v_new_cat is null then
      continue;
    end if;

    update public.transactions set category_id = v_new_cat where user_id = p_user_id and category_id = v_old_cat;
    update public.budgets set category_id = v_new_cat where user_id = p_user_id and category_id = v_old_cat;
    update public.planned_payments set category_id = v_new_cat where user_id = p_user_id and category_id = v_old_cat;
    update public.templates set category_id = v_new_cat where user_id = p_user_id and category_id = v_old_cat;
    update public.shopping_list_items set category_id = v_new_cat where user_id = p_user_id and category_id = v_old_cat;
  end loop;

  -- 3. Eliminar las 2 subcategorías viejas coladas dentro de "Transporte"
  select id into v_cat_transporte from public.categories where user_id = p_user_id and name = 'Transporte' limit 1;
  if v_cat_transporte is not null then
    delete from public.subcategories
    where user_id = p_user_id
      and category_id = v_cat_transporte
      and name in ('Combustible', 'Transporte Público / Apps');
  end if;

  -- 4. Eliminar definitivamente las 8 categorías viejas (en cascada borra sus subcategorías viejas)
  delete from public.categories
  where user_id = p_user_id
    and name in (
      'Alimentación y Supermercado',
      'Vivienda y Servicios',
      'Compras y Ropa',
      'Ocio y Salidas',
      'Salud y Bienestar',
      'Impuestos y Finanzas',
      'Mascotas',
      'Ingresos y Sueldo'
    );
end;
$$;

-- Ejecutar limpieza en todos los usuarios existentes
do $$
declare
  u record;
begin
  for u in select id from auth.users loop
    perform public.cleanup_legacy_categories_for_user(u.id);
  end loop;
end $$;
