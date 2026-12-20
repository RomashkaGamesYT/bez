-- Isolated schema: the browser can execute one RPC, never read the underlying rows.
create schema bez_private;
revoke all on schema bez_private from public, anon, authenticated;
grant usage on schema bez_private to authenticated;

create table bez_private.profiles (
  uid uuid primary key references auth.users(id) on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9_]{3,24}$'),
  direct boolean not null default true,
  random_mail boolean not null default false
);
create table bez_private.threads (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (length(subject) between 1 and 100),
  stamp smallint not null check (stamp between 0 and 5)
);
create table bez_private.boxes (
  owner_id uuid references bez_private.profiles on delete cascade,
  thread_id uuid references bez_private.threads on delete cascade,
  star boolean not null default false,
  unread boolean not null default false,
  hidden boolean not null default false,
  primary key (owner_id,thread_id)
);
create index boxes_thread on bez_private.boxes(thread_id);
create table bez_private.letters (
  seq bigint generated always as identity primary key,
  thread_id uuid not null references bez_private.threads on delete cascade,
  author_id uuid references bez_private.profiles on delete set null,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index letter_thread on bez_private.letters(thread_id,seq desc);
create index letter_rate on bez_private.letters(author_id,created_at);
create table bez_private.drafts (
  owner_id uuid references bez_private.profiles on delete cascade,
  id uuid default gen_random_uuid(),
  content jsonb not null,
  modified timestamptz not null default now(),
  primary key(owner_id,id)
);
create table bez_private.blocks (
  owner_id uuid references bez_private.profiles on delete cascade,
  blocked_id uuid references bez_private.profiles on delete cascade,
  id uuid unique not null default gen_random_uuid(),
  primary key(owner_id,blocked_id)
);
create table bez_private.reports (
  reporter uuid references bez_private.profiles on delete cascade,
  thread_id uuid references bez_private.threads on delete cascade,
  created_at timestamptz not null default now(),
  primary key(reporter,thread_id)
);

alter table bez_private.profiles enable row level security;
alter table bez_private.threads enable row level security;
alter table bez_private.boxes enable row level security;
alter table bez_private.letters enable row level security;
alter table bez_private.drafts enable row level security;
alter table bez_private.blocks enable row level security;
alter table bez_private.reports enable row level security;
revoke all on all tables in schema bez_private from public, anon, authenticated;
revoke all on all sequences in schema bez_private from public, anon, authenticated;

create function bez_private.dispatch(op text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor constant uuid := auth.uid();
  account bez_private.profiles%rowtype;
  recipient uuid;
  key_id uuid;
  note text := btrim(coalesce(payload->>'body',''));
  title text := btrim(coalesce(payload->>'subject',''));
  destination text := lower(regexp_replace(btrim(coalesce(payload->>'to','')), '^@',''));
  surprise boolean := coalesce(payload->'random' = 'true'::jsonb,false);
  mark int;
  result jsonb;
begin
  if actor is null then raise exception 'login_required'; end if;
  if op is null or payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>32000 then
    raise exception 'invalid_input';
  end if;

  if op='claim' then
    insert into bez_private.profiles(uid,handle) values(actor,lower(btrim(payload->>'handle')))
      on conflict do nothing;
    if not exists(select from bez_private.profiles where uid=actor) then raise exception 'handle_taken'; end if;
    return '{}'::jsonb;
  end if;
  select * into account from bez_private.profiles where uid=actor;
  if not found then return '{"needsHandle":true}'::jsonb; end if;

  if op='state' then
    select jsonb_build_object(
      'me',jsonb_build_object('handle',account.handle,'direct',account.direct,'random',account.random_mail),
      'mail',coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',t.id,'subject',t.subject,'stamp',t.stamp,'star',b.star,'unread',b.unread,
          'body',l.body,'time',floor(extract(epoch from l.created_at)*1000),
          'mine',l.author_id is not distinct from actor,
          'sent',exists(select from bez_private.letters x where x.thread_id=t.id and x.author_id=actor),
          'inbox',exists(select from bez_private.letters x where x.thread_id=t.id and x.author_id is distinct from actor)
        ) order by l.seq desc)
        from bez_private.boxes b join bez_private.threads t on t.id=b.thread_id
        cross join lateral (select * from bez_private.letters where thread_id=t.id order by seq desc limit 1) l
        where b.owner_id=actor and not b.hidden
      ),'[]'::jsonb),
      'drafts',coalesce((
        select jsonb_agg(d.content || jsonb_build_object('id',d.id,'draft',true,
          'time',floor(extract(epoch from d.modified)*1000)) order by d.modified desc)
        from bez_private.drafts d where d.owner_id=actor
      ),'[]'::jsonb),
      'blocks',coalesce((
        select jsonb_agg(jsonb_build_object('id',id) order by id)
        from bez_private.blocks where owner_id=actor
      ),'[]'::jsonb)
    ) into result;
    return result;
  end if;

  if op='settings' then
    update bez_private.profiles set direct=coalesce(payload->>'direct','false')::boolean,
      random_mail=coalesce(payload->>'random','false')::boolean where uid=actor;
    return '{}'::jsonb;
  elsif op='unblock' then
    delete from bez_private.blocks where owner_id=actor and id=(payload->>'id')::uuid;
    return '{}'::jsonb;
  elsif op='discard' then
    delete from bez_private.drafts where owner_id=actor and id=(payload->>'id')::uuid;
    return '{}'::jsonb;
  end if;

  if op in ('send','reply','draft') then
    if length(note)>4000 or length(title)>100 or length(destination)>32 then raise exception 'invalid_input'; end if;
    -- Serialize writes per account, including simultaneous tabs.
    perform 1 from bez_private.profiles where uid=actor for update;
    if op<>'draft' then
      if note='' then raise exception 'invalid_input'; end if;
      if (select count(*) from bez_private.letters where author_id=actor and created_at>now()-interval '1 minute')>=12
      then raise exception 'rate_limited'; end if;
    end if;
  end if;
  if op in ('send','draft') then
    mark := (payload->>'stamp')::int;
    if mark is null or mark not between 0 and 5 then raise exception 'invalid_input'; end if;
    key_id := nullif(payload->>'draft','')::uuid;
    if op='draft' then
      if key_id is null and (select count(*) from bez_private.drafts where owner_id=actor)>=100
      then raise exception 'draft_limit'; end if;
      if key_id is not null and not exists(select from bez_private.drafts where owner_id=actor and id=key_id)
      then raise exception 'unavailable'; end if;
      key_id := coalesce(key_id,gen_random_uuid());
      insert into bez_private.drafts(owner_id,id,content) values(actor,key_id,
        jsonb_build_object('body',note,'subject',title,'to',destination,'random',surprise,'stamp',mark))
        on conflict(owner_id,id) do update set content=excluded.content,modified=now();
      return jsonb_build_object('id',key_id);
    end if;
    select p.uid into recipient from bez_private.profiles p
      where p.uid<>actor and ((surprise and p.random_mail) or (not surprise and p.handle=destination and p.direct))
      and not exists(select from bez_private.blocks bl where
        (bl.owner_id=actor and bl.blocked_id=p.uid) or (bl.owner_id=p.uid and bl.blocked_id=actor))
      order by random() limit 1;
    if recipient is null then raise exception 'no_recipient'; end if;
    delete from bez_private.drafts where owner_id=actor and id=key_id;
    insert into bez_private.threads(subject,stamp) values(coalesce(nullif(title,''),'Без темы'),mark) returning id into key_id;
    insert into bez_private.boxes(owner_id,thread_id) values(actor,key_id),(recipient,key_id);
  else
    key_id := (payload->>'id')::uuid;
    if not exists(select from bez_private.boxes where thread_id=key_id and owner_id=actor)
      then raise exception 'unavailable'; end if;
    if op='read' then
      update bez_private.boxes set unread=false where owner_id=actor and thread_id=key_id;
      select jsonb_agg(jsonb_build_object('mine',author_id is not distinct from actor,
        'body',body,'time',floor(extract(epoch from created_at)*1000)) order by seq)
        into result from bez_private.letters where thread_id=key_id;
      return jsonb_build_object('letters',result);
    elsif op='star' then
      update bez_private.boxes set star=not star where owner_id=actor and thread_id=key_id;
    elsif op='hide' then
      update bez_private.boxes set hidden=(payload->>'hidden')::boolean where owner_id=actor and thread_id=key_id;
    elsif op='report' then
      insert into bez_private.reports(reporter,thread_id) values(actor,key_id) on conflict do nothing;
    elsif op in ('block','reply') then
      select owner_id into recipient from bez_private.boxes where thread_id=key_id and owner_id<>actor;
      if recipient is null then raise exception 'unavailable'; end if;
      if op='block' then
        insert into bez_private.blocks(owner_id,blocked_id) values(actor,recipient) on conflict do nothing;
      elsif exists(select from bez_private.blocks where (owner_id=actor and blocked_id=recipient) or
        (owner_id=recipient and blocked_id=actor)) then raise exception 'unavailable';
      end if;
    else raise exception 'invalid_input';
    end if;
  end if;
  if op in ('send','reply') then
    insert into bez_private.letters(thread_id,author_id,body) values(key_id,actor,note);
    update bez_private.boxes set hidden=false, unread=(owner_id<>actor) where thread_id=key_id;
  end if;
  return jsonb_build_object('id',key_id);
exception
  when data_exception or integrity_constraint_violation then raise exception 'invalid_input';
end;
$$;

revoke all on function bez_private.dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function bez_private.dispatch(text,jsonb) to authenticated;

create function public.bez_mail(op text,payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select bez_private.dispatch(op,payload);
$$;
revoke all on function public.bez_mail(text,jsonb) from public,anon,authenticated;
grant execute on function public.bez_mail(text,jsonb) to authenticated;
