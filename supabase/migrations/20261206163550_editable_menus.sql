create table public.aubreemenu_menus_v1 (
 id uuid primary key default gen_random_uuid(),
 name text not null unique check (name = trim(name) and length(name) between 1 and 160),
 position bigint generated always as identity
);

alter table public.aubreemenu_menus_v1 enable row level security;
revoke all on public.aubreemenu_menus_v1 from anon, authenticated;
grant select, insert, update, delete on public.aubreemenu_menus_v1 to service_role;

insert into public.aubreemenu_menus_v1(name)
values ('Spanish'), ('English'), ('Physical Sciences'), ('U.S. History'), ('Culinary');

-- Keep item identities and URLs. Renaming a menu updates its linked items atomically.
alter table public.aubreemenu_items_v1
 drop constraint aubreemenu_items_v1_subject_check,
 add constraint aubreemenu_items_v1_menu_fkey foreign key (subject)
 references public.aubreemenu_menus_v1(name) on update cascade on delete cascade;
