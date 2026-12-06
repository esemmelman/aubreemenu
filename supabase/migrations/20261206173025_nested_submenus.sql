alter table public.aubreemenu_menus_v1
 add column parent_menu_id uuid references public.aubreemenu_menus_v1(id) on delete cascade;

create index aubreemenu_menus_parent_idx on public.aubreemenu_menus_v1(parent_menu_id);

-- Reorder the submenus and links of a single screen together.
create or replace function public.aubreemenu_reorder_v1(p_menu_id uuid, p_ids uuid[])
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  menu_name text;
  entry_count integer := coalesce(cardinality(p_ids), 0);
  total_count integer;
  matched_count integer;
begin
  if entry_count < 2 or entry_count <> (select count(distinct id) from unnest(p_ids) as ids(id)) then
    return false;
  end if;

  lock table public.aubreemenu_menus_v1 in share row exclusive mode;
  if p_menu_id is not null then
    lock table public.aubreemenu_items_v1 in share row exclusive mode;
    select name into menu_name from public.aubreemenu_menus_v1 where id = p_menu_id;
    if not found then
      return false;
    end if;
  end if;

  select count(*), count(*) filter (where id = any(p_ids))
    into total_count, matched_count
  from (
    select id from public.aubreemenu_menus_v1 where parent_menu_id is not distinct from p_menu_id
    union all
    select id from public.aubreemenu_items_v1 where subject = menu_name
  ) as entries;

  if entry_count <> total_count or entry_count <> matched_count then
    return false;
  end if;

  update public.aubreemenu_menus_v1 as menu
  set sort_order = ordering.ordinal
  from unnest(p_ids) with ordinality as ordering(id, ordinal)
  where menu.id = ordering.id and menu.parent_menu_id is not distinct from p_menu_id;

  if menu_name is not null then
    update public.aubreemenu_items_v1 as item
    set sort_order = ordering.ordinal
    from unnest(p_ids) with ordinality as ordering(id, ordinal)
    where item.id = ordering.id and item.subject = menu_name;
  end if;
  return true;
end;
$$;
