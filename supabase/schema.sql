-- ============================================================================
-- Smart Watt Meter Online (PZEM-004T v4.0) — Supabase Time-Series Schema
-- Fitur:
--   1. Data mentah tiap 5 detik (disimpan 1 jam terakhir -> grafik 15M super halus)
--   2. Auto rata-rata per 1 menit (disimpan 7 hari terakhir -> grafik 1H & 1D halus)
--   3. Auto rata-rata per 1 jam (disimpan 2 tahun terakhir -> grafik 1W, 1Mo, ALL)
--   4. Auto-hapus data lebih tua dari 2 tahun via pg_cron
-- Jalankan seluruh script ini di Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

-- 1. Tabel Mentah (5-detik, disimpan 1 jam terakhir)
create table if not exists public.telemetry_readings (
  id bigint generated always as identity primary key,
  device_id text not null,
  created_at timestamptz not null default now(),
  voltage_v double precision not null default 0,
  current_a double precision not null default 0,
  active_power_w double precision not null default 0,
  apparent_power_va double precision not null default 0,
  reactive_power_var double precision not null default 0,
  power_factor double precision not null default 0,
  energy_kwh double precision not null default 0,
  frequency_hz double precision not null default 50,
  tariff_per_kwh double precision not null default 1444.7,
  estimated_cost_idr double precision not null default 0,
  alert_status text not null default 'NORMAL',
  sensor_connected boolean not null default true,
  rssi integer default -127
);

create index if not exists idx_telemetry_readings_device_time
  on public.telemetry_readings (device_id, created_at desc);

-- 2. Tabel Ringkasan Per-Menit (disimpan 7 hari terakhir)
create table if not exists public.telemetry_1m (
  device_id text not null,
  bucket_time timestamptz not null,
  avg_voltage_v double precision not null default 0,
  avg_current_a double precision not null default 0,
  avg_active_power_w double precision not null default 0,
  max_active_power_w double precision not null default 0,
  avg_apparent_power_va double precision not null default 0,
  avg_reactive_power_var double precision not null default 0,
  avg_power_factor double precision not null default 0,
  max_energy_kwh double precision not null default 0,
  max_cost_idr double precision not null default 0,
  sample_count bigint not null default 1,
  primary key (device_id, bucket_time)
);

-- 3. Tabel Ringkasan Per-Jam (disimpan permanen selama 2 tahun)
create table if not exists public.telemetry_1h (
  device_id text not null,
  bucket_time timestamptz not null,
  avg_voltage_v double precision not null default 0,
  avg_current_a double precision not null default 0,
  avg_active_power_w double precision not null default 0,
  max_active_power_w double precision not null default 0,
  avg_apparent_power_va double precision not null default 0,
  avg_reactive_power_var double precision not null default 0,
  avg_power_factor double precision not null default 0,
  max_energy_kwh double precision not null default 0,
  max_cost_idr double precision not null default 0,
  sample_count bigint not null default 1,
  primary key (device_id, bucket_time)
);

-- Aktifkan RLS pada semua tabel
alter table public.telemetry_readings enable row level security;
alter table public.telemetry_1m enable row level security;
alter table public.telemetry_1h enable row level security;

drop policy if exists "Allow anon insert telemetry" on public.telemetry_readings;
create policy "Allow anon insert telemetry"
  on public.telemetry_readings for insert to anon with check (true);

drop policy if exists "Allow anon select telemetry" on public.telemetry_readings;
create policy "Allow anon select telemetry"
  on public.telemetry_readings for select to anon using (true);

drop policy if exists "Allow anon select telemetry_1m" on public.telemetry_1m;
create policy "Allow anon select telemetry_1m"
  on public.telemetry_1m for select to anon using (true);

drop policy if exists "Allow anon select telemetry_1h" on public.telemetry_1h;
create policy "Allow anon select telemetry_1h"
  on public.telemetry_1h for select to anon using (true);

-- ============================================================================
-- 4. Fungsi Rollup (Rata-Rata Otomatis) & Retention (Auto Hapus > 2 Tahun)
-- ============================================================================
create or replace function public.rollup_and_cleanup_telemetry()
returns void
language plpgsql
security definer
as $$
begin
  -- A. Rata-ratakan data mentah 5-detik yang sudah lewat 1 menit ke telemetry_1m
  insert into public.telemetry_1m (
    device_id, bucket_time,
    avg_voltage_v, avg_current_a, avg_active_power_w, max_active_power_w,
    avg_apparent_power_va, avg_reactive_power_var, avg_power_factor,
    max_energy_kwh, max_cost_idr, sample_count
  )
  select
    device_id,
    date_trunc('minute', created_at) as bucket_time,
    round(avg(voltage_v)::numeric, 2)::double precision,
    round(avg(current_a)::numeric, 3)::double precision,
    round(avg(active_power_w)::numeric, 2)::double precision,
    round(max(active_power_w)::numeric, 2)::double precision,
    round(avg(apparent_power_va)::numeric, 2)::double precision,
    round(avg(reactive_power_var)::numeric, 2)::double precision,
    round(avg(power_factor)::numeric, 3)::double precision,
    round(max(energy_kwh)::numeric, 3)::double precision,
    round(max(estimated_cost_idr)::numeric, 2)::double precision,
    count(*)::bigint
  from public.telemetry_readings
  where created_at < date_trunc('minute', now())
  group by 1, 2
  on conflict (device_id, bucket_time) do update set
    avg_voltage_v = excluded.avg_voltage_v,
    avg_current_a = excluded.avg_current_a,
    avg_active_power_w = excluded.avg_active_power_w,
    max_active_power_w = greatest(public.telemetry_1m.max_active_power_w, excluded.max_active_power_w),
    avg_apparent_power_va = excluded.avg_apparent_power_va,
    avg_reactive_power_var = excluded.avg_reactive_power_var,
    avg_power_factor = excluded.avg_power_factor,
    max_energy_kwh = greatest(public.telemetry_1m.max_energy_kwh, excluded.max_energy_kwh),
    max_cost_idr = greatest(public.telemetry_1m.max_cost_idr, excluded.max_cost_idr),
    sample_count = greatest(public.telemetry_1m.sample_count, excluded.sample_count);

  -- B. Rata-ratakan data per-menit yang sudah lewat 1 jam ke telemetry_1h
  insert into public.telemetry_1h (
    device_id, bucket_time,
    avg_voltage_v, avg_current_a, avg_active_power_w, max_active_power_w,
    avg_apparent_power_va, avg_reactive_power_var, avg_power_factor,
    max_energy_kwh, max_cost_idr, sample_count
  )
  select
    device_id,
    date_trunc('hour', bucket_time) as bucket_time,
    round(avg(avg_voltage_v)::numeric, 2)::double precision,
    round(avg(avg_current_a)::numeric, 3)::double precision,
    round(avg(avg_active_power_w)::numeric, 2)::double precision,
    round(max(max_active_power_w)::numeric, 2)::double precision,
    round(avg(avg_apparent_power_va)::numeric, 2)::double precision,
    round(avg(avg_reactive_power_var)::numeric, 2)::double precision,
    round(avg(avg_power_factor)::numeric, 3)::double precision,
    round(max(max_energy_kwh)::numeric, 3)::double precision,
    round(max(max_cost_idr)::numeric, 2)::double precision,
    sum(sample_count)::bigint
  from public.telemetry_1m
  where bucket_time < date_trunc('hour', now())
  group by 1, 2
  on conflict (device_id, bucket_time) do update set
    avg_voltage_v = excluded.avg_voltage_v,
    avg_current_a = excluded.avg_current_a,
    avg_active_power_w = excluded.avg_active_power_w,
    max_active_power_w = greatest(public.telemetry_1h.max_active_power_w, excluded.max_active_power_w),
    avg_apparent_power_va = excluded.avg_apparent_power_va,
    avg_reactive_power_var = excluded.avg_reactive_power_var,
    avg_power_factor = excluded.avg_power_factor,
    max_energy_kwh = greatest(public.telemetry_1h.max_energy_kwh, excluded.max_energy_kwh),
    max_cost_idr = greatest(public.telemetry_1h.max_cost_idr, excluded.max_cost_idr),
    sample_count = greatest(public.telemetry_1h.sample_count, excluded.sample_count);

  -- C. Hapus data mentah > 1 jam (sudah terangkum di telemetry_1m)
  delete from public.telemetry_readings
  where created_at < now() - interval '1 hour';

  -- D. Hapus ringkasan 1-menit > 7 hari (sudah terangkum di telemetry_1h)
  delete from public.telemetry_1m
  where bucket_time < now() - interval '7 days';

  -- E. Auto-hapus data lebih tua dari 2 TAHUN (Retention Policy)
  delete from public.telemetry_1h
  where bucket_time < now() - interval '2 years';
end;
$$;

-- ============================================================================
-- 5. Jadwalkan pg_cron otomatis setiap 5 menit
-- ============================================================================
create extension if not exists pg_cron;

do $$
begin
  perform cron.unschedule('wattmeter_rollup_and_cleanup');
exception when others then
  null;
end $$;

select cron.schedule(
  'wattmeter_rollup_and_cleanup',
  '*/5 * * * *',
  $$select public.rollup_and_cleanup_telemetry();$$
);

-- ============================================================================
-- 6. RPC Grafik Resolusi Tinggi (15m / 1h / 1d / 1w / 1mo / all)
-- ============================================================================
create or replace function public.get_telemetry_history(
  p_device_id text,
  p_range text default '1h'
)
returns table (
  bucket_time timestamptz,
  avg_voltage_v double precision,
  avg_current_a double precision,
  avg_active_power_w double precision,
  max_active_power_w double precision,
  avg_apparent_power_va double precision,
  avg_reactive_power_var double precision,
  avg_power_factor double precision,
  max_energy_kwh double precision,
  max_cost_idr double precision,
  sample_count bigint
)
language plpgsql
stable
as $$
declare
  v_range text := lower(coalesce(p_range, '1h'));
begin
  -- 15M: Data mentah tiap 5 detik (hingga ~180 titik super halus)
  if v_range = '15m' then
    return query
    select
      t.created_at as bucket_time,
      round(t.voltage_v::numeric, 2)::double precision,
      round(t.current_a::numeric, 3)::double precision,
      round(t.active_power_w::numeric, 2)::double precision,
      round(t.active_power_w::numeric, 2)::double precision,
      round(t.apparent_power_va::numeric, 2)::double precision,
      round(t.reactive_power_var::numeric, 2)::double precision,
      round(t.power_factor::numeric, 3)::double precision,
      round(t.energy_kwh::numeric, 3)::double precision,
      round(t.estimated_cost_idr::numeric, 2)::double precision,
      1::bigint
    from public.telemetry_readings t
    where t.device_id = p_device_id
      and t.created_at >= now() - interval '15 minutes'
    order by t.created_at asc;
    return;
  end if;

  -- 1H: Resolusi per 1 menit (gabungan telemetry_1m + menit berjalan)
  if v_range = '1h' then
    return query
    with combined as (
      select
        date_trunc('minute', t.created_at) as bt,
        avg(t.voltage_v) as v, avg(t.current_a) as i,
        avg(t.active_power_w) as p, max(t.active_power_w) as mp,
        avg(t.apparent_power_va) as s, avg(t.reactive_power_var) as q,
        avg(t.power_factor) as pf, max(t.energy_kwh) as e,
        max(t.estimated_cost_idr) as c, count(*)::bigint as cnt
      from public.telemetry_readings t
      where t.device_id = p_device_id and t.created_at >= now() - interval '1 hour'
      group by 1
      union all
      select
        m.bucket_time, m.avg_voltage_v, m.avg_current_a,
        m.avg_active_power_w, m.max_active_power_w,
        m.avg_apparent_power_va, m.avg_reactive_power_var,
        m.avg_power_factor, m.max_energy_kwh, m.max_cost_idr, m.sample_count
      from public.telemetry_1m m
      where m.device_id = p_device_id and m.bucket_time >= now() - interval '1 hour'
    )
    select
      bt,
      round(avg(v)::numeric, 2)::double precision,
      round(avg(i)::numeric, 3)::double precision,
      round(avg(p)::numeric, 2)::double precision,
      round(max(mp)::numeric, 2)::double precision,
      round(avg(s)::numeric, 2)::double precision,
      round(avg(q)::numeric, 2)::double precision,
      round(avg(pf)::numeric, 3)::double precision,
      round(max(e)::numeric, 3)::double precision,
      round(max(c)::numeric, 2)::double precision,
      max(cnt)::bigint
    from combined
    group by bt
    order by bt asc;
    return;
  end if;

  -- 1D: Resolusi per 15 menit (hingga 96 titik halus)
  if v_range = '1d' then
    return query
    with src as (
      select
        to_timestamp(floor(extract(epoch from m.bucket_time) / 900) * 900) as bt,
        m.avg_voltage_v as v, m.avg_current_a as i,
        m.avg_active_power_w as p, m.max_active_power_w as mp,
        m.avg_apparent_power_va as s, m.avg_reactive_power_var as q,
        m.avg_power_factor as pf, m.max_energy_kwh as e,
        m.max_cost_idr as c, m.sample_count as cnt
      from public.telemetry_1m m
      where m.device_id = p_device_id and m.bucket_time >= now() - interval '24 hours'
      union all
      select
        to_timestamp(floor(extract(epoch from t.created_at) / 900) * 900) as bt,
        t.voltage_v, t.current_a, t.active_power_w, t.active_power_w,
        t.apparent_power_va, t.reactive_power_var, t.power_factor,
        t.energy_kwh, t.estimated_cost_idr, 1::bigint
      from public.telemetry_readings t
      where t.device_id = p_device_id and t.created_at >= now() - interval '15 minutes'
    )
    select
      bt,
      round(avg(v)::numeric, 2)::double precision,
      round(avg(i)::numeric, 3)::double precision,
      round(avg(p)::numeric, 2)::double precision,
      round(max(mp)::numeric, 2)::double precision,
      round(avg(s)::numeric, 2)::double precision,
      round(avg(q)::numeric, 2)::double precision,
      round(avg(pf)::numeric, 3)::double precision,
      round(max(e)::numeric, 3)::double precision,
      round(max(c)::numeric, 2)::double precision,
      sum(cnt)::bigint
    from src
    group by bt
    order by bt asc;
    return;
  end if;

  -- 1W: Resolusi per 1 jam (hingga 168 titik halus)
  if v_range = '1w' then
    return query
    with src as (
      select
        h.bucket_time as bt, h.avg_voltage_v as v, h.avg_current_a as i,
        h.avg_active_power_w as p, h.max_active_power_w as mp,
        h.avg_apparent_power_va as s, h.avg_reactive_power_var as q,
        h.avg_power_factor as pf, h.max_energy_kwh as e,
        h.max_cost_idr as c, h.sample_count as cnt
      from public.telemetry_1h h
      where h.device_id = p_device_id and h.bucket_time >= now() - interval '7 days'
      union all
      select
        date_trunc('hour', m.bucket_time) as bt, m.avg_voltage_v, m.avg_current_a,
        m.avg_active_power_w, m.max_active_power_w, m.avg_apparent_power_va,
        m.avg_reactive_power_var, m.avg_power_factor, m.max_energy_kwh,
        m.max_cost_idr, m.sample_count
      from public.telemetry_1m m
      where m.device_id = p_device_id and m.bucket_time >= date_trunc('hour', now())
    )
    select
      bt,
      round(avg(v)::numeric, 2)::double precision,
      round(avg(i)::numeric, 3)::double precision,
      round(avg(p)::numeric, 2)::double precision,
      round(max(mp)::numeric, 2)::double precision,
      round(avg(s)::numeric, 2)::double precision,
      round(avg(q)::numeric, 2)::double precision,
      round(avg(pf)::numeric, 3)::double precision,
      round(max(e)::numeric, 3)::double precision,
      round(max(c)::numeric, 2)::double precision,
      sum(cnt)::bigint
    from src
    group by bt
    order by bt asc;
    return;
  end if;

  -- 1Mo: Resolusi per 6 jam (hingga 120 titik halus)
  if v_range = '1mo' then
    return query
    select
      to_timestamp(floor(extract(epoch from h.bucket_time) / 21600) * 21600) as bt,
      round(avg(h.avg_voltage_v)::numeric, 2)::double precision,
      round(avg(h.avg_current_a)::numeric, 3)::double precision,
      round(avg(h.avg_active_power_w)::numeric, 2)::double precision,
      round(max(h.max_active_power_w)::numeric, 2)::double precision,
      round(avg(h.avg_apparent_power_va)::numeric, 2)::double precision,
      round(avg(h.avg_reactive_power_var)::numeric, 2)::double precision,
      round(avg(h.avg_power_factor)::numeric, 3)::double precision,
      round(max(h.max_energy_kwh)::numeric, 3)::double precision,
      round(max(h.max_cost_idr)::numeric, 2)::double precision,
      sum(h.sample_count)::bigint
    from public.telemetry_1h h
    where h.device_id = p_device_id
      and h.bucket_time >= now() - interval '30 days'
    group by 1
    order by 1 asc;
    return;
  end if;

  -- ALL (hingga 2 tahun): Resolusi per 1 hari
  return query
  select
    date_trunc('day', h.bucket_time) as bt,
    round(avg(h.avg_voltage_v)::numeric, 2)::double precision,
    round(avg(h.avg_current_a)::numeric, 3)::double precision,
    round(avg(h.avg_active_power_w)::numeric, 2)::double precision,
    round(max(h.max_active_power_w)::numeric, 2)::double precision,
    round(avg(h.avg_apparent_power_va)::numeric, 2)::double precision,
    round(avg(h.avg_reactive_power_var)::numeric, 2)::double precision,
    round(avg(h.avg_power_factor)::numeric, 3)::double precision,
    round(max(h.max_energy_kwh)::numeric, 3)::double precision,
    round(max(h.max_cost_idr)::numeric, 2)::double precision,
    sum(h.sample_count)::bigint
  from public.telemetry_1h h
  where h.device_id = p_device_id
  group by 1
  order by 1 asc;
end;
$$;

grant execute on function public.get_telemetry_history(text, text) to anon, authenticated;
