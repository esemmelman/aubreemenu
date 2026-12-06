create table public.aubreemenu_admin_sessions_v1 (
 token_hash text primary key,
 credential_salt text not null,
 expires_at timestamptz not null default (now() + interval '90 days')
);

create index aubreemenu_admin_sessions_expiry_idx on public.aubreemenu_admin_sessions_v1(expires_at);
alter table public.aubreemenu_admin_sessions_v1 enable row level security;
revoke all on public.aubreemenu_admin_sessions_v1 from anon, authenticated;
grant select, insert, update, delete on public.aubreemenu_admin_sessions_v1 to service_role;

create function public.aubreemenu_rotate_passcode_v1(
 p_old_hash text, p_salt text, p_hash text, p_session_hash text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
 update public.aubreemenu_admin_v1
 set salt = p_salt, hash = p_hash
 where id = 1 and hash = p_old_hash;
 if not found then
  return false;
 end if;

 update public.aubreemenu_admin_sessions_v1
 set credential_salt = p_salt
 where token_hash = p_session_hash and expires_at > now();

 delete from public.aubreemenu_admin_sessions_v1 where credential_salt <> p_salt;
 return true;
end;
$$;

revoke all on function public.aubreemenu_rotate_passcode_v1(text, text, text, text) from public, anon, authenticated;
grant execute on function public.aubreemenu_rotate_passcode_v1(text, text, text, text) to service_role;
