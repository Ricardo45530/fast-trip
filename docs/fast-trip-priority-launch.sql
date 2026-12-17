begin;
update public.fare_settings set extra_km_rate=0.50,wait_rate=0.25 where id=1;

-- Nearby dispatch uses the authenticated driver's most recent journey point.
-- Tests/review users remain isolated by the existing restrictive RLS policy.
create or replace function private.ft_driver_near_pickup(p_lat double precision,p_lng double precision,p_passenger uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare d uuid:=auth.uid(); g public.driver_gps_history%rowtype;
begin
 if d is null or not exists(select 1 from public.profiles p where p.id=d and p.role='driver' and p.status='approved' and p.is_available) then return false;end if;
 if fasttrip_internal.is_review_user(d) is distinct from fasttrip_internal.is_review_user(p_passenger) then return false;end if;
 if fasttrip_internal.is_review_user(d) then return true;end if;
 if not public.driver_has_active_payment(d) or not exists(select 1 from public.vehicles where driver_id=d and status='enabled') then return false;end if;
 if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then return false;end if;
 select * into g from public.driver_gps_history where driver_id=d and recorded_at between now()-interval '2 minutes' and now()+interval '5 seconds' order by recorded_at desc limit 1;
 if not found or coalesce(g.accuracy_m,0)>200 then return false;end if;
 return 6371 * 2 * asin(sqrt(least(1.0,greatest(0.0,
 power(sin(radians(g.latitude-p_lat)/2),2)+cos(radians(p_lat))*cos(radians(g.latitude))*power(sin(radians(g.longitude-p_lng)/2),2))))) <=2.5;
end $$;
revoke all on function private.ft_driver_near_pickup(double precision,double precision,uuid) from public,anon;
grant execute on function private.ft_driver_near_pickup(double precision,double precision,uuid) to authenticated;
alter policy "driver read pending trips" on public.trips using (status='pending' and driver_id is null and private.ft_driver_near_pickup(pickup_lat,pickup_lng,passenger_id));
CREATE OR REPLACE FUNCTION public.accept_fast_trip(p_trip_id uuid)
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
    status = 'accepted'
  WHERE id = p_trip_id
    AND status IN ('pending', 'offered')
    AND driver_id IS NULL
    AND private.ft_driver_near_pickup(pickup_lat,pickup_lng,passenger_id);

  RETURN FOUND;
END;
$function$
;
revoke all on function public.accept_fast_trip(uuid) from public,anon;
grant execute on function public.accept_fast_trip(uuid) to authenticated;

-- Driver emergency alerts, including an authenticated driver without an active trip.
alter table public.security_incidents add column if not exists reporter_id uuid references public.profiles(id) on delete set null;
create policy driver_creates_emergency on public.security_incidents for insert to authenticated
with check (incident_type='driver_panic' and status='open' and reporter_id=(select auth.uid())
 and char_length(description) between 1 and 1500
 and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='driver' and p.status='approved')
 and (trip_id is null or exists(select 1 from public.trips t where t.id=trip_id and t.driver_id=(select auth.uid()) and t.status in ('accepted','in_progress'))));
commit;
CREATE OR REPLACE FUNCTION private.driver_trip_action(p_trip_id uuid, p_action text, p_pin text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.trips; code private.trip_boarding_pins;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='driver' and status='approved') then raise exception 'Acceso de conductor requerido';end if;
 select * into t from public.trips where id=p_trip_id and driver_id=auth.uid() for update;
 if not found then raise exception 'Viaje no asignado a este conductor';end if;
 if p_action='arrived' and t.status::text='accepted' then
  update public.trips set arrived_at=coalesce(arrived_at,now()),updated_at=now() where id=t.id;
 elsif p_action='start' and t.status::text='accepted' then
  if t.arrived_at is null then return jsonb_build_object('ok',false,'message','Confirma primero la llegada al punto de recogida.');end if;
  select * into code from private.trip_boarding_pins where trip_id=t.id for update;
  if code.failures>=5 and code.last_failure_at>now()-interval '15 minutes' then return jsonb_build_object('ok',false,'message','Demasiados intentos. Contacta a Administración o espera 15 minutos.');end if;
  if code.pin is null or p_pin is null or p_pin !~ '^[0-9]{6}$' or code.pin<>p_pin then
   update private.trip_boarding_pins set failures=case when last_failure_at<now()-interval '15 minutes' then 1 else failures+1 end,last_failure_at=now() where trip_id=t.id;
   return jsonb_build_object('ok',false,'message','PIN incorrecto. Solicítalo al pasajero antes de iniciar.');
  end if;
  update public.trips set status='in_progress',waiting_minutes=greatest(0,floor(extract(epoch from (now()-t.arrived_at))/60)::integer),updated_at=now() where id=t.id;
 elsif p_action='complete' and t.status::text='in_progress' then
  update public.trips set status='completed',updated_at=now() where id=t.id;
 else return jsonb_build_object('ok',false,'message','La acción no corresponde al estado actual. Actualiza el viaje.');
 end if;
 return jsonb_build_object('ok',true,'message','Viaje actualizado.');
end $function$

create or replace function public.ft_record_driver_position(p_lat double precision,p_lng double precision,p_accuracy double precision default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d uuid:=auth.uid(); tr uuid;
begin
 if d is null or p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then return false; end if;
 if not exists(select 1 from public.profiles where id=d and role='driver' and status='approved' and is_available) then return false;end if;
 if not public.driver_has_active_payment(d) then return false;end if;
 insert into public.driver_gps_history(driver_id,latitude,longitude,accuracy_m) values(d,p_lat,p_lng,p_accuracy);
 select id into tr from public.trips where driver_id=d and status in ('accepted','in_progress') order by created_at desc limit 1;
 if tr is not null then insert into public.trip_gps_points(trip_id,driver_id,latitude,longitude,accuracy_m) values(tr,d,p_lat,p_lng,p_accuracy);end if;
 return true;
end $$;
revoke all on function public.ft_record_driver_position(double precision,double precision,double precision) from public,anon;
grant execute on function public.ft_record_driver_position(double precision,double precision,double precision) to authenticated;
CREATE OR REPLACE FUNCTION private.ft_accept_nearby_trip(p_trip_id uuid)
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
    status = 'accepted'
  WHERE id = p_trip_id
    AND status IN ('pending', 'offered')
    AND driver_id IS NULL
    AND private.ft_driver_near_pickup(pickup_lat,pickup_lng,passenger_id);

  RETURN FOUND;
END;
$function$
;revoke all on function private.ft_accept_nearby_trip(uuid) from public,anon;grant execute on function private.ft_accept_nearby_trip(uuid) to authenticated;
create or replace function public.accept_fast_trip(p_trip_id uuid) returns boolean language sql security invoker set search_path='' as $$select private.ft_accept_nearby_trip(p_trip_id)$$;
revoke all on function public.accept_fast_trip(uuid) from public,anon;grant execute on function public.accept_fast_trip(uuid) to authenticated;