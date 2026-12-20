-- Staged only. Apply after the authentication template and billing are verified.
-- The service role alone can call the functions; clients never receive a code or its digest.
create table public.ft_whatsapp_login_challenges(
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 app_role text not null check (app_role in ('driver','passenger')),
 recipient text not null,
 digest text not null check (digest ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '5 minutes'),
 sent_at timestamptz,
 consumed_at timestamptz,
 attempts integer not null default 0 check (attempts between 0 and 5)
);
alter table public.ft_whatsapp_login_challenges enable row level security;
revoke all on public.ft_whatsapp_login_challenges from public,anon,authenticated;
grant select,insert,update,delete on public.ft_whatsapp_login_challenges to service_role;
create index ft_wa_login_user_time on public.ft_whatsapp_login_challenges(user_id,created_at desc);
create index ft_wa_login_time on public.ft_whatsapp_login_challenges(created_at);
create table public.ft_whatsapp_login_sessions(
 session_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 verified_at timestamptz not null default now()
);
alter table public.ft_whatsapp_login_sessions enable row level security;
revoke all on public.ft_whatsapp_login_sessions from public,anon,authenticated;
grant select,insert,update,delete on public.ft_whatsapp_login_sessions to service_role;
-- Explicitly qualify all functions and relations. No security-definer needed for service-role calls.
create function public.ft_wa_login_start(p_email text,p_role text,p_id uuid,p_digest text)
returns text language plpgsql security invoker set search_path='' as $$
declare uid uuid; phone text; digits text;
begin
 if p_role not in ('driver','passenger') or p_id is null or p_digest !~ '^[0-9a-f]{64}$' then return null;end if;
 select u.id, regexp_replace(p.phone,'[^0-9]','','g') into uid,digits
 from auth.users u join public.profiles p on p.id=u.id
 where lower(u.email)=lower(trim(p_email)) and p.role::text=p_role and p.status='approved' and u.email_confirmed_at is not null;
 if uid is null then return null;end if;
 phone:=case when digits ~ '^09[0-9]{8}$' then '593'||substr(digits,2) when digits ~ '^5939[0-9]{8}$' then digits else null end;
 if phone is null or phone='593963171259' then return null;end if;
 perform pg_advisory_xact_lock(7426823);
 if exists(select 1 from public.ft_whatsapp_login_challenges where user_id=uid and created_at>now()-interval '60 seconds')
 or (select count(*) from public.ft_whatsapp_login_challenges where user_id=uid and created_at>now()-interval '15 minutes')>=3
 or (select count(*) from public.ft_whatsapp_login_challenges where recipient=phone and created_at>now()-interval '15 minutes')>=5
 or (select count(*) from public.ft_whatsapp_login_challenges where created_at>now()-interval '1 minute')>=20
 then return null;end if;
 update public.ft_whatsapp_login_challenges set consumed_at=now() where user_id=uid and consumed_at is null;
 insert into public.ft_whatsapp_login_challenges(id,user_id,app_role,recipient,digest) values(p_id,uid,p_role,phone,p_digest);
 return phone;
end $$;
create function public.ft_wa_login_verify(p_id uuid,p_digest text,p_role text)
returns table(account_id uuid,email text) language plpgsql security invoker set search_path='' as $$
declare row_data public.ft_whatsapp_login_challenges%rowtype;
begin
 select * into row_data from public.ft_whatsapp_login_challenges where id=p_id and app_role=p_role for update;
 if not found or row_data.consumed_at is not null or row_data.sent_at is null or row_data.expires_at<=now() or row_data.attempts>=5 then return;end if;
 update public.ft_whatsapp_login_challenges set attempts=attempts+1,
 consumed_at=case when row_data.digest=p_digest or row_data.attempts>=4 then now() else null end
 where id=p_id;
 if row_data.digest<>p_digest then return;end if;
 return query select u.id,u.email::text from auth.users u join public.profiles p on p.id=u.id
 where u.id=row_data.user_id and p.role::text=p_role and p.status='approved' and u.email_confirmed_at is not null
 and row_data.recipient=case when regexp_replace(p.phone,'[^0-9]','','g') ~ '^09[0-9]{8}$' then '593'||substr(regexp_replace(p.phone,'[^0-9]','','g'),2) else regexp_replace(p.phone,'[^0-9]','','g') end;
end $$;
revoke all on function public.ft_wa_login_start(text,text,uuid,text) from public,anon,authenticated;
revoke all on function public.ft_wa_login_verify(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ft_wa_login_start(text,text,uuid,text) to service_role;
grant execute on function public.ft_wa_login_verify(uuid,text,text) to service_role;
-- NOTE: Supabase service_role needs auth.users visibility for invoker functions; use a narrowly
-- privileged non-exposed helper if the hosted role cannot read it. Verify in staging.
-- Schedule periodic deletion of expired challenges once activated; no plaintext code is persisted.
