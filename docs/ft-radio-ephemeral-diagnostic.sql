alter table private.ft_radio_presence add column if not exists diag_stage text, add column if not exists diag_version text, add column if not exists diag_updated timestamptz;
create or replace function private.ft_radio_diagnostic(p_token uuid,p_stage text,p_version text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); s uuid;
begin
 if u is null or p_token is null or p_stage not in ('loaded','press','checking_cancelled','not_eligible','offline','native_opening','native_permission','native_talking','native_channel','native_unavailable','native_idle','web_opening','web_talking','web_error','web_frame','stopped','reconnect','no_microphone','permission_timeout') or p_version is null or p_version !~ '^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$|^web$' then return false;end if;
 begin s:=nullif(auth.jwt()->>'session_id','')::uuid;exception when invalid_text_representation then return false;end;
 if s is null or auth.jwt()->'app_metadata'->>'fast_trip_play_test' is not null or private.ft_radio_role(u) is distinct from 'driver' or not exists(select 1 from auth.sessions a where a.id=s and a.user_id=u) then return false;end if;
 update private.ft_radio_presence set diag_stage=p_stage,diag_version=p_version,diag_updated=now() where user_id=u and token=p_token and auth_session=s and expires_at>now();
 return found;
end $$;
revoke all on function private.ft_radio_diagnostic(uuid,text,text) from public,anon;
grant execute on function private.ft_radio_diagnostic(uuid,text,text) to authenticated;
create or replace function public.ft_radio_diagnostic(p_token uuid,p_stage text,p_version text) returns boolean language sql security invoker set search_path='' as $$ select private.ft_radio_diagnostic(p_token,p_stage,p_version) $$;
revoke all on function public.ft_radio_diagnostic(uuid,text,text) from public,anon;
grant execute on function public.ft_radio_diagnostic(uuid,text,text) to authenticated;