create table public.passenger_company_fees(
 id uuid primary key default gen_random_uuid(),
 passenger_id uuid not null references public.profiles(id),
 source_trip_id uuid not null unique references public.trips(id),
 applied_trip_id uuid unique references public.trips(id),
 amount numeric(8,2) not null default 1 check(amount=1),
 reason text not null,
 status text not null default 'pending' check(status in ('pending','assigned','awaiting_collection','collected','waived')),
 created_at timestamptz not null default now(),
 settled_at timestamptz,
 settled_by uuid references public.profiles(id),
 receiving_account text,
 payment_reference text
);
alter table public.passenger_company_fees enable row level security;
revoke all on public.passenger_company_fees from public,anon,authenticated;
grant select on public.passenger_company_fees to authenticated;
create policy "passenger or administrator reads fees" on public.passenger_company_fees for select to authenticated using(passenger_id=(select auth.uid()) or (select public.is_approved_admin()));
create index on public.passenger_company_fees(passenger_id,status,created_at);
alter table public.trips add column company_fee_amount numeric(8,2) not null default 0 check(company_fee_amount in (0,1)),add column company_fee_acknowledged boolean not null default false;
alter table public.adolescent_trip_requests add column company_fee_acknowledged boolean not null default false;
create or replace function private.ft_company_fee_before_trip() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform pg_advisory_xact_lock(hashtextextended(new.passenger_id::text,726));
  if new.adolescent_request_id is not null then select coalesce(r.company_fee_acknowledged,false) into new.company_fee_acknowledged from public.adolescent_trip_requests r where r.id=new.adolescent_request_id and r.passenger_id=new.passenger_id;end if;
  new.company_fee_amount:=0;
  if exists(select 1 from public.passenger_company_fees f where f.passenger_id=new.passenger_id and f.status='pending') then
   if not coalesce(new.company_fee_acknowledged,false) then raise exception 'Confirma el cargo pendiente de USD 1,00 de FAST TRIP antes de solicitar tu próximo viaje.';end if;
   new.company_fee_amount:=1;
  end if;
 else
  if new.company_fee_acknowledged is distinct from old.company_fee_acknowledged then raise exception 'No se puede modificar la confirmación del cargo.';end if;
  new.company_fee_amount:=coalesce((select f.amount from public.passenger_company_fees f where f.applied_trip_id=old.id and f.status in ('assigned','awaiting_collection','collected')),0);
 end if;
 return new;
end $$;
revoke all on function private.ft_company_fee_before_trip() from public,anon,authenticated;
create trigger ft_company_fee_before_trip before insert or update on public.trips for each row execute function private.ft_company_fee_before_trip();
create or replace function private.ft_company_fee_after_trip() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.company_fee_amount=1 then
   update public.passenger_company_fees set applied_trip_id=new.id,status='assigned' where id=(select id from public.passenger_company_fees where passenger_id=new.passenger_id and status='pending' order by created_at,id limit 1 for update);
  end if;
 else
  perform pg_advisory_xact_lock(hashtextextended(new.passenger_id::text,726));
  if new.status in ('cancelled','rejected','no_driver') and old.status is distinct from new.status then
   update public.passenger_company_fees set status='pending',applied_trip_id=null where applied_trip_id=new.id and status='assigned';
  elsif new.status='completed' and old.status is distinct from new.status then
   update public.passenger_company_fees set status='awaiting_collection' where applied_trip_id=new.id and status='assigned';
  end if;
  if new.status='cancelled' and old.status is distinct from new.status and new.driver_cancelled_at is not null and old.driver_cancelled_at is null and new.driver_cancellation_reason is not null and not coalesce(fasttrip_internal.is_review_user(new.passenger_id),false) then
   insert into public.passenger_company_fees(passenger_id,source_trip_id,reason) values(new.passenger_id,new.id,new.driver_cancellation_reason) on conflict(source_trip_id) do nothing;
  end if;
 end if;
 return new;
end $$;
revoke all on function private.ft_company_fee_after_trip() from public,anon,authenticated;
create trigger ft_company_fee_after_trip after insert or update of status on public.trips for each row execute function private.ft_company_fee_after_trip();
create or replace function private.ft_settle_company_fee(p_id uuid,p_account text,p_reference text,p_waive boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare f public.passenger_company_fees%rowtype;
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración puede validar un depósito o anular un cargo.';end if;
 select * into f from public.passenger_company_fees where id=p_id for update;
 if not found then return false;end if;
 if p_waive is true then
  if f.status not in ('pending','assigned','awaiting_collection') or length(trim(coalesce(p_reference,'')))<5 then raise exception 'Indica el motivo de anulación de un cargo no cobrado.';end if;
  update public.passenger_company_fees set status='waived',settled_by=auth.uid(),settled_at=now(),payment_reference=left(trim(p_reference),250) where id=f.id;
  if f.applied_trip_id is not null then update public.trips set company_fee_amount=0 where id=f.applied_trip_id;end if;
 else
  if f.status<>'awaiting_collection' or p_account not in ('Banco Bolivariano','Banco Guayaquil','Otra cuenta FAST TRIP') or length(trim(coalesce(p_reference,''))) not between 5 and 250 then raise exception 'Verifica el depósito de USD 1,00 y registra la cuenta y referencia del comprobante.';end if;
  update public.passenger_company_fees set status='collected',settled_by=auth.uid(),settled_at=now(),receiving_account=p_account,payment_reference=trim(p_reference) where id=f.id;
 end if;return true;
end $$;
revoke all on function private.ft_settle_company_fee(uuid,text,text,boolean) from public,anon;
grant execute on function private.ft_settle_company_fee(uuid,text,text,boolean) to authenticated;
create or replace function public.ft_settle_company_fee(p_id uuid,p_account text,p_reference text,p_waive boolean) returns boolean language sql security invoker set search_path='' as $$select private.ft_settle_company_fee(p_id,p_account,p_reference,p_waive)$$;
revoke all on function public.ft_settle_company_fee(uuid,text,text,boolean) from public,anon;
grant execute on function public.ft_settle_company_fee(uuid,text,text,boolean) to authenticated;
create or replace function private.ft_request_teen_fee_ack(p_origin text,p_destination text,p_service text,p_destination_lat double precision,p_destination_lng double precision,p_pickup_lat double precision,p_pickup_lng double precision,p_google_pickup boolean,p_google_destination boolean,p_pet boolean,p_cargo boolean,p_detail text,p_fee_ack boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare r uuid;
begin
 if auth.uid() is null then raise exception 'Inicia sesión';end if;
 if exists(select 1 from public.passenger_company_fees where passenger_id=auth.uid() and status='pending') and not coalesce(p_fee_ack,false) then raise exception 'Confirma el cargo pendiente de USD 1,00.';end if;
 r:=private.ft_request_adolescent_with_items(p_origin,p_destination,p_service,p_destination_lat,p_destination_lng,p_pickup_lat,p_pickup_lng,p_google_pickup,p_google_destination,p_pet,p_cargo,p_detail);
 update public.adolescent_trip_requests set company_fee_acknowledged=coalesce(p_fee_ack,false) where id=r and passenger_id=auth.uid();
 if p_fee_ack then update public.whatsapp_notification_outbox set template_parameters=jsonb_set(template_parameters,'{text}',to_jsonb((template_parameters->>'text')||' Cargo pendiente de USD 1,00 a favor de FAST TRIP, separado de la tarifa del conductor.')) where dedupe_key='guardian-request:'||r;end if;
 return r;
end $$;
revoke all on function private.ft_request_teen_fee_ack(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean) from public,anon;
grant execute on function private.ft_request_teen_fee_ack(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean) to authenticated;
create or replace function public.request_adolescent_trip_with_items_and_fee(p_origin text,p_destination text,p_service text,p_destination_lat double precision,p_destination_lng double precision,p_pickup_lat double precision,p_pickup_lng double precision,p_google_pickup boolean,p_google_destination boolean,p_pet boolean,p_cargo boolean,p_detail text,p_fee_ack boolean) returns uuid language sql security invoker set search_path='' as $$select private.ft_request_teen_fee_ack(p_origin,p_destination,p_service,p_destination_lat,p_destination_lng,p_pickup_lat,p_pickup_lng,p_google_pickup,p_google_destination,p_pet,p_cargo,p_detail,p_fee_ack)$$;
revoke all on function public.request_adolescent_trip_with_items_and_fee(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean) from public,anon;
grant execute on function public.request_adolescent_trip_with_items_and_fee(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text,boolean) to authenticated;
create or replace function private.ft_company_fee_before_trip() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform pg_advisory_xact_lock(hashtextextended(new.passenger_id::text,726));
  if new.adolescent_request_id is not null then select coalesce(r.company_fee_acknowledged,false) into new.company_fee_acknowledged from public.adolescent_trip_requests r where r.id=new.adolescent_request_id and r.passenger_id=new.passenger_id;end if;
  new.company_fee_amount:=0;
  if exists(select 1 from public.passenger_company_fees f where f.passenger_id=new.passenger_id and f.status='pending') then
   if not coalesce(new.company_fee_acknowledged,false) then raise exception 'Confirma el cargo pendiente de USD 1,00 de FAST TRIP antes de solicitar tu próximo viaje.';end if;
   new.company_fee_amount:=1;
  end if;
 else
  if new.company_fee_acknowledged is distinct from old.company_fee_acknowledged then raise exception 'No se puede modificar la confirmación del cargo.';end if;
  new.company_fee_amount:=case when new.status in ('cancelled','rejected','no_driver') then 0 else coalesce((select f.amount from public.passenger_company_fees f where f.applied_trip_id=old.id and f.status in ('assigned','awaiting_collection','collected')),0) end;
 end if;
 return new;
end $$;

CREATE OR REPLACE FUNCTION private.ft_cancel_undeclared_items(p_trip_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.trips%rowtype;reason text;phone text;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='driver' and status='approved') then raise exception 'Conductor aprobado requerido';end if;
 select * into t from public.trips where id=p_trip_id and driver_id=auth.uid() for update;
 if not found or t.status<>'accepted' or t.started_at is not null or t.items_declared_at is null then raise exception 'Solo se permite esta cancelación antes del inicio de un viaje asignado con declaración registrada.';end if;
 if p_reason='pet' and t.pet_declared is false then reason:='El conductor informó que viajas con una mascota que no declaraste antes de solicitar el viaje.';
 elsif p_reason='cargo' and t.cargo_declared is false and t.service_type<>'Encomiendas' then reason:='El conductor informó que llevas carga que no declaraste antes de solicitar el viaje.';
 elsif p_reason='both' and t.pet_declared is false and t.cargo_declared is false and t.service_type<>'Encomiendas' then reason:='El conductor informó que llevas una mascota y carga que no declaraste antes de solicitar el viaje.';
 else raise exception 'El motivo no coincide con la declaración confirmada.';end if;
 if not coalesce(fasttrip_internal.is_review_user(t.passenger_id),false) then reason:=reason||' Se agregarán USD 1,00 a tu próximo pedido de viaje, a favor de FAST TRIP y separados de la tarifa del conductor. Puedes consultar o solicitar revisión a DARO.';end if;
 update public.trips set status='cancelled',driver_cancellation_reason=reason,driver_cancelled_at=now(),updated_at=now() where id=t.id;
 insert into public.trip_cancellation_requests(trip_id,requester_id,requester_role,reason,status,decided_at,decided_by) values(t.id,auth.uid(),'driver',reason,'approved',now(),auth.uid());
 update public.trip_cancellation_requests set status='approved',decided_at=now(),decided_by=auth.uid() where trip_id=t.id and status='pending';
 select regexp_replace(coalesce(p.phone,''),'[^0-9]','','g') into phone from public.profiles p where p.id=t.passenger_id;
 if phone~'^0[0-9]{9}$' then phone:='593'||substring(phone from 2);end if;
 if phone~'^[1-9][0-9]{7,14}$' and not coalesce(fasttrip_internal.is_review_user(t.passenger_id),false) then
  insert into public.whatsapp_notification_outbox(event_type,recipient_phone,template_name,template_parameters,dedupe_key) values('cancellation_approved',phone,'fast_trip_actualizacion',jsonb_build_object('trip_id',t.id,'text','FAST TRIP: tu viaje ha sido cancelado. '||reason||' Si necesitas viajar, registra los datos correctos y solicita otro viaje. Contacta a DARO si deseas revisar esta decisión.'),'driver-undeclared-items:'||t.id) on conflict do nothing;
 end if;
 return true;
end $function$
;