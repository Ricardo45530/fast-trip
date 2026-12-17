alter table public.trips add column if not exists destination_reference text,
 add column if not exists destination_confirmed_at timestamptz;
create or replace function private.ft_guard_confirmed_destination()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.destination_confirmed_at is not null or (auth.uid()=new.passenger_id and new.adolescent_request_id is null and not coalesce(fasttrip_internal.is_review_user(auth.uid()),false)) then
   if new.destination_confirmed_at is null then raise exception 'Confirma el destino desde la versión actualizada de FAST TRIP antes de solicitar el viaje.';end if;
   if new.destination_lat is null or new.destination_lng is null or new.destination_lat not between -90 and 90 or new.destination_lng not between -180 and 180 or length(trim(coalesce(new.destination_text,'')))<3 or length(trim(coalesce(new.destination_reference,''))) not between 3 and 160 then raise exception 'Indica la dirección exacta, la referencia de llegada y confirma el punto en el mapa.';end if;
   new.destination_confirmed_at:=now();
  end if;
 elsif old.destination_confirmed_at is not null then
  if new.destination_confirmed_at is distinct from old.destination_confirmed_at or (old.status in ('pending','offered','accepted','in_progress') and (new.destination_reference is distinct from old.destination_reference or new.destination_text is distinct from old.destination_text or new.destination_address is distinct from old.destination_address or new.destination_lat is distinct from old.destination_lat or new.destination_lng is distinct from old.destination_lng)) then
   raise exception 'El destino confirmado no se puede modificar. Solicita un nuevo viaje si necesitas continuar.';
  end if;
 elsif new.destination_confirmed_at is not null then raise exception 'La confirmación del destino debe registrarse antes de solicitar el viaje.';
 end if;
 return new;
end $$;
revoke all on function private.ft_guard_confirmed_destination() from public,anon,authenticated;
create trigger ft_guard_confirmed_destination before insert or update on public.trips for each row execute function private.ft_guard_confirmed_destination();
create or replace function private.ft_guard_confirmed_destination_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.trips t where t.id=new.trip_id and t.destination_confirmed_at is not null) then
  raise exception 'El destino acordado no admite cambios ni paradas adicionales. Solicita otro viaje.';
 end if;
 return new;
end $$;
revoke all on function private.ft_guard_confirmed_destination_change() from public,anon,authenticated;
create trigger ft_guard_confirmed_destination_change before insert or update of requested_address on public.trip_change_requests for each row execute function private.ft_guard_confirmed_destination_change();
CREATE OR REPLACE FUNCTION private.ft_guard_trip_safety()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pickup_level integer; destination_level integer; address_changed boolean; consent_needed boolean;
begin
 pickup_level:=private.ft_safety_zone_level(concat_ws(' ',new.origin_text,new.pickup_address));
 destination_level:=private.ft_safety_zone_level(concat_ws(' ',new.destination_text,new.destination_address,new.destination_reference));
 if tg_op='INSERT' then new.risk_ack_driver_id:=null;address_changed:=true;
 else address_changed:=new.origin_text is distinct from old.origin_text or new.destination_text is distinct from old.destination_text or new.pickup_address is distinct from old.pickup_address or new.destination_address is distinct from old.destination_address or new.pickup_lat is distinct from old.pickup_lat or new.pickup_lng is distinct from old.pickup_lng or new.destination_lat is distinct from old.destination_lat or new.destination_lng is distinct from old.destination_lng;end if;
 if pickup_level=2 and (tg_op='INSERT' or address_changed or new.status in ('pending','offered','accepted')) then
  raise exception 'Por seguridad, FAST TRIP no ofrece recogidas en esta zona restringida.';
 end if;
 new.safety_level:=case when pickup_level=2 then 'blocked' when greatest(pickup_level,destination_level)>0 then 'warning' else 'normal' end;
 if new.safety_level='warning' and new.status in ('accepted','in_progress') then
  if tg_op='INSERT' then consent_needed:=true;
  else consent_needed:=address_changed or old.status not in ('accepted','in_progress') or old.driver_id is distinct from new.driver_id or old.risk_ack_driver_id is distinct from new.risk_ack_driver_id or old.safety_level is distinct from new.safety_level; end if;
  if consent_needed and (new.driver_id is null or auth.uid() is distinct from new.driver_id or new.risk_ack_driver_id is distinct from new.driver_id) then
   raise exception 'El conductor debe aceptar voluntariamente la advertencia de seguridad.';
  end if;
  if new.driver_id is null or new.risk_ack_driver_id is distinct from new.driver_id then raise exception 'Falta la confirmación de seguridad del conductor.'; end if;
 elsif new.safety_level<>'warning' or new.status in ('pending','offered') then new.risk_ack_driver_id:=null;
 end if;
 return new;
end $function$
;
