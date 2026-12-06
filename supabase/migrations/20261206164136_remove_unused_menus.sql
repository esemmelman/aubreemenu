-- Remove the unused default subjects while preserving any menus that gained links.
lock table public.aubreemenu_items_v1 in share row exclusive mode;

delete from public.aubreemenu_menus_v1 as menu
where menu.name in ('Physical Sciences', 'Culinary')
  and not exists (
    select 1 from public.aubreemenu_items_v1 as item where item.subject = menu.name
  );
