-- Execute inside the caller's rollback-only transaction. No email or provider call.
do $qa$
declare p uuid:=gen_random_uuid();p2 uuid:=gen_random_uuid();j uuid;j2 uuid;
 first_claim jsonb;second_claim jsonb;first_token uuid;second_token uuid;
begin
 insert into public.properties(id,name) values(p,'Synthetic notification lease QA'),(p2,'Foreign notification QA');
 j:=hotel_private.enqueue_notification(p,'qa:'||gen_random_uuid()::text,'service_arrangement','{"resourceName":"Synthetic venue"}'::jsonb);
 j2:=hotel_private.enqueue_notification(p,'qa:'||gen_random_uuid()::text,'service_arrangement','{"resourceName":"Synthetic review"}'::jsonb);
 execute 'set local role service_role';
 if public.hotel_claim_notification(p2,j) is not null then raise exception 'Foreign lease accepted';end if;
 first_claim:=public.hotel_claim_notification(p,j);first_token:=(first_claim->>'token')::uuid;
 if first_claim->>'state' is distinct from 'claimed' or first_token is null then raise exception 'Initial claim failed';end if;
 if public.hotel_claim_notification(p,j) is not null then raise exception 'Second worker overwrote active lease';end if;
 if not public.hotel_finish_notification(p,j,first_token,false) then raise exception 'Retry acknowledgement failed';end if;
 if public.hotel_claim_notification(p,j) is not null then raise exception 'Retry schedule bypassed';end if;
 execute 'reset role';
 update public.notification_jobs set scheduled_at=clock_timestamp()-interval '1 second' where id=j;
 execute 'set local role service_role';
 second_claim:=public.hotel_claim_notification(p,j);second_token:=(second_claim->>'token')::uuid;
 if second_claim->>'state' is distinct from 'claimed' or second_token is null or second_token=first_token then raise exception 'Retry lease missing';end if;
 if public.hotel_finish_notification(p,j,first_token,true) then raise exception 'Stale worker accepted';end if;
 if public.hotel_claim_notification(p,j) is not null then raise exception 'Retry lease overwritten';end if;
 execute 'reset role';
 update hotel_private.notification_deliveries set lease_expires_at=clock_timestamp()-interval '1 second' where job_id=j;
 execute 'set local role service_role';
 first_claim:=public.hotel_claim_notification(p,j);first_token:=(first_claim->>'token')::uuid;
 if first_claim->>'state' is distinct from 'claimed' or first_token is null or first_token=second_token then raise exception 'Expired lease was not recovered';end if;
 if public.hotel_finish_notification(p,j,second_token,true) then raise exception 'Expired worker accepted after takeover';end if;
 if not public.hotel_finish_notification(p,j,first_token,true) or public.hotel_claim_notification(p,j) is not null then raise exception 'Completed lease state invalid';end if;
 execute 'reset role';
 if not exists(select 1 from public.notification_jobs where id=j and status='sent' and sent_at is not null) then raise exception 'Final sent state missing';end if;
 update hotel_private.notification_deliveries set first_attempt_at=clock_timestamp()-interval '24 hours' where job_id=j2;
 execute 'set local role service_role';
 if public.hotel_claim_notification(p,j2) is distinct from '{"state":"review"}'::jsonb or public.hotel_claim_notification(p,j2) is not null then raise exception 'Expired delivery was not isolated for review';end if;
 execute 'reset role';
 if not exists(select 1 from public.notification_jobs where id=j2 and status='failed') then raise exception 'Review state not recorded';end if;
end $qa$;
