begin;
create table if not exists private.ft_safety_zone_aliases(
 alias text primary key,
 zone_name text not null,
 severity integer not null check(severity in (1,2))
);
alter table private.ft_safety_zone_aliases enable row level security;
revoke all on private.ft_safety_zone_aliases from public,anon,authenticated;
insert into private.ft_safety_zone_aliases(alias,zone_name,severity) values
 ('isla trinitaria','Isla Trinitaria',2),('trinitaria','Isla Trinitaria',2),('isla ttinitaria','Isla Trinitaria',2),
 ('viernes santo','Viernes Santo',2),('bastion popular','Bastión Popular',2),('bastion','Bastión Popular',2),('pascuales','Pascuales',2),
 ('nueva prosperina','Nueva Prosperina',1),('el fortin','El Fortín',1),('socio vivienda','Socio Vivienda',1)
on conflict(alias) do update set zone_name=excluded.zone_name,severity=excluded.severity;
create or replace function private.ft_safety_zone_level(p_addresses text)
returns integer language sql stable security definer set search_path='' as $$
 select coalesce(max(severity),0) from private.ft_safety_zone_aliases
 where (' '||trim(regexp_replace(translate(lower(coalesce(p_addresses,'')),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))||' ') like '% '||alias||' %'
$$;
revoke all on function private.ft_safety_zone_level(text) from public,anon;
grant execute on function private.ft_safety_zone_level(text) to authenticated;
create or replace function public.ft_trip_safety_classification(p_addresses text)
returns text language sql stable security invoker set search_path='' as $$
 select case private.ft_safety_zone_level(left(p_addresses,4000)) when 2 then 'blocked' when 1 then 'warning' else 'normal' end
$$;
revoke all on function public.ft_trip_safety_classification(text) from public,anon;
grant execute on function public.ft_trip_safety_classification(text) to authenticated;
alter table public.trips add column if not exists safety_level text not null default 'normal' check(safety_level in ('normal','warning','blocked')),
 add column if not exists risk_ack_driver_id uuid references public.profiles(id) on delete set null;
create or replace function private.ft_guard_trip_safety()
returns trigger language plpgsql security definer set search_path='' as $$
declare level integer; address_changed boolean;
begin
 level:=private.ft_safety_zone_level(concat_ws(' ',new.origin_text,new.destination_text,new.pickup_address,new.destination_address));
 if tg_op='INSERT' then new.risk_ack_driver_id:=null;address_changed:=true;
 else address_changed:=new.origin_text is distinct from old.origin_text or new.destination_text is distinct from old.destination_text or new.pickup_address is distinct from old.pickup_address or new.destination_address is distinct from old.destination_address;end if;
 if level=2 and (tg_op='INSERT' or address_changed or new.status in ('pending','offered','accepted')) then
  raise exception 'Por seguridad, FAST TRIP no ofrece recogidas ni destinos en esta zona restringida.';
 end if;
 new.safety_level:=case level when 2 then 'blocked' when 1 then 'warning' else 'normal' end;
 if level=1 and new.status='accepted' and (tg_op='INSERT' or address_changed or old.status is distinct from new.status or old.driver_id is distinct from new.driver_id or old.risk_ack_driver_id is distinct from new.risk_ack_driver_id) then
  if new.driver_id is null or auth.uid() is distinct from new.driver_id or new.risk_ack_driver_id is distinct from new.driver_id then
   raise exception 'El conductor debe aceptar voluntariamente la advertencia de seguridad.';
  end if;
 elsif level<>1 or new.status in ('pending','offered') then new.risk_ack_driver_id:=null;
 end if;
 return new;
end $$;
revoke all on function private.ft_guard_trip_safety() from public,anon,authenticated;
create trigger ft_guard_trip_safety before insert or update on public.trips for each row execute function private.ft_guard_trip_safety();
create or replace function private.ft_guard_other_safety()
returns trigger language plpgsql security definer set search_path='' as $$
declare raw_address text;
begin
 raw_address:=case when tg_table_name='trip_change_requests' then to_jsonb(new)->>'requested_address' else concat_ws(' ',to_jsonb(new)->>'origin_text',to_jsonb(new)->>'destination_text') end;
 if private.ft_safety_zone_level(raw_address)=2 then raise exception 'Por seguridad, FAST TRIP no ofrece recogidas ni destinos en esta zona restringida.';end if;
 return new;
end $$;
revoke all on function private.ft_guard_other_safety() from public,anon,authenticated;
create trigger ft_guard_adolescent_safety before insert or update of origin_text,destination_text on public.adolescent_trip_requests for each row execute function private.ft_guard_other_safety();
create trigger ft_guard_premium_safety before insert or update of origin_text,destination_text on public.premium_reservations for each row execute function private.ft_guard_other_safety();
create trigger ft_guard_change_safety before insert or update of requested_address on public.trip_change_requests for each row execute function private.ft_guard_other_safety();
CREATE OR REPLACE FUNCTION private.ft_accept_nearby_trip_checked(p_trip_id uuid, p_warning_ack boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_driver_id uuid;
  v_vehicle_id uuid;
BEGIN
  v_driver_id := auth.uid();

  -- Verificar conductor aprobado y conectado
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = v_driver_id
      AND role = 'driver'
      AND status = 'approved'
      AND is_available = true
  ) THEN
    RAISE EXCEPTION 'Conductor no autorizado o desconectado';
  END IF;

  -- Verificar pago semanal
  IF NOT public.driver_has_active_payment(v_driver_id) THEN
    RAISE EXCEPTION 'Pago semanal no vigente';
  END IF;

  -- Serialize acceptances for one driver; concurrent drivers still compete atomically.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_driver_id::text,0));
  IF EXISTS (SELECT 1 FROM public.trips WHERE driver_id=v_driver_id AND status IN ('accepted','in_progress')) THEN
    RETURN false;
  END IF;
  -- Obtener vehículo habilitado
  SELECT id
  INTO v_vehicle_id
  FROM public.vehicles
  WHERE driver_id = v_driver_id
    AND status = 'enabled'
  ORDER BY id
  LIMIT 1;

  IF v_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'No tiene un vehículo habilitado';
  END IF;

  -- Aceptación atómica: solo gana el primero
  UPDATE public.trips
  SET
    driver_id = v_driver_id,
    vehicle_id = v_vehicle_id,
    status = 'accepted',
    risk_ack_driver_id=case when safety_level='warning' and p_warning_ack is true then v_driver_id else null end
  WHERE id = p_trip_id
    AND status IN ('pending', 'offered')
    AND driver_id IS NULL
    AND safety_level <> 'blocked'
    AND (safety_level <> 'warning' OR p_warning_ack is true)
    AND private.ft_driver_near_pickup(pickup_lat,pickup_lng,passenger_id);

  RETURN FOUND;
END;
$function$
;
revoke all on function private.ft_accept_nearby_trip_checked(uuid,boolean) from public,anon;
grant execute on function private.ft_accept_nearby_trip_checked(uuid,boolean) to authenticated;
create or replace function private.ft_accept_nearby_trip(p_trip_id uuid) returns boolean language sql security invoker set search_path='' as $$select private.ft_accept_nearby_trip_checked(p_trip_id,false)$$;
create or replace function public.accept_fast_trip_with_safety(p_trip_id uuid,p_warning_ack boolean) returns boolean language sql security invoker set search_path='' as $$select private.ft_accept_nearby_trip_checked(p_trip_id,p_warning_ack)$$;
revoke all on function public.accept_fast_trip_with_safety(uuid,boolean) from public,anon;
grant execute on function public.accept_fast_trip_with_safety(uuid,boolean) to authenticated;
commit;