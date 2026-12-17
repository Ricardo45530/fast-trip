alter table public.trips add column if not exists pet_declared boolean,
 add column if not exists cargo_declared boolean,
 add column if not exists travel_items_detail text,
 add column if not exists items_declared_at timestamptz,
 add column if not exists driver_cancellation_reason text,
 add column if not exists driver_cancelled_at timestamptz;
alter table public.adolescent_trip_requests add column if not exists pet_declared boolean,
 add column if not exists cargo_declared boolean,
 add column if not exists travel_items_detail text,
 add column if not exists items_declared_at timestamptz;
create or replace function private.ft_guard_travel_items() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.driver_cancellation_reason:=null;new.driver_cancelled_at:=null;
  if new.adolescent_request_id is not null then
   select r.pet_declared,r.cargo_declared,r.travel_items_detail,r.items_declared_at into new.pet_declared,new.cargo_declared,new.travel_items_detail,new.items_declared_at from public.adolescent_trip_requests r where r.id=new.adolescent_request_id and r.passenger_id=new.passenger_id;
  end if;
  if new.pet_declared is not null or new.cargo_declared is not null or (auth.uid()=new.passenger_id and new.adolescent_request_id is null and not coalesce(fasttrip_internal.is_review_user(auth.uid()),false)) then
   if new.pet_declared is null or new.cargo_declared is null then raise exception 'Indica si viajas con mascota o carga antes de solicitar el viaje.';end if;
   if (new.pet_declared or new.cargo_declared) and length(trim(coalesce(new.travel_items_detail,''))) not between 3 and 250 then raise exception 'Describe la mascota o carga que llevarás (3 a 250 caracteres).';end if;
   if new.service_type='Encomiendas' and not new.cargo_declared then raise exception 'Declara la encomienda o carga que llevarás.';end if;
   if not new.pet_declared and not new.cargo_declared then new.travel_items_detail:=null;end if;
   new.items_declared_at:=coalesce(new.items_declared_at,now());
   if new.adolescent_request_id is null then new.items_declared_at:=now();end if;
  end if;
 elsif old.items_declared_at is not null and (new.pet_declared is distinct from old.pet_declared or new.cargo_declared is distinct from old.cargo_declared or new.travel_items_detail is distinct from old.travel_items_detail or new.items_declared_at is distinct from old.items_declared_at) then
  raise exception 'La declaración de mascota o carga se confirma antes de solicitar el viaje y no puede cambiarse.';
 end if;
 return new;
end $$;
revoke all on function private.ft_guard_travel_items() from public,anon,authenticated;
create trigger ft_guard_travel_items before insert or update on public.trips for each row execute function private.ft_guard_travel_items();
create or replace function private.ft_request_adolescent_with_items(p_origin text,p_destination text,p_service text,p_destination_lat double precision,p_destination_lng double precision,p_pickup_lat double precision,p_pickup_lng double precision,p_google_pickup boolean,p_google_destination boolean,p_pet boolean,p_cargo boolean,p_detail text) returns uuid language plpgsql security definer set search_path='' as $$
declare r uuid;detail text:=trim(coalesce(p_detail,''));
begin
 if auth.uid() is null or p_pet is null or p_cargo is null or ((p_pet or p_cargo) and length(detail) not between 3 and 250) or (p_service='Encomiendas' and not p_cargo) then raise exception 'Completa la declaración de mascota o carga.';end if;
 r:=public.request_adolescent_trip_with_google(p_origin,p_destination,p_service,p_destination_lat,p_destination_lng,p_pickup_lat,p_pickup_lng,p_google_pickup,p_google_destination);
 update public.adolescent_trip_requests set pet_declared=p_pet,cargo_declared=p_cargo,travel_items_detail=case when p_pet or p_cargo then detail end,items_declared_at=now() where id=r and passenger_id=auth.uid();
 update public.whatsapp_notification_outbox set template_parameters=jsonb_set(template_parameters,'{text}',to_jsonb((template_parameters->>'text')||' Mascota: '||case when p_pet then 'Sí' else 'No' end||'. Carga: '||case when p_cargo then 'Sí' else 'No' end||case when p_pet or p_cargo then '. Detalle: '||detail else '' end)) where dedupe_key='guardian-request:'||r;
 return r;
end $$;
revoke all on function private.ft_request_adolescent_with_items(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text) from public,anon;
grant execute on function private.ft_request_adolescent_with_items(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text) to authenticated;
create or replace function public.request_adolescent_trip_with_items(p_origin text,p_destination text,p_service text,p_destination_lat double precision,p_destination_lng double precision,p_pickup_lat double precision,p_pickup_lng double precision,p_google_pickup boolean,p_google_destination boolean,p_pet boolean,p_cargo boolean,p_detail text) returns uuid language sql security invoker set search_path='' as $$select private.ft_request_adolescent_with_items(p_origin,p_destination,p_service,p_destination_lat,p_destination_lng,p_pickup_lat,p_pickup_lng,p_google_pickup,p_google_destination,p_pet,p_cargo,p_detail)$$;
revoke all on function public.request_adolescent_trip_with_items(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text) from public,anon;
grant execute on function public.request_adolescent_trip_with_items(text,text,text,double precision,double precision,double precision,double precision,boolean,boolean,boolean,boolean,text) to authenticated;
create or replace function private.ft_cancel_undeclared_items(p_trip_id uuid,p_reason text) returns boolean language plpgsql security definer set search_path='' as $$
declare t public.trips%rowtype;reason text;phone text;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='driver' and status='approved') then raise exception 'Conductor aprobado requerido';end if;
 select * into t from public.trips where id=p_trip_id and driver_id=auth.uid() for update;
 if not found or t.status<>'accepted' or t.started_at is not null or t.items_declared_at is null then raise exception 'Solo se permite esta cancelación antes del inicio de un viaje asignado con declaración registrada.';end if;
 if p_reason='pet' and t.pet_declared is false then reason:='El conductor informó que viajas con una mascota que no declaraste antes de solicitar el viaje.';
 elsif p_reason='cargo' and t.cargo_declared is false and t.service_type<>'Encomiendas' then reason:='El conductor informó que llevas carga que no declaraste antes de solicitar el viaje.';
 elsif p_reason='both' and t.pet_declared is false and t.cargo_declared is false and t.service_type<>'Encomiendas' then reason:='El conductor informó que llevas una mascota y carga que no declaraste antes de solicitar el viaje.';
 else raise exception 'El motivo no coincide con la declaración confirmada.';end if;
 update public.trips set status='cancelled',driver_cancellation_reason=reason,driver_cancelled_at=now(),updated_at=now() where id=t.id;
 insert into public.trip_cancellation_requests(trip_id,requester_id,requester_role,reason,status,decided_at,decided_by) values(t.id,auth.uid(),'driver',reason,'approved',now(),auth.uid());
 update public.trip_cancellation_requests set status='approved',decided_at=now(),decided_by=auth.uid() where trip_id=t.id and status='pending';
 select regexp_replace(coalesce(p.phone,''),'[^0-9]','','g') into phone from public.profiles p where p.id=t.passenger_id;
 if phone~'^0[0-9]{9}$' then phone:='593'||substring(phone from 2);end if;
 if phone~'^[1-9][0-9]{7,14}$' and not coalesce(fasttrip_internal.is_review_user(t.passenger_id),false) then
  insert into public.whatsapp_notification_outbox(event_type,recipient_phone,template_name,template_parameters,dedupe_key) values('cancellation_approved',phone,'fast_trip_actualizacion',jsonb_build_object('trip_id',t.id,'text','FAST TRIP: tu viaje ha sido cancelado. '||reason||' Si necesitas viajar, registra los datos correctos y solicita otro viaje. Contacta a DARO si deseas revisar esta decisión.'),'driver-undeclared-items:'||t.id) on conflict do nothing;
 end if;
 return true;
end $$;
revoke all on function private.ft_cancel_undeclared_items(uuid,text) from public,anon;
grant execute on function private.ft_cancel_undeclared_items(uuid,text) to authenticated;
create or replace function public.ft_cancel_undeclared_items(p_trip_id uuid,p_reason text) returns boolean language sql security invoker set search_path='' as $$select private.ft_cancel_undeclared_items(p_trip_id,p_reason)$$;
revoke all on function public.ft_cancel_undeclared_items(uuid,text) from public,anon;
grant execute on function public.ft_cancel_undeclared_items(uuid,text) to authenticated;