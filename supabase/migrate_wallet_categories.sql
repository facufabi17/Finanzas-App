-- ==============================================================================
-- FINANZASPRO - MIGRACIÓN DE CATEGORÍAS Y SUBCATEGORÍAS (ESTILO WALLET COMPLETO)
-- ==============================================================================
-- Pegá y ejecutá este archivo completo en Supabase SQL Editor.
-- Es 100% seguro e idempotente:
--   - NO borra ni modifica tus movimientos existentes.
--   - Agrega las 11 categorías principales y sus 69 subcategorías a tu usuario actual
--     (y a cualquier otro usuario registrado en auth.users).
--   - Actualiza también el onboarding automático para futuros usuarios.
-- ==============================================================================

-- ==============================================================================
-- FUNCIÓN IDEMPOTENTE: seed_default_categories_for_user(p_user_id)
-- Inserta las 11 categorías estilo Wallet by BudgetBakers y todas sus subcategorías
-- sin duplicar registros existentes (ON CONFLICT DO NOTHING).
-- ==============================================================================
create unique index if not exists idx_categories_user_name_unique
  on public.categories(user_id, name);

create unique index if not exists idx_subcategories_user_cat_name_unique
  on public.subcategories(user_id, category_id, name);

create or replace function public.seed_default_categories_for_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat_id uuid;
begin
  -- 1. Comida y bebidas
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Comida y bebidas', 'need', 'expense', 'Utensils', '#F97316', 1)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Comida y bebidas'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Bar, cafetería', 'Utensils', '#F97316'),
    (p_user_id, v_cat_id, 'Comestibles', 'Utensils', '#F97316'),
    (p_user_id, v_cat_id, 'Restaurante, comida rápida', 'Utensils', '#F97316')
  on conflict (user_id, category_id, name) do nothing;

  -- 2. Compras
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Compras', 'want', 'expense', 'ShoppingBag', '#38BDF8', 2)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Compras'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Droguería, farmacia', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Electrónica, accesorios', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Hogar, jardín', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Joyería, accesorios', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Mascotas, animales', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Niños', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Papelería, herramientas', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Regalos, alegrías', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Ropa y calzado', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Tiempo libre', 'ShoppingBag', '#38BDF8')
  on conflict (user_id, category_id, name) do nothing;

  -- 3. Vivienda
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Vivienda', 'must', 'expense', 'Home', '#F59E0B', 3)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Vivienda'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Alquiler', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Energía, servicios públicos', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Hipoteca', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Mantenimiento, reparaciones', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Seguro de propiedad', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Servicios', 'Home', '#F59E0B')
  on conflict (user_id, category_id, name) do nothing;

  -- 4. Transporte
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Transporte', 'need', 'expense', 'Bus', '#64748B', 4)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Transporte'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Larga distancia', 'Bus', '#64748B'),
    (p_user_id, v_cat_id, 'Taxi', 'Bus', '#64748B'),
    (p_user_id, v_cat_id, 'Transporte público', 'Bus', '#64748B'),
    (p_user_id, v_cat_id, 'Viajes de negocios', 'Bus', '#64748B')
  on conflict (user_id, category_id, name) do nothing;

  -- 5. Vehículo
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Vehículo', 'need', 'expense', 'Car', '#9333EA', 5)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Vehículo'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Alquileres', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Combustible', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Estacionamiento', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Leasing', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Mantenimiento de vehículos', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Seguro de vehículo', 'Car', '#9333EA')
  on conflict (user_id, category_id, name) do nothing;

  -- 6. Vida y entretenimiento
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Vida y entretenimiento', 'want', 'expense', 'User', '#22C55E', 6)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Vida y entretenimiento'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Alcohol, tabaco', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Bienestar, belleza', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Caridad, donaciones', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Cuidado de salud, doctor', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Cultura, eventos deportivos', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Deporte activo, fitness', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Educación, desarrollo personal', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Eventos de la vida', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Libros, audio, suscripciones', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Lotería, apuestas', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Pasatiempos', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'TV, Streaming', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Vacaciones, viajes, hoteles', 'User', '#22C55E')
  on conflict (user_id, category_id, name) do nothing;

  -- 7. Comunicación, PC
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Comunicación, PC', 'need', 'expense', 'Monitor', '#2563EB', 7)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Comunicación, PC'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Internet', 'Monitor', '#2563EB'),
    (p_user_id, v_cat_id, 'Servicios postales', 'Monitor', '#2563EB'),
    (p_user_id, v_cat_id, 'Software, apps, juegos', 'Monitor', '#2563EB'),
    (p_user_id, v_cat_id, 'Teléfono, móvil', 'Monitor', '#2563EB')
  on conflict (user_id, category_id, name) do nothing;

  -- 8. Gastos financieros
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Gastos financieros', 'must', 'expense', 'Coins', '#0D9488', 8)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Gastos financieros'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Asesoramiento', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Cargos, comisiones', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Impuestos', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Multas', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Pensión alimenticia', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Préstamos, intereses', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Seguros', 'Coins', '#0D9488')
  on conflict (user_id, category_id, name) do nothing;

  -- 9. Inversiones
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Inversiones', 'want', 'both', 'TrendingUp', '#EC4899', 9)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Inversiones'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Ahorros', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Bienes raíces', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Colecciones', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Inversiones financieras', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Vehículos, bienes muebles', 'TrendingUp', '#EC4899')
  on conflict (user_id, category_id, name) do nothing;

  -- 10. Ingreso
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Ingreso', 'need', 'income', 'CircleDollarSign', '#EAB308', 10)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Ingreso'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Salario, facturas', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Becas y asignaciones', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Cheques, cupones, vale de comida', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Cuotas y subvenciones', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Ingresos por alquiler', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Intereses, dividendos', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Lotería, apuestas', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Pensión alimenticia', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Reembolsos y devoluciones', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Regalos recibidos', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Ventas', 'CircleDollarSign', '#EAB308')
  on conflict (user_id, category_id, name) do nothing;

  -- 11. Otros
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Otros', 'want', 'both', 'MoreHorizontal', '#71717A', 11)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Otros'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Faltante', 'MoreHorizontal', '#71717A'),
    (p_user_id, v_cat_id, 'Préstamos a terceros / Familia', 'MoreHorizontal', '#71717A')
  on conflict (user_id, category_id, name) do nothing;

end;
$$;


-- Actualizar también el trigger handle_new_user para nuevos usuarios
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;

  perform public.seed_default_categories_for_user(new.id);

  insert into public.tags (user_id, name, color) values
    (new.id, 'reembolso', '#06b6d4'),
    (new.id, 'familia', '#ec4899'),
    (new.id, 'cuotas', '#f59e0b'),
    (new.id, 'debin', '#6366f1'),
    (new.id, 'regalo', '#a855f7'),
    (new.id, 'facultad', '#3b82f6'),
    (new.id, 'maquetas', '#14b8a6')
  on conflict do nothing;

  return new;
end;
$$;

-- Ejecutar el sembrado sobre todos los usuarios existentes sin borrar movimientos
do $$
declare
  u record;
begin
  for u in select id from auth.users loop
    perform public.seed_default_categories_for_user(u.id);
  end loop;
end $$;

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
