create or replace function public.ft_trip_safety_route(p_pickup text, p_destination text)
returns text language sql stable security invoker set search_path='' as $$
 select case when private.ft_safety_zone_level(p_pickup)=2 then 'blocked'
 when greatest(private.ft_safety_zone_level(p_pickup),private.ft_safety_zone_level(p_destination))>0 then 'warning'
 else 'normal' end
$$;
revoke all on function public.ft_trip_safety_route(text,text) from public,anon;
grant execute on function public.ft_trip_safety_route(text,text) to authenticated;
create or replace function private.ft_guard_trip_safety()
returns trigger language plpgsql security definer set search_path='' as $$
declare pickup_level integer; destination_level integer; address_changed boolean; consent_needed boolean;
begin
 pickup_level:=private.ft_safety_zone_level(concat_ws(' ',new.origin_text,new.pickup_address));
 destination_level:=private.ft_safety_zone_level(concat_ws(' ',new.destination_text,new.destination_address));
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
end $$;
revoke all on function private.ft_guard_trip_safety() from public,anon,authenticated;