alter table public.driver_bank_accounts add column interbank_fee_accepted_at timestamptz;
alter table private.ft_trip_bank_snapshot add column interbank_fee_accepted_at timestamptz;
alter table public.trips add column driver_payout_fee numeric(10,2) check(driver_payout_fee>=0),
 add column driver_payout_net numeric(10,2) check(driver_payout_net>0),
 add column driver_payout_source_bank text;
create or replace function private.ft_save_driver_bank_terms(p_bank text,p_holder text,p_type text,p_number text,p_ack boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare d uuid:=auth.uid();bank text:=trim(coalesce(p_bank,''));pichincha boolean;
begin
 if d is null or not exists(select 1 from public.profiles where id=d and role='driver' and status='approved') then raise exception 'Conductor aprobado requerido';end if;
 if length(bank) not between 2 and 100 or length(trim(coalesce(p_holder,''))) not between 3 and 120 or p_type not in ('ahorros','corriente') or coalesce(p_number,'') !~ '^[0-9]{5,30}$' then raise exception 'Revisa banco, titular, tipo y número de cuenta.';end if;
 pichincha:=regexp_replace(lower(bank),'[^a-z0-9]+','','g') in ('bancopichincha','pichincha','bancopichinchaca');
 if pichincha then bank:='Banco Pichincha';elsif not coalesce(p_ack,false) then raise exception 'Debes aceptar que la comisión interbancaria realmente cobrada por Banco Pichincha se descontará de tus liquidaciones de FAST TRIP.';end if;
 perform pg_advisory_xact_lock(hashtextextended(d::text,0));
 if exists(select 1 from public.trips where driver_id=d and status in ('accepted','in_progress')) then raise exception 'Actualiza tu cuenta después de finalizar el viaje activo.';end if;
 insert into public.driver_bank_accounts(driver_id,bank_name,account_holder,account_type,account_number,interbank_fee_accepted_at) values(d,bank,trim(p_holder),p_type,p_number,case when not pichincha then now() end) on conflict(driver_id) do update set bank_name=excluded.bank_name,account_holder=excluded.account_holder,account_type=excluded.account_type,account_number=excluded.account_number,interbank_fee_accepted_at=excluded.interbank_fee_accepted_at,updated_at=now();return true;
end $$;
revoke all on function private.ft_save_driver_bank_terms(text,text,text,text,boolean) from public,anon;
grant execute on function private.ft_save_driver_bank_terms(text,text,text,text,boolean) to authenticated;
create or replace function public.ft_save_driver_bank_with_terms(p_bank text,p_holder text,p_type text,p_number text,p_ack boolean) returns boolean language sql security invoker set search_path='' as $$select private.ft_save_driver_bank_terms(p_bank,p_holder,p_type,p_number,p_ack)$$;
revoke all on function public.ft_save_driver_bank_with_terms(text,text,text,text,boolean) from public,anon;
grant execute on function public.ft_save_driver_bank_with_terms(text,text,text,text,boolean) to authenticated;
create or replace function private.ft_save_driver_bank(p_bank text,p_holder text,p_type text,p_number text) returns boolean language sql security definer set search_path='' as $$select private.ft_save_driver_bank_terms(p_bank,p_holder,p_type,p_number,false)$$;
CREATE OR REPLACE FUNCTION private.ft_snapshot_trip_bank()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.status='accepted' and new.driver_id is not null and (tg_op='INSERT' or old.driver_id is distinct from new.driver_id or old.status is distinct from new.status) then
  insert into private.ft_trip_bank_snapshot(trip_id,driver_id,bank_name,account_holder,account_type,account_number,interbank_fee_accepted_at) select new.id,b.driver_id,b.bank_name,b.account_holder,b.account_type,b.account_number,b.interbank_fee_accepted_at from public.driver_bank_accounts b where b.driver_id=new.driver_id on conflict(trip_id) do update set driver_id=excluded.driver_id,bank_name=excluded.bank_name,account_holder=excluded.account_holder,account_type=excluded.account_type,account_number=excluded.account_number,interbank_fee_accepted_at=excluded.interbank_fee_accepted_at;
 end if;return new;
end $function$
;
CREATE OR REPLACE FUNCTION private.ft_trip_bank_details(p_trip uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.trips%rowtype; b private.ft_trip_bank_snapshot%rowtype;
begin
 select * into t from public.trips where id=p_trip;
 if not found or not (public.is_approved_admin() or (auth.uid()=t.passenger_id and t.payment_method='transfer' and t.status in ('accepted','in_progress'))) then return null;end if;
 select * into b from private.ft_trip_bank_snapshot where trip_id=t.id;if not found then return null;end if;
 return jsonb_build_object('bank_name',b.bank_name,'holder',b.account_holder,'account_type',b.account_type,'account_number',b.account_number,'is_pichincha',b.bank_name='Banco Pichincha','interbank_fee_accepted',b.interbank_fee_accepted_at is not null);
end $function$
;
CREATE OR REPLACE FUNCTION private.ft_trip_payment_action(p_trip uuid, p_action text, p_amount numeric, p_reference text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  raise exception 'Utiliza la liquidación actualizada con desglose de comisión interbancaria.';
 else raise exception 'Acción no válida';end if;
 return true;
end $function$
;
create or replace function private.ft_settle_card_payout_with_fee(p_trip uuid,p_fee numeric,p_reference text) returns boolean language plpgsql security definer set search_path='' as $$
declare t public.trips%rowtype;b private.ft_trip_bank_snapshot%rowtype;fee numeric:=round(p_fee,2);ref text:=trim(coalesce(p_reference,''));
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración';end if;
 select * into t from public.trips where id=p_trip for update;
 if not found or t.payment_method<>'card' or t.status<>'completed' or t.payment_confirmed_at is null or t.driver_payout_at is not null or length(ref) not between 5 and 250 or fee is null or fee<0 or fee>=t.payment_received_amount then raise exception 'Revisa la liquidación y la comisión real del banco.';end if;
 select * into b from private.ft_trip_bank_snapshot where trip_id=t.id;if not found then raise exception 'No hay cuenta registrada para este viaje.';end if;
 if b.bank_name='Banco Pichincha' and fee<>0 then raise exception 'No se descuenta comisión interbancaria a una cuenta Banco Pichincha.';end if;
 if b.bank_name<>'Banco Pichincha' and fee>0 and b.interbank_fee_accepted_at is null then raise exception 'El conductor no aceptó la comisión antes de este viaje.';end if;
 update public.trips set driver_payout_at=now(),driver_payout_reference=ref,driver_payout_by=auth.uid(),driver_payout_fee=fee,driver_payout_net=t.payment_received_amount-fee,driver_payout_source_bank='Banco Pichincha' where id=t.id;
 return true;
end $$;
revoke all on function private.ft_settle_card_payout_with_fee(uuid,numeric,text) from public,anon;
grant execute on function private.ft_settle_card_payout_with_fee(uuid,numeric,text) to authenticated;
create or replace function public.ft_settle_card_payout_with_fee(p_trip uuid,p_fee numeric,p_reference text) returns boolean language sql security invoker set search_path='' as $$select private.ft_settle_card_payout_with_fee(p_trip,p_fee,p_reference)$$;
revoke all on function public.ft_settle_card_payout_with_fee(uuid,numeric,text) from public,anon;
grant execute on function public.ft_settle_card_payout_with_fee(uuid,numeric,text) to authenticated;