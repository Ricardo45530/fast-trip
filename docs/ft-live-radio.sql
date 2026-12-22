-- Private ephemeral radio: pair-specific topics, no persistence permission.
create or replace function private.ft_radio_live_peers(p_token uuid,p_op text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); sid uuid; r text; peers jsonb;
begin
 if u is null or p_token is null then return jsonb_build_object('active',false);end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if sid is null or not exists(select 1 from auth.sessions where id=sid and user_id=u) then return jsonb_build_object('active',false);end if;
 if p_op='close' then
  delete from private.ft_radio_presence where user_id=u and token=p_token and auth_session=sid;
  return jsonb_build_object('active',false);
 end if;
 if p_op is distinct from 'poll' then return jsonb_build_object('active',false);end if;
 r:=private.ft_radio_role(u);
 if r not in ('admin','driver') or r is null or auth.jwt()->'app_metadata'->>'fast_trip_play_test' is not null then
  delete from private.ft_radio_presence where user_id=u and token=p_token;
  return jsonb_build_object('active',false);
 end if;
 insert into private.ft_radio_presence(token,user_id,auth_session,expires_at)
 values(p_token,u,sid,now()+interval '18 seconds')
 on conflict(user_id) do update set expires_at=excluded.expires_at,token=excluded.token,auth_session=excluded.auth_session
 where private.ft_radio_presence.token=excluded.token or private.ft_radio_presence.expires_at<now();
 if not exists(select 1 from private.ft_radio_presence where user_id=u and token=p_token and auth_session=sid and expires_at>now())then return jsonb_build_object('active',false);end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.user_id,'label',case when r='driver' then 'Administración' else coalesce((select v.unit_number from public.vehicles v where v.driver_id=s.user_id and v.status='enabled' and v.unit_number like 'QRZ%' limit 1),'Conductor') end,
 'topic',case when r='admin' then 'ft-radio-live:'||p_token::text||':'||s.token::text else 'ft-radio-live:'||s.token::text||':'||p_token::text end)),'[]'::jsonb)
 into peers from private.ft_radio_presence s
 where s.user_id<>u and s.expires_at>now()
 and exists(select 1 from auth.sessions a where a.id=s.auth_session and a.user_id=s.user_id)
 and ((r='admin' and private.ft_radio_role(s.user_id)='driver') or (r='driver' and private.ft_radio_role(s.user_id)='admin'));
 return jsonb_build_object('active',true,'peers',peers);
end $$;
revoke all on function private.ft_radio_live_peers(uuid,text) from public,anon;
grant execute on function private.ft_radio_live_peers(uuid,text) to authenticated;
create or replace function public.ft_radio_live_peers(p_token uuid,p_op text)
returns jsonb language sql security invoker set search_path='' as $$
 select private.ft_radio_live_peers(p_token,p_op)
$$;
revoke all on function public.ft_radio_live_peers(uuid,text) from public,anon;
grant execute on function public.ft_radio_live_peers(uuid,text) to authenticated;

create or replace function private.ft_radio_live_topic_allowed(p_topic text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); sid uuid; a uuid; d uuid;
begin
 if u is null or p_topic is null or p_topic !~ '^ft-radio-live:[0-9a-f-]{36}:[0-9a-f-]{36}$' then return false;end if;
 if auth.jwt()->'app_metadata'->>'fast_trip_play_test' is not null then return false;end if;
 begin
  sid:=nullif(auth.jwt()->>'session_id','')::uuid;
  a:=split_part(p_topic,':',2)::uuid;d:=split_part(p_topic,':',3)::uuid;
 exception when invalid_text_representation then return false;end;
 if sid is null then return false;end if;
 return exists(select 1 from private.ft_radio_presence ap cross join private.ft_radio_presence dp
 where ap.token=a and dp.token=d and ap.user_id<>dp.user_id
 and ap.expires_at>now() and dp.expires_at>now()
 and private.ft_radio_role(ap.user_id)='admin' and private.ft_radio_role(dp.user_id)='driver'
 and exists(select 1 from auth.sessions s where s.id=ap.auth_session and s.user_id=ap.user_id)
 and exists(select 1 from auth.sessions s where s.id=dp.auth_session and s.user_id=dp.user_id)
 and ((ap.user_id=u and ap.auth_session=sid) or (dp.user_id=u and dp.auth_session=sid)));
end $$;
revoke all on function private.ft_radio_live_topic_allowed(text) from public,anon;
grant execute on function private.ft_radio_live_topic_allowed(text) to authenticated;
create policy "ft live radio receive" on realtime.messages for select to authenticated
 using (extension='broadcast' and (select private.ft_radio_live_topic_allowed(realtime.topic())));
create policy "ft live radio transmit" on realtime.messages for insert to authenticated
 with check (extension='broadcast' and (select private.ft_radio_live_topic_allowed(realtime.topic())));
