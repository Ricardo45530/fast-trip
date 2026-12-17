create table public.driver_bank_accounts(
 driver_id uuid primary key references public.profiles(id) on delete cascade,
 bank_name text not null check(length(bank_name) between 2 and 100),
 account_holder text not null check(length(account_holder) between 3 and 120),
 account_type text not null check(account_type in ('ahorros','corriente')),
 account_number text not null check(account_number~'^[0-9]{5,30}$'),
 updated_at timestamptz not null default now()
);
alter table public.driver_bank_accounts enable row level security;
revoke all on public.driver_bank_accounts from public,anon,authenticated;
grant select on public.driver_bank_accounts to authenticated;
create policy "driver own bank or admin" on public.driver_bank_accounts for select to authenticated using(driver_id=(select auth.uid()) or (select public.is_approved_admin()));
create table private.ft_trip_bank_snapshot(
 trip_id uuid primary key references public.trips(id) on delete cascade,
 driver_id uuid not null references public.profiles(id),
 bank_name text not null,account_holder text not null,account_type text not null,account_number text not null
);
alter table private.ft_trip_bank_snapshot enable row level security;
revoke all on private.ft_trip_bank_snapshot from public,anon,authenticated;
alter table public.trips add column payment_method text check(payment_method in ('cash','transfer','card')),
 add column payment_confirmed_at timestamptz,
 add column payment_received_amount numeric(10,2) check(payment_received_amount>0),
 add column payment_reference text,
 add column payment_confirmed_by uuid references public.profiles(id),
 add column card_dispatch_authorized_at timestamptz,
 add column card_dispatch_authorized_by uuid references public.profiles(id),
 add column driver_payout_at timestamptz,
 add column driver_payout_reference text,
 add column driver_payout_by uuid references public.profiles(id);
alter table public.adolescent_trip_requests add column payment_method text check(payment_method in ('cash','transfer','card'));
create or replace function private.ft_save_driver_bank(p_bank text,p_holder text,p_type text,p_number text) returns boolean language plpgsql security definer set search_path='' as $$
declare d uuid:=auth.uid();
begin
 if d is null or not exists(select 1 from public.profiles where id=d and role='driver' and status='approved') then raise exception 'Conductor aprobado requerido';end if;
 if length(trim(coalesce(p_bank,''))) not between 2 and 100 or length(trim(coalesce(p_holder,''))) not between 3 and 120 or p_type not in ('ahorros','corriente') or coalesce(p_number,'') !~ '^[0-9]{5,30}$' then raise exception 'Revisa banco, titular, tipo y número de cuenta.';end if;
 perform pg_advisory_xact_lock(hashtextextended(d::text,0));
 if exists(select 1 from public.trips where driver_id=d and status in ('accepted','in_progress')) then raise exception 'Actualiza tu cuenta después de finalizar el viaje activo.';end if;
 insert into public.driver_bank_accounts(driver_id,bank_name,account_holder,account_type,account_number) values(d,trim(p_bank),trim(p_holder),p_type,p_number) on conflict(driver_id) do update set bank_name=excluded.bank_name,account_holder=excluded.account_holder,account_type=excluded.account_type,account_number=excluded.account_number,updated_at=now();return true;
end $$;
revoke all on function private.ft_save_driver_bank(text,text,text,text) from public,anon;
grant execute on function private.ft_save_driver_bank(text,text,text,text) to authenticated;
create or replace function public.ft_save_driver_bank(p_bank text,p_holder text,p_type text,p_number text) returns boolean language sql security invoker set search_path='' as $$select private.ft_save_driver_bank(p_bank,p_holder,p_type,p_number)$$;
revoke all on function public.ft_save_driver_bank(text,text,text,text) from public,anon;
grant execute on function public.ft_save_driver_bank(text,text,text,text) to authenticated;
create or replace function private.ft_require_driver_bank() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.role='driver' and new.is_available and not coalesce(old.is_available,false) and not coalesce(fasttrip_internal.is_review_user(new.id),false) and not exists(select 1 from public.driver_bank_accounts b where b.driver_id=new.id) then raise exception 'Registra tu cuenta bancaria antes de conectarte.';end if;return new;
end $$;
revoke all on function private.ft_require_driver_bank() from public,anon,authenticated;
create trigger ft_require_driver_bank before update of is_available on public.profiles for each row execute function private.ft_require_driver_bank();
create or replace function private.ft_guard_trip_payment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.adolescent_request_id is not null then select r.payment_method into new.payment_method from public.adolescent_trip_requests r where r.id=new.adolescent_request_id and r.passenger_id=new.passenger_id;end if;
  if new.payment_method is null then
   if auth.uid()=new.passenger_id and not coalesce(fasttrip_internal.is_review_user(new.passenger_id),false) then raise exception 'Selecciona efectivo, tarjeta o transferencia antes de solicitar el viaje.';else new.payment_method:='cash';end if;
  end if;
  new.payment_confirmed_at:=null;new.payment_received_amount:=null;new.payment_reference:=null;new.payment_confirmed_by:=null;new.card_dispatch_authorized_at:=null;new.card_dispatch_authorized_by:=null;new.driver_payout_at:=null;new.driver_payout_reference:=null;new.driver_payout_by:=null;
 else
  if new.payment_method is distinct from old.payment_method then raise exception 'El método de pago confirmado no puede cambiarse durante el viaje.';end if;
 end if;
 if new.status in ('accepted','in_progress') and new.driver_id is not null then
  if not coalesce(fasttrip_internal.is_review_user(new.driver_id),false) and not exists(select 1 from public.driver_bank_accounts b where b.driver_id=new.driver_id) then raise exception 'El conductor debe registrar una cuenta bancaria.';end if;
  if new.payment_method='card' and new.card_dispatch_authorized_at is null then raise exception 'Pago con tarjeta: espera autorización de Central FAST TRIP.';end if;
 end if;
 if new.status='completed' and new.payment_method in ('transfer','card') and (new.payment_confirmed_at is null or new.payment_received_amount is null or new.payment_confirmed_by is null) then raise exception 'La transferencia o el cobro con tarjeta debe verificarse antes de finalizar.';end if;
 if new.status='completed' and new.payment_method in ('transfer','card') and new.total_amount is not null and new.payment_received_amount is distinct from new.total_amount then raise exception 'El importe recibido debe coincidir con la tarifa del conductor; el cargo FAST TRIP se paga por separado.';end if;
 return new;
end $$;
revoke all on function private.ft_guard_trip_payment() from public,anon,authenticated;
create trigger ft_guard_trip_payment before insert or update on public.trips for each row execute function private.ft_guard_trip_payment();
create or replace function private.ft_snapshot_trip_bank() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='accepted' and new.driver_id is not null and (tg_op='INSERT' or old.driver_id is distinct from new.driver_id or old.status is distinct from new.status) then
  insert into private.ft_trip_bank_snapshot(trip_id,driver_id,bank_name,account_holder,account_type,account_number) select new.id,b.driver_id,b.bank_name,b.account_holder,b.account_type,b.account_number from public.driver_bank_accounts b where b.driver_id=new.driver_id on conflict(trip_id) do update set driver_id=excluded.driver_id,bank_name=excluded.bank_name,account_holder=excluded.account_holder,account_type=excluded.account_type,account_number=excluded.account_number;
 end if;return new;
end $$;
revoke all on function private.ft_snapshot_trip_bank() from public,anon,authenticated;
create trigger ft_snapshot_trip_bank after insert or update of status,driver_id on public.trips for each row execute function private.ft_snapshot_trip_bank();
create policy "card requests wait for central" on public.trips as restrictive for select to authenticated using(payment_method is distinct from 'card' or card_dispatch_authorized_at is not null or passenger_id=(select auth.uid()) or driver_id=(select auth.uid()) or (select public.is_approved_admin()));
create or replace function private.ft_trip_bank_details(p_trip uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.trips%rowtype; b private.ft_trip_bank_snapshot%rowtype;
begin
 select * into t from public.trips where id=p_trip;
 if not found or not (public.is_approved_admin() or (auth.uid()=t.passenger_id and t.payment_method='transfer' and t.status in ('accepted','in_progress'))) then return null;end if;
 select * into b from private.ft_trip_bank_snapshot where trip_id=t.id;if not found then return null;end if;
 return jsonb_build_object('bank_name',b.bank_name,'holder',b.account_holder,'account_type',b.account_type,'account_number',b.account_number);
end $$;
revoke all on function private.ft_trip_bank_details(uuid) from public,anon;
grant execute on function private.ft_trip_bank_details(uuid) to authenticated;
create or replace function public.ft_trip_bank_details(p_trip uuid) returns jsonb language sql security invoker set search_path='' as $$select private.ft_trip_bank_details(p_trip)$$;
revoke all on function public.ft_trip_bank_details(uuid) from public,anon;
grant execute on function public.ft_trip_bank_details(uuid) to authenticated;
create or replace function private.ft_trip_payment_action(p_trip uuid,p_action text,p_amount numeric,p_reference text) returns boolean language plpgsql security definer set search_path='' as $$
declare t public.trips%rowtype; isadmin boolean:=public.is_approved_admin(); amount numeric:=round(p_amount,2); ref text:=trim(coalesce(p_reference,''));
begin
 if auth.uid() is null then raise exception 'Inicia sesión';end if;
 select * into t from public.trips where id=p_trip for update;if not found then return false;end if;
 if p_action='authorize_card' then
  if not isadmin or t.payment_method<>'card' or t.status not in ('pending','offered') or t.card_dispatch_authorized_at is not null or length(ref)<5 then raise exception 'Solo Central puede autorizar el canal oficial de tarjeta para esta solicitud.';end if;
  update public.trips set card_dispatch_authorized_at=now(),card_dispatch_authorized_by=auth.uid() where id=t.id;
 elsif p_action in ('confirm_transfer','confirm_card','confirm_cash') then
  if t.status<>'in_progress' or t.payment_confirmed_at is not null or amount is null or amount<=0 or amount>100000 or (t.total_amount is not null and amount<>t.total_amount) then raise exception 'Verifica el importe de la tarifa y el estado del viaje; no incluyas el cargo de FAST TRIP.';end if;
  if p_action='confirm_transfer' and (t.payment_method<>'transfer' or auth.uid() is distinct from t.driver_id or not exists(select 1 from private.ft_trip_bank_snapshot where trip_id=t.id) or length(ref)<3) then raise exception 'Solo el conductor asignado puede confirmar una transferencia efectivamente recibida en su cuenta.';end if;
  if p_action='confirm_card' and (t.payment_method<>'card' or not isadmin or t.card_dispatch_authorized_at is null or length(ref)<5) then raise exception 'Solo Administración puede verificar el cobro real por tarjeta en FAST TRIP.';end if;
  if p_action='confirm_cash' and (t.payment_method<>'cash' or auth.uid() is distinct from t.driver_id) then raise exception 'Solo el conductor asignado puede confirmar efectivo.';end if;
  update public.trips set payment_confirmed_at=now(),payment_received_amount=amount,payment_reference=left(ref,250),payment_confirmed_by=auth.uid() where id=t.id;
 elsif p_action='payout_card' then
  if not isadmin or t.payment_method<>'card' or t.status<>'completed' or t.payment_confirmed_at is null or t.driver_payout_at is not null or not exists(select 1 from private.ft_trip_bank_snapshot where trip_id=t.id) or length(ref)<5 or amount is null or amount<>t.payment_received_amount then raise exception 'Confirma la liquidación real a la cuenta registrada del conductor por el importe recibido, sin incluir el cargo de FAST TRIP.';end if;
  update public.trips set driver_payout_at=now(),driver_payout_reference=left(ref,250),driver_payout_by=auth.uid() where id=t.id;
 else raise exception 'Acción no válida';end if;
 return true;
end $$;
revoke all on function private.ft_trip_payment_action(uuid,text,numeric,text) from public,anon;
grant execute on function private.ft_trip_payment_action(uuid,text,numeric,text) to authenticated;
create or replace function public.ft_trip_payment_action(p_trip uuid,p_action text,p_amount numeric,p_reference text) returns boolean language sql security invoker set search_path='' as $$select private.ft_trip_payment_action(p_trip,p_action,p_amount,p_reference)$$;
revoke all on function public.ft_trip_payment_action(uuid,text,numeric,text) from public,anon;
grant execute on function public.ft_trip_payment_action(uuid,text,numeric,text) to authenticated;
create or replace function private.ft_request_teen_payment(p_origin text,p_destination text,p_service text,p_destination_lat double precision,p_destination_lng double precision,p_pickup_lat double precision,p_pickup_lng double precision,p_google_pickup boolean,p_google_destination boolean,p_pet boolean,p_cargo boolean,p_detail text,p_fee_ack boolean,p_method text) returns uuid language plpgsql security definer set search_path='' as $$
declare r uuid;
begin
 if p_method is null or p_method not in ('cash','transfer','card') then raise exception 'Selecciona método de pago.';end if;
 r:=private.ft_request_teen_fee_ack(p_origin,p_destination,p_service,p_destination_lat,p_destination_lng,p_pickup_lat,p_pickup_lng,p_google_pickup,p_google_destination,p_pet,p_cargo,p_detail,p_fee_ack);
 update public.adolescent_trip_requests set payment_method=p_method where id=r and passenger_id=auth.uid();
 update public.whatsapp_notification_outbox set template_parameters=jsonb_set(template_parameters,'{text}',to_jsonb((template_parameters->>'text')||' Método de pago: '||case p_method when 'cash' then 'Efectivo' when 'transfer' then 'Transferencia al conductor' else 'Tarjeta gestionada por FAST TRIP' end||'.')) where dedupe_key='guardian-request:'||r;
 return r;
end $$;
revoke all on function private.ft_request_teen_payment(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean,text) from public,anon;
grant execute on function private.ft_request_teen_payment(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean,text) to authenticated;
create or replace function public.request_adolescent_trip_with_payment(p_origin text,p_destination text,p_service text,p_destination_lat double precision,p_destination_lng double precision,p_pickup_lat double precision,p_pickup_lng double precision,p_google_pickup boolean,p_google_destination boolean,p_pet boolean,p_cargo boolean,p_detail text,p_fee_ack boolean,p_method text) returns uuid language sql security invoker set search_path='' as $$select private.ft_request_teen_payment(p_origin,p_destination,p_service,p_destination_lat,p_destination_lng,p_pickup_lat,p_pickup_lng,p_google_pickup,p_google_destination,p_pet,p_cargo,p_detail,p_fee_ack,p_method)$$;
revoke all on function public.request_adolescent_trip_with_payment(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean,text) from public,anon;
grant execute on function public.request_adolescent_trip_with_payment(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean,text) to authenticated;
alter table public.trips add column card_dispatch_note text;
create or replace function private.ft_trip_payment_action(p_trip uuid,p_action text,p_amount numeric,p_reference text) returns boolean language plpgsql security definer set search_path='' as $$
declare t public.trips%rowtype; isadmin boolean:=public.is_approved_admin(); amount numeric:=round(p_amount,2); ref text:=trim(coalesce(p_reference,''));
begin
 if auth.uid() is null then raise exception 'Inicia sesión';end if;
 select * into t from public.trips where id=p_trip for update;if not found then return false;end if;
 if p_action='authorize_card' then
  if not isadmin or t.payment_method<>'card' or t.status not in ('pending','offered') or t.card_dispatch_authorized_at is not null or length(ref)<5 then raise exception 'Solo Central puede autorizar el canal oficial de tarjeta para esta solicitud.';end if;
  update public.trips set card_dispatch_authorized_at=now(),card_dispatch_authorized_by=auth.uid(),card_dispatch_note=left(ref,250) where id=t.id;
 elsif p_action in ('confirm_transfer','confirm_card','confirm_cash') then
  if t.status<>'in_progress' or t.payment_confirmed_at is not null or amount is null or amount<=0 or amount>100000 or (t.total_amount is not null and amount<>t.total_amount) then raise exception 'Verifica el importe de la tarifa y el estado del viaje; no incluyas el cargo de FAST TRIP.';end if;
  if p_action='confirm_transfer' and (t.payment_method<>'transfer' or auth.uid() is distinct from t.driver_id or not exists(select 1 from private.ft_trip_bank_snapshot where trip_id=t.id) or length(ref)<3) then raise exception 'Solo el conductor asignado puede confirmar una transferencia efectivamente recibida en su cuenta.';end if;
  if p_action='confirm_card' and (t.payment_method<>'card' or not isadmin or t.card_dispatch_authorized_at is null or length(ref)<5) then raise exception 'Solo Administración puede verificar el cobro real por tarjeta en FAST TRIP.';end if;
  if p_action='confirm_cash' and (t.payment_method<>'cash' or auth.uid() is distinct from t.driver_id) then raise exception 'Solo el conductor asignado puede confirmar efectivo.';end if;
  update public.trips set payment_confirmed_at=now(),payment_received_amount=amount,payment_reference=left(ref,250),payment_confirmed_by=auth.uid() where id=t.id;
 elsif p_action='payout_card' then
  if not isadmin or t.payment_method<>'card' or t.status<>'completed' or t.payment_confirmed_at is null or t.driver_payout_at is not null or not exists(select 1 from private.ft_trip_bank_snapshot where trip_id=t.id) or length(ref)<5 or amount is null or amount<>t.payment_received_amount then raise exception 'Confirma la liquidación real a la cuenta registrada del conductor por el importe recibido, sin incluir el cargo de FAST TRIP.';end if;
  update public.trips set driver_payout_at=now(),driver_payout_reference=left(ref,250),driver_payout_by=auth.uid() where id=t.id;
 else raise exception 'Acción no válida';end if;
 return true;
end $$;

create or replace function private.ft_guard_trip_payment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.adolescent_request_id is not null then select r.payment_method into new.payment_method from public.adolescent_trip_requests r where r.id=new.adolescent_request_id and r.passenger_id=new.passenger_id;end if;
  if new.payment_method is null then
   if auth.uid()=new.passenger_id and not coalesce(fasttrip_internal.is_review_user(new.passenger_id),false) then raise exception 'Selecciona efectivo, tarjeta o transferencia antes de solicitar el viaje.';else new.payment_method:='cash';end if;
  end if;
  new.payment_confirmed_at:=null;new.payment_received_amount:=null;new.payment_reference:=null;new.payment_confirmed_by:=null;new.card_dispatch_authorized_at:=null;new.card_dispatch_authorized_by:=null;new.card_dispatch_note:=null;new.driver_payout_at:=null;new.driver_payout_reference:=null;new.driver_payout_by:=null;
 else
  if new.payment_method is distinct from old.payment_method then raise exception 'El método de pago confirmado no puede cambiarse durante el viaje.';end if;
 end if;
 if new.status in ('accepted','in_progress') and new.driver_id is not null then
  if not coalesce(fasttrip_internal.is_review_user(new.driver_id),false) and not exists(select 1 from public.driver_bank_accounts b where b.driver_id=new.driver_id) then raise exception 'El conductor debe registrar una cuenta bancaria.';end if;
  if new.payment_method='card' and new.card_dispatch_authorized_at is null then raise exception 'Pago con tarjeta: espera autorización de Central FAST TRIP.';end if;
 end if;
 if new.status='completed' and new.payment_method in ('transfer','card') and (new.payment_confirmed_at is null or new.payment_received_amount is null or new.payment_confirmed_by is null) then raise exception 'La transferencia o el cobro con tarjeta debe verificarse antes de finalizar.';end if;
 if new.status='completed' and new.payment_method in ('transfer','card') and new.total_amount is not null and new.payment_received_amount is distinct from new.total_amount then raise exception 'El importe recibido debe coincidir con la tarifa del conductor; el cargo FAST TRIP se paga por separado.';end if;
 return new;
end $$;
