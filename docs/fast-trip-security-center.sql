create policy "participants read own submitted rating" on public.trip_ratings for select to authenticated using (rater_id=(select auth.uid()));
create or replace function private.ft_resolve_security_incident(p_incident uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración';end if;
 update public.security_incidents set status='resolved' where id=p_incident and status='open';return found;
end $$;
revoke all on function private.ft_resolve_security_incident(uuid) from public,anon;
grant execute on function private.ft_resolve_security_incident(uuid) to authenticated;
create or replace function public.ft_resolve_security_incident(p_incident uuid) returns boolean language sql security invoker set search_path='' as $$select private.ft_resolve_security_incident(p_incident)$$;
revoke all on function public.ft_resolve_security_incident(uuid) from public,anon;
grant execute on function public.ft_resolve_security_incident(uuid) to authenticated;
create or replace function private.ft_distance_km(a double precision,b double precision,c double precision,d double precision) returns double precision language sql immutable strict set search_path='' as $$
select 6371*2*asin(sqrt(least(1.0,greatest(0.0,power(sin(radians(c-a)/2),2)+cos(radians(a))*cos(radians(c))*power(sin(radians(d-b)/2),2)))))
$$;
revoke all on function private.ft_distance_km(double precision,double precision,double precision,double precision) from public,anon,authenticated;
create or replace function private.ft_scan_safety() returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('fast_trip_safety_scan'));
 with active as (select t.*,g.recorded_at as gps_at from public.trips t left join lateral (select recorded_at from public.trip_gps_points where trip_id=t.id and driver_id=t.driver_id and recorded_at<=now()+interval '5 seconds' order by recorded_at desc limit 1) g on true where t.status in ('accepted','in_progress') and t.driver_id is not null),
 alerts as (
 select id,driver_id,'gps_lost'::text kind,'Sin ubicación del viaje durante más de 3 minutos. Verificar conexión y bienestar.'::text detail from active where coalesce(gps_at,driver_responded_at,started_at,updated_at,created_at)<now()-interval '3 minutes'
 union all select id,driver_id,'trip_delay','Viaje supera la duración estimada inicial por más de 10 minutos o 50%. Verificar tráfico y bienestar.' from active where status='in_progress' and started_at is not null and duration_minutes between 1 and 1440 and now()>started_at+make_interval(mins=>duration_minutes+greatest(10,ceil(duration_minutes*.5)::int))
 union all select t.id,t.driver_id,'possible_route_deviation','El GPS indica alejamiento sostenido del destino (más de 1 km en 4 minutos). Revisar ruta y tráfico; no es prueba de desvío.' from active t cross join lateral (
 select count(*) n,min(recorded_at) oldest,max(recorded_at) newest,(array_agg(private.ft_distance_km(latitude,longitude,t.destination_lat,t.destination_lng) order by recorded_at))[1] first_dist,(array_agg(private.ft_distance_km(latitude,longitude,t.destination_lat,t.destination_lng) order by recorded_at desc))[1] last_dist from public.trip_gps_points where trip_id=t.id and driver_id=t.driver_id and recorded_at between now()-interval '4 minutes' and now() and accuracy_m between 0 and 60 and latitude between -90 and 90 and longitude between -180 and 180
 ) x where t.status='in_progress' and t.destination_lat is not null and t.destination_lng is not null and x.n>=3 and x.newest-x.oldest>=interval '90 seconds' and x.last_dist-x.first_dist>=1
 )
 insert into public.security_incidents(trip_id,reporter_id,incident_type,status,description)
 select a.id,a.driver_id,a.kind,'open',a.detail from alerts a
 where not exists(select 1 from public.security_incidents i where i.trip_id=a.id and i.incident_type=a.kind and (i.status='open' or i.created_at>now()-interval '15 minutes'));
end $$;
revoke all on function private.ft_scan_safety() from public,anon,authenticated;
select cron.schedule('fast-trip-safety-monitor','* * * * *','select private.ft_scan_safety();');
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('ft-shift-selfies','ft-shift-selfies',false,2097152,array['image/jpeg']) on conflict(id) do nothing;
create policy "shift selfie insert own" on storage.objects for insert to authenticated with check(bucket_id='ft-shift-selfies' and name=auth.uid()::text||'/shift.jpg' and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='driver' and p.status='approved'));
create policy "shift selfie read owner admin" on storage.objects for select to authenticated using(bucket_id='ft-shift-selfies' and (name=auth.uid()::text||'/shift.jpg' or public.is_approved_admin()));
create policy "shift selfie update own" on storage.objects for update to authenticated using(bucket_id='ft-shift-selfies' and name=auth.uid()::text||'/shift.jpg' and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='driver' and p.status='approved')) with check(bucket_id='ft-shift-selfies' and name=auth.uid()::text||'/shift.jpg');
create table if not exists private.ft_shift_selfie_latest(driver_id uuid primary key references public.profiles(id) on delete cascade,photo_updated_at timestamptz not null,used_at timestamptz not null);
alter table private.ft_shift_selfie_latest enable row level security;
revoke all on private.ft_shift_selfie_latest from public,anon,authenticated;
create or replace function private.ft_require_shift_selfie() returns trigger language plpgsql security definer set search_path='' as $$
declare photo_time timestamptz;
begin
 if new.role='driver' and new.is_available and not coalesce(old.is_available,false) and not coalesce(fasttrip_internal.is_review_user(new.id),false) then
  select updated_at into photo_time from storage.objects where bucket_id='ft-shift-selfies' and name=new.id::text||'/shift.jpg';
  if photo_time is null or photo_time<now()-interval '5 minutes' or photo_time>now()+interval '5 seconds' or exists(select 1 from private.ft_shift_selfie_latest s where s.driver_id=new.id and s.photo_updated_at>=photo_time) then raise exception 'Toma una selfie nueva desde la aplicación de conductor antes de conectarte.';end if;
  insert into private.ft_shift_selfie_latest values(new.id,photo_time,now()) on conflict(driver_id) do update set photo_updated_at=excluded.photo_updated_at,used_at=excluded.used_at;
 end if;return new;
end $$;
revoke all on function private.ft_require_shift_selfie() from public,anon,authenticated;
create trigger ft_require_shift_selfie before update of is_available on public.profiles for each row execute function private.ft_require_shift_selfie();
create or replace function private.ft_scan_safety() returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('fast_trip_safety_scan'));
 with active as (select t.*,g.recorded_at as gps_at from public.trips t left join lateral (select recorded_at from public.trip_gps_points where trip_id=t.id and driver_id=t.driver_id and recorded_at<=now()+interval '5 seconds' order by recorded_at desc limit 1) g on true where t.status in ('accepted','in_progress') and t.driver_id is not null),
 alerts as (
 select id,driver_id,'gps_lost'::text kind,'Sin ubicación del viaje durante más de 3 minutos. Verificar conexión y bienestar.'::text detail from active where coalesce(gps_at,driver_responded_at,started_at,updated_at,created_at)<now()-interval '3 minutes'
 union all select id,driver_id,'trip_delay','Viaje supera la duración estimada inicial por más de 10 minutos o 50%. Verificar tráfico y bienestar.' from active where status='in_progress' and started_at is not null and duration_minutes between 1 and 1440 and now()>started_at+make_interval(mins=>duration_minutes+greatest(10,ceil(duration_minutes*.5)::int))
 union all select t.id,t.driver_id,'possible_route_deviation','El GPS indica alejamiento sostenido del destino (más de 1 km en 4 minutos). Revisar ruta y tráfico; no es prueba de desvío.' from active t cross join lateral (
 select count(*) n,min(recorded_at) oldest,max(recorded_at) newest,(array_agg(private.ft_distance_km(latitude,longitude,t.destination_lat,t.destination_lng) order by recorded_at))[1] first_dist,(array_agg(private.ft_distance_km(latitude,longitude,t.destination_lat,t.destination_lng) order by recorded_at desc))[1] last_dist from public.trip_gps_points where trip_id=t.id and driver_id=t.driver_id and recorded_at between now()-interval '4 minutes' and now() and accuracy_m between 0 and 60 and latitude between -90 and 90 and longitude between -180 and 180
 ) x where t.status='in_progress' and t.destination_lat is not null and t.destination_lng is not null and x.n>=3 and x.newest-x.oldest>=interval '90 seconds' and x.last_dist-x.first_dist>=1
 )
 insert into public.security_incidents(trip_id,reporter_id,incident_type,status,description)
 select a.id,a.driver_id,a.kind,'open',a.detail from alerts a
 where not exists(select 1 from public.security_incidents i where i.trip_id=a.id and i.incident_type=a.kind and (i.status='open' or i.created_at>now()-interval '15 minutes'));
 insert into public.security_incidents(trip_id,reporter_id,incident_type,status,description)
 select null,p.id,'shift_gps_lost','open','Conductor conectado sin GPS reciente durante más de 3 minutos. Verificar conexión.' from public.profiles p join private.ft_shift_selfie_latest s on s.driver_id=p.id
 where p.role='driver' and p.status='approved' and p.is_available and s.used_at<now()-interval '3 minutes' and not exists(select 1 from public.trips t where t.driver_id=p.id and t.status in ('accepted','in_progress')) and not exists(select 1 from public.driver_gps_history g where g.driver_id=p.id and g.recorded_at between now()-interval '3 minutes' and now()+interval '5 seconds') and not exists(select 1 from public.security_incidents i where i.trip_id is null and i.reporter_id=p.id and i.incident_type='shift_gps_lost' and (i.status='open' or i.created_at>now()-interval '15 minutes'));
end $$;