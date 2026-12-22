create or replace function private.ft_driver_passenger_name(p_trip_id uuid) returns text language sql stable security definer set search_path='' as $$
 select p.full_name from public.trips t join public.profiles p on p.id=t.passenger_id join public.profiles d on d.id=t.driver_id 
 where auth.uid() is not null and t.id=p_trip_id and t.driver_id=auth.uid() and d.role='driver' and d.status='approved' and t.status in ('accepted','in_progress');
$$;
revoke all on function private.ft_driver_passenger_name(uuid) from public,anon,authenticated;
grant execute on function private.ft_driver_passenger_name(uuid) to authenticated;
create or replace function public.ft_driver_passenger_name(p_trip_id uuid) returns text language sql stable set search_path='' as $$ select private.ft_driver_passenger_name(p_trip_id) $$;
revoke all on function public.ft_driver_passenger_name(uuid) from public,anon,authenticated;
grant execute on function public.ft_driver_passenger_name(uuid) to authenticated;