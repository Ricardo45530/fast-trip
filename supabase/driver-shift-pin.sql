create table private.ft_driver_shift_pins(driver_id uuid primary key references public.profiles(id) on delete cascade,pin_hash text,failed_attempts integer not null default 0,locked_until timestamptz,updated_at timestamptz not null default now());
alter table private.ft_driver_shift_pins enable row level security; revoke all on private.ft_driver_shift_pins from public,anon,authenticated;
create table private.ft_driver_pin_proofs(driver_id uuid primary key references public.profiles(id) on delete cascade,session_id uuid not null,transaction_id xid8 not null);
alter table private.ft_driver_pin_proofs enable row level security; revoke all on private.ft_driver_pin_proofs from public,anon,authenticated;
create or replace function private.ft_require_shift_selfie() returns trigger language plpgsql security definer set search_path='' as $$
declare proof uuid;
begin
if new.role='driver' and new.is_available and not coalesce(old.is_available,false) and not coalesce(fasttrip_internal.is_review_user(new.id),false) then
delete from private.ft_driver_pin_proofs where driver_id=new.id and session_id=nullif(auth.jwt()->>'session_id','')::uuid and transaction_id=pg_current_xact_id() returning driver_id into proof;
if proof is null then raise exception 'Introduce tu PIN personal para conectarte. Actualiza la aplicación si no aparece.';end if;
end if;return new;end $$;
create function public.ft_driver_shift_pin(p_action text,p_pin text default null,p_password text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();sid uuid:=nullif(auth.jwt()->>'session_id','')::uuid;rec private.ft_driver_shift_pins%rowtype;account_hash text;ok boolean;
begin
if uid is null or sid is null or not exists(select 1 from auth.sessions where id=sid and user_id=uid) or not exists(select 1 from public.profiles where id=uid and role='driver' and status='approved') or not exists(select 1 from public.ft_driver_operational_approvals where driver_id=uid) then return jsonb_build_object('ok',false,'message','Conductor no habilitado o sesión vencida.');end if;
if p_action not in ('status','setup','reset','connect') or p_action is null then return jsonb_build_object('ok',false,'message','Operación inválida.');end if;
if p_action='status' then select * into rec from private.ft_driver_shift_pins where driver_id=uid;return jsonb_build_object('ok',true,'configured',rec.pin_hash is not null,'locked_until',case when rec.locked_until>now() then rec.locked_until else null end);end if;
if p_pin is null or p_pin !~ '^[0-9]{6}$' then return jsonb_build_object('ok',false,'message','Introduce seis dígitos.');end if;
insert into private.ft_driver_shift_pins(driver_id) values(uid) on conflict do nothing;
select * into rec from private.ft_driver_shift_pins where driver_id=uid for update;
if rec.locked_until>now() then return jsonb_build_object('ok',false,'message','Demasiados intentos. Espera 15 minutos.');end if;
if rec.locked_until is not null then rec.failed_attempts:=0;end if;
if p_action in ('setup','reset') then
if p_action='setup' and rec.pin_hash is not null then return jsonb_build_object('ok',false,'message','Ya tienes PIN.');end if;
if p_pin in ('000000','111111','222222','333333','444444','555555','666666','777777','888888','999999','123456','654321','012345','123123','121212') then return jsonb_build_object('ok',false,'message','Elige un PIN menos fácil de adivinar.');end if;
select encrypted_password into account_hash from auth.users where id=uid;
ok:=p_password is not null and octet_length(p_password) between 1 and 72 and account_hash like '$2%' and extensions.crypt(p_password,account_hash)=account_hash;
else
if rec.pin_hash is null then return jsonb_build_object('ok',false,'message','Primero crea tu PIN personal.');end if;
ok:=extensions.crypt(p_pin,rec.pin_hash)=rec.pin_hash;end if;
if not coalesce(ok,false) then update private.ft_driver_shift_pins set failed_attempts=rec.failed_attempts+1,locked_until=case when rec.failed_attempts+1>=5 then now()+interval '15 minutes' else null end where driver_id=uid;return jsonb_build_object('ok',false,'message',case when rec.failed_attempts+1>=5 then 'Acceso temporalmente bloqueado durante 15 minutos.' else 'PIN o contraseña incorrectos.' end);end if;
if p_action in ('setup','reset') then update private.ft_driver_shift_pins set pin_hash=extensions.crypt(p_pin,extensions.gen_salt('bf',11)),failed_attempts=0,locked_until=null,updated_at=now() where driver_id=uid;return jsonb_build_object('ok',true,'configured',true);end if;
update private.ft_driver_shift_pins set failed_attempts=0,locked_until=null where driver_id=uid;
insert into private.ft_driver_pin_proofs values(uid,sid,pg_current_xact_id()) on conflict(driver_id) do update set session_id=excluded.session_id,transaction_id=excluded.transaction_id;
ok:=public.set_driver_availability(true);
delete from private.ft_driver_pin_proofs where driver_id=uid;
if not ok then return jsonb_build_object('ok',false,'message','No se autorizó la jornada. Revisa tu habilitación y pagos.');end if;return jsonb_build_object('ok',true,'connected',true);end $$;
revoke all on function public.ft_driver_shift_pin(text,text,text) from public,anon,authenticated;
grant execute on function public.ft_driver_shift_pin(text,text,text) to authenticated;