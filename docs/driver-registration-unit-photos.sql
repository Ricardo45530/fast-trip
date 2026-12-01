-- Store registration photos privately before conductor or initial vehicle approval.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vehicle-photos','vehicle-photos',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy vehicle_photos_read on storage.objects for select to authenticated
using (bucket_id='vehicle-photos' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select public.is_approved_admin())));

create policy vehicle_photos_upload on storage.objects for insert to authenticated
with check (bucket_id='vehicle-photos' and exists (
 select 1 from public.vehicles v join public.profiles p on p.id=v.driver_id
 where p.id=(select auth.uid()) and p.role='driver' and p.status in ('pending','approved')
 and name in (p.id::text||'/'||v.id::text||'/front.jpg',p.id::text||'/'||v.id::text||'/rear.jpg')
));

create policy pending_driver_selfie_upload on storage.objects for insert to authenticated
with check (bucket_id='driver-photos' and name=(select auth.uid())::text||'/profile.jpg' and exists (
 select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='driver' and p.status='pending'
));

create policy admin_vehicle_registration_read on public.vehicles for select to authenticated
using ((select public.is_approved_admin()));

create or replace function public.driver_register_initial_unit(
 p_name text,p_phone text,p_plate text,p_model text,p_color text,p_year integer
) returns uuid
language plpgsql security definer set search_path=''
as $fn$
declare
 driver uuid := auth.uid();
 current_role public.app_role;
 current_status public.account_status;
 unit_id uuid;
 plate_value text := upper(regexp_replace(coalesce(trim(p_plate),''),'[[:space:]-]','','g'));
 phone_value text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
begin
 if driver is null then raise exception 'Confirma tu correo e inicia sesión.'; end if;
 perform 1 from auth.users where id=driver and email_confirmed_at is not null
   and not coalesce(is_anonymous,false) and coalesce(raw_app_meta_data->>'fast_trip_play_test','') not in ('driver','passenger') for update;
 if not found then raise exception 'Confirma tu correo para registrar la unidad.'; end if;
 select role,status into current_role,current_status from public.profiles where id=driver;
 if found then
   if current_role<>'driver' or current_status not in ('pending','approved') then
     raise exception 'Esta cuenta no puede registrar un vehículo de conductor.';
   end if;
   select id into unit_id from public.vehicles where driver_id=driver order by (status='enabled') desc, created_at desc,id limit 1;
   if found then return unit_id; end if;
 else
   if length(coalesce(trim(p_name),'')) not between 3 and 150 then raise exception 'Escribe tu nombre completo.'; end if;
   if phone_value ~ '^09[0-9]{8}$' then phone_value := '593'||substring(phone_value from 2); end if;
   if phone_value !~ '^5939[0-9]{8}$' then raise exception 'Escribe un celular ecuatoriano válido.'; end if;
   insert into public.profiles(id,full_name,phone,role,status)
     values(driver,trim(p_name),phone_value,'driver','pending');
 end if;
 if plate_value !~ '^[A-Z]{2,3}[0-9]{3,4}$' then raise exception 'Revisa la placa del vehículo.'; end if;
 if length(coalesce(trim(p_model),'')) not between 2 and 100 or length(coalesce(trim(p_color),'')) not between 2 and 60
   or not public.vehicle_year_allowed(p_year,true) then
   raise exception 'Revisa marca, modelo, color y año de la unidad.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(plate_value,0));
 if exists (select 1 from public.vehicles where upper(regexp_replace(plate,'[[:space:]-]','','g'))=plate_value) then
   raise exception 'La placa ya está registrada. Comunícate con Administración.';
 end if;
 insert into public.vehicles(driver_id,plate,make_model,color,model_year)
 values(driver,regexp_replace(plate_value,'^([A-Z]+)([0-9]+)$','\1-\2'),trim(p_model),trim(p_color),p_year)
 returning id into unit_id;
 return unit_id;
end;
$fn$;
revoke all on function public.driver_register_initial_unit(text,text,text,text,text,integer) from public,anon;
grant execute on function public.driver_register_initial_unit(text,text,text,text,text,integer) to authenticated;

create or replace function private.vehicle_has_registration_photos(driver uuid,unit uuid) returns boolean
language sql stable security definer set search_path=''
as $fn$
 select count(*)=2 from storage.objects
 where bucket_id='vehicle-photos' and name in (driver::text||'/'||unit::text||'/front.jpg',driver::text||'/'||unit::text||'/rear.jpg');
$fn$;
revoke all on function private.vehicle_has_registration_photos(uuid,uuid) from public,anon,authenticated;

create or replace function private.guard_driver_application_photos() returns trigger
language plpgsql security definer set search_path=''
as $fn$
begin
 if old.status='pending' and new.status='approved' and new.role='driver'
   and not exists (select 1 from auth.users u where u.id=new.id and (
      coalesce(u.raw_app_meta_data->>'fast_trip_play_test','')='driver' or coalesce(u.raw_app_meta_data->>'fast_trip_app_review','')='driver'
   )) then
   if not exists (select 1 from storage.objects where bucket_id='driver-photos' and name=new.id::text||'/profile.jpg')
      or not exists (select 1 from public.vehicles v where v.driver_id=new.id and private.vehicle_has_registration_photos(new.id,v.id)) then
     raise exception 'Carga y revisa la selfie y las fotos frontal y posterior de la unidad antes de aprobar al conductor.';
   end if;
 end if;
 return new;
end;
$fn$;
revoke all on function private.guard_driver_application_photos() from public,anon,authenticated;
create trigger guard_driver_application_photos before update of status on public.profiles
for each row execute function private.guard_driver_application_photos();

create or replace function public.admin_enable_verified_vehicle(p_vehicle_id uuid) returns boolean
language plpgsql security definer set search_path=''
as $fn$
declare unit public.vehicles%rowtype;
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración'; end if;
 select * into unit from public.vehicles where id=p_vehicle_id and status in ('pending','blocked') for update;
 if not found then return false; end if;
 if not private.vehicle_has_registration_photos(unit.driver_id,unit.id) then
   raise exception 'Faltan las fotos frontal y posterior con la placa visible.';
 end if;
 if exists (select 1 from public.vehicles previous_unit where previous_unit.driver_id=unit.driver_id
   and previous_unit.id<>unit.id and previous_unit.unit_number is not null) and unit.unit_number is null then
   raise exception 'Gestiona esta unidad desde el flujo de cambio de vehículo.';
 end if;
 update public.vehicles set status='enabled' where id=unit.id
   and public.vehicle_year_allowed(model_year,unit.status='pending') and inspection_status='approved'
   and registration_verified and (is_owner or owner_authorization_verified) and verified_by is not null;
 return found;
end;
$fn$;

create or replace function public.admin_set_vehicle_status(p_vehicle_id uuid,p_new_status text) returns void
language plpgsql security definer set search_path=''
as $fn$
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración'; end if;
 if p_new_status='enabled' then
   if not public.admin_enable_verified_vehicle(p_vehicle_id) then raise exception 'Completa las verificaciones de la unidad.'; end if;
 elsif p_new_status='blocked' then
   update public.vehicles set status='blocked' where id=p_vehicle_id;
   if not found then raise exception 'Unidad no encontrada.'; end if;
 else
   raise exception 'Estado no permitido.';
 end if;
end;
$fn$;
