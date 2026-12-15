begin;

create or replace function private.driver_has_registration_selfie(p_driver_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $function$
 select exists (
  select 1 from storage.objects
  where bucket_id = 'driver-photos'
    and name = p_driver_id::text || '/profile.jpg'
 ) or exists (
  -- Older approved accounts stored their selfie directly in the profile.
  select 1 from public.profiles
  where id = p_driver_id and role = 'driver' and status = 'approved'
    and photo_url ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
 );
$function$;
revoke all on function private.driver_has_registration_selfie(uuid) from public, anon, authenticated;

create or replace function public.admin_enable_verified_vehicle(p_vehicle_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
 unit public.vehicles%rowtype;
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración'; end if;
 select * into unit from public.vehicles where id = p_vehicle_id and status in ('pending','blocked') for update;
 if not found then return false; end if;
 if not exists (select 1 from public.profiles where id = unit.driver_id and role = 'driver' and status = 'approved') then
  raise exception 'Primero aprueba la cuenta de conductor.';
 end if;
 if not private.driver_has_registration_selfie(unit.driver_id) then
  raise exception 'Falta la selfie del conductor.';
 end if;
 if not private.vehicle_has_registration_photos(unit.driver_id,unit.id) then
  raise exception 'Faltan las fotos frontal y posterior con la placa visible.';
 end if;
 if exists (select 1 from public.vehicles previous_unit where previous_unit.driver_id = unit.driver_id
  and previous_unit.id <> unit.id and previous_unit.unit_number is not null) and unit.unit_number is null then
  raise exception 'Gestiona esta unidad desde el flujo de cambio de vehículo.';
 end if;
 update public.vehicles set status = 'enabled', verified_by = auth.uid(), verified_at = now()
 where id = unit.id and public.vehicle_year_allowed(model_year,unit.status = 'pending');
 return found;
end;
$function$;

create or replace function public.wedding_suv_options()
returns table(unit_code text, model_name text, year_model integer)
language sql stable security definer set search_path = ''
as $function$
 select v.unit_number, left(trim(v.make_model),65), v.model_year
 from public.vehicles v join public.profiles p on p.id = v.driver_id
 where v.status = 'enabled' and p.role = 'driver' and p.status = 'approved'
  and v.unit_number ~ '^QRZ[ -]?[0-9]+$' and upper(trim(v.vehicle_category)) = 'SUV'
  and v.model_year >= 2024 and public.vehicle_year_allowed(v.model_year,false)
  and v.age_expired_at is null and v.verified_by is not null
 order by v.unit_number;
$function$;

commit;
