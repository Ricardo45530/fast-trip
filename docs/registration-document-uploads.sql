begin;
-- Internal exemption is attached to the existing vehicle and driver, never a user-entered QRZ.
create table if not exists private.registration_document_exemptions (
 vehicle_id uuid primary key references public.vehicles(id) on delete cascade,
 driver_id uuid not null references public.profiles(id) on delete cascade,
 reason text not null
);
alter table private.registration_document_exemptions enable row level security;
revoke all on private.registration_document_exemptions from public,anon,authenticated;
insert into private.registration_document_exemptions(vehicle_id,driver_id,reason)
select id,driver_id,'Exoneración documental interna autorizada para QRZ 001'
from public.vehicles where unit_number='QRZ 001' and status='enabled'
on conflict (vehicle_id) do nothing;
create or replace function public.ft_registration_document_exempt(p_vehicle_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.registration_document_exemptions e join public.vehicles v on v.id=e.vehicle_id and v.driver_id=e.driver_id
 where v.id=p_vehicle_id and v.unit_number='QRZ 001' and (e.driver_id=auth.uid() or public.is_approved_admin()))
$$;
revoke all on function public.ft_registration_document_exempt(uuid) from public,anon;
grant execute on function public.ft_registration_document_exempt(uuid) to authenticated;

-- Private passenger attachments use the existing insert-only application flow.
alter table public.passenger_registration_requests add column if not exists id_front_document text,
 add column if not exists id_back_document text;
alter table public.passenger_registration_requests add constraint passenger_registration_id_front_valid check
 (id_front_document is null or (length(id_front_document)<=1398200 and id_front_document ~ '^data:(image/(jpeg|png|webp)|application/pdf);base64,[A-Za-z0-9+/]+={0,2}$'));
alter table public.passenger_registration_requests add constraint passenger_registration_id_back_valid check
 (id_back_document is null or (length(id_back_document)<=1398200 and id_back_document ~ '^data:(image/(jpeg|png|webp)|application/pdf);base64,[A-Za-z0-9+/]+={0,2}$'));
grant insert(id_front_document,id_back_document) on public.passenger_registration_requests to anon,authenticated;
-- Existing admin-only SELECT RLS remains in force.
create or replace function public.ft_submit_driver_file(p_type text,p_path text,p_expiry date default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'fast_trip_play_test','')<>'' or not exists(select 1 from public.profiles where id=auth.uid() and role='driver' and status in ('pending','approved')) then raise exception 'Perfil de conductor requerido'; end if;
 if p_type is null or p_type not in ('cv','carta1','carta2','cedula','licencia','papeleta','antecedentes','planilla','matricula','autorizacion','certificado_bancario','foto_carnet1','foto_carnet2') or p_expiry<current_date or (p_type='licencia' and p_expiry is null) then raise exception 'Revisa el documento y la fecha';end if;
 if not exists(select 1 from storage.objects where bucket_id='ft-driver-files' and name=p_path and split_part(name,'/',1)=auth.uid()::text and owner_id=auth.uid()::text) then raise exception 'Archivo no encontrado';end if;
 insert into public.driver_documents(driver_id,document_type,file_path,expires_at,status) values(auth.uid(),p_type,p_path,p_expiry,'pending') returning id into result;
 return result;
end $$;
revoke all on function public.ft_submit_driver_file(text,text,date) from public,anon;
grant execute on function public.ft_submit_driver_file(text,text,date) to authenticated;

create or replace function public.ft_declare_vehicle_owner(p_vehicle_id uuid,p_is_owner boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_is_owner is null or not exists(select 1 from public.profiles where id=auth.uid() and role='driver' and status in ('pending','approved')) then raise exception 'Perfil de conductor requerido';end if;
 update public.vehicles set is_owner=p_is_owner,owner_authorization_verified=false where id=p_vehicle_id and driver_id=auth.uid() and status='pending';
 return found;
end $$;
revoke all on function public.ft_declare_vehicle_owner(uuid,boolean) from public,anon;
grant execute on function public.ft_declare_vehicle_owner(uuid,boolean) to authenticated;

create or replace function public.admin_enable_verified_vehicle(p_vehicle_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare unit public.vehicles%rowtype; exempt boolean;
begin
 if not public.is_approved_admin() then raise exception 'Solo Administración'; end if;
 select * into unit from public.vehicles where id=p_vehicle_id and status in ('pending','blocked') for update;
 if not found then return false; end if;
 if not exists(select 1 from public.profiles where id=unit.driver_id and role='driver' and status='approved') then raise exception 'Primero aprueba la cuenta de conductor.'; end if;
 exempt:=public.ft_registration_document_exempt(unit.id);
 if not exempt then
  if not private.driver_has_registration_selfie(unit.driver_id) then raise exception 'Falta la selfie del conductor.'; end if;
  if not private.vehicle_has_registration_photos(unit.driver_id,unit.id) then raise exception 'Faltan las fotos frontal y posterior con la placa visible.'; end if;
  if unit.is_owner is not true and not exists(select 1 from public.driver_documents d where d.driver_id=unit.driver_id and d.document_type='autorizacion' and d.status='approved' and (d.expires_at is null or d.expires_at>=current_date)) then raise exception 'Revisa y aprueba el certificado de autorización del propietario.';end if;
 end if;
 if exists(select 1 from public.vehicles v where v.driver_id=unit.driver_id and v.id<>unit.id and v.unit_number is not null) and unit.unit_number is null then raise exception 'Gestiona esta unidad desde el flujo de cambio de vehículo.'; end if;
 update public.vehicles set status='enabled',verified_by=auth.uid(),verified_at=now() where id=unit.id and public.vehicle_year_allowed(model_year,unit.status='pending');
 return found;
end $$;
commit;
