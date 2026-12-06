alter table public.aubreemenu_menus_v1 add column sort_order integer;
alter table public.aubreemenu_items_v1 add column sort_order integer;

create function public.aubreemenu_reorder_v1(p_menu_id uuid, p_ids uuid[])
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  menu_name text;
  entry_count integer := coalesce(cardinality(p_ids), 0);
begin
  if entry_count < 2 or entry_count <> (select count(distinct id) from unnest(p_ids) as ids(id)) then
    return false;
  end if;

  if p_menu_id is null then
    lock table public.aubreemenu_menus_v1 in share row exclusive mode;
    if entry_count <> (select count(*) from public.aubreemenu_menus_v1)
       or entry_count <> (select count(*) from public.aubreemenu_menus_v1 where id = any(p_ids)) then
      return false;
    end if;

    update public.aubreemenu_menus_v1 as menu
    set sort_order = ordering.ordinal
    from unnest(p_ids) with ordinality as ordering(id, ordinal)
    where menu.id = ordering.id;
  else
    lock table public.aubreemenu_items_v1 in share row exclusive mode;
    select name into menu_name from public.aubreemenu_menus_v1 where id = p_menu_id;
    if menu_name is null
       or entry_count <> (select count(*) from public.aubreemenu_items_v1 where subject = menu_name)
       or entry_count <> (select count(*) from public.aubreemenu_items_v1 where subject = menu_name and id = any(p_ids)) then
      return false;
    end if;

    update public.aubreemenu_items_v1 as item
    set sort_order = ordering.ordinal
    from unnest(p_ids) with ordinality as ordering(id, ordinal)
    where item.subject = menu_name and item.id = ordering.id;
  end if;
  return true;
end;
$$;

revoke all on function public.aubreemenu_reorder_v1(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.aubreemenu_reorder_v1(uuid, uuid[]) to service_role;
