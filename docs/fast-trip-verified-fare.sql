alter table public.trips add column if not exists fare_quote_id uuid unique;
create or replace function private.ft_apply_fare_quote() returns trigger language plpgsql security definer set search_path='' as $$
declare q jsonb; 
begin
 if new.fare_quote_id is null then
   if auth.uid()=new.passenger_id and new.adolescent_request_id is null and not coalesce(fasttrip_internal.is_review_user(auth.uid()),false) then
     raise exception 'Actualiza FAST TRIP y confirma la tarifa antes de solicitar.';
   end if;
   return new;
 end if;
 if auth.uid() is distinct from new.passenger_id then raise exception 'Cotización no autorizada'; end if;
 select c.data into q from public.trip_route_cache c where c.key='fare-quote:'||new.fare_quote_id::text and c.expires_at>now();
 if q is null or (q->>'user_id') is distinct from new.passenger_id::text or (q->>'quoted_at')::timestamptz < now()-interval '15 minutes' 
 or (q->>'service') is distinct from new.service_type or (q->>'cargo')::boolean is distinct from new.cargo_declared
 or (q->>'pickup_lat')::double precision is distinct from new.pickup_lat
 or (q->>'pickup_lng')::double precision is distinct from new.pickup_lng 
 or (q->>'destination_lat')::double precision is distinct from new.destination_lat
 or (q->>'destination_lng')::double precision is distinct from new.destination_lng then
   raise exception 'Cotización vencida o no coincide con el viaje. Calcula de nuevo.';
 end if;
 new.distance_km=(q->>'distance_km')::numeric;
 new.duration_minutes=(q->>'duration_minutes')::integer;
 new.total_amount=(q->>'total_amount')::numeric;
 new.base_amount=null; new.surcharge_amount=null;
 new.waiting_minutes=0; new.toll_count=0;
 new.fare_calculated_at=now();
 if new.total_amount is null or new.total_amount<=0 then raise exception 'Tarifa inválida'; end if;
 return new;
end $$;
revoke all on function private.ft_apply_fare_quote() from public, anon, authenticated;
create trigger zz_ft_apply_fare_quote before insert on public.trips for each row execute function private.ft_apply_fare_quote();
alter policy "passenger_trip_initial_state" on public.trips with check (status='pending' and driver_id is null and vehicle_id is null and ((fare_quote_id is null and total_amount is null) or (fare_quote_id is not null and total_amount>0)) and base_amount is null and surcharge_amount is null and started_at is null and completed_at is null and arrived_at is null and estimated_arrival_at is null);