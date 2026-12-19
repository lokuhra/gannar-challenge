-- Up Migration

-- T67 (D146): the catalogue is a fixture schedule, LM-01..LM-144. Twin of `instanceOf` in
-- packages/contracts/src/demo-events.ts: a catalogue fixture is one instance, from 36 hours before
-- its kickoff to 36 hours after it (slot n kicks off n x 30 minutes after the anchor, every 3
-- days); minted ids keep instances of 90 minutes from a per-event offset. A parity test pins both.
CREATE OR REPLACE FUNCTION is_demo_event(p_event_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT p_event_id ~ '^(LM-(0[1-9]|[1-9][0-9]|1[0-3][0-9]|14[0-4])|M-[0-9a-f]{12})$'
$$;

CREATE OR REPLACE FUNCTION demo_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p_event_id ~ '^LM-(0[1-9]|[1-9][0-9]|1[0-3][0-9]|14[0-4])$' THEN
      floor((floor(extract(epoch FROM p_at) * 1000)
             - (1767571200000 + (substring(p_event_id FROM 4)::int - 1) * 1800000)
             + 129600000)::numeric / 259200000)::bigint
    ELSE
      floor((floor(extract(epoch FROM p_at) * 1000) - (
        (SELECT coalesce(sum(ascii(c)), 0) FROM regexp_split_to_table(p_event_id, '') AS c) % 90) * 60000)
        / 5400000)::bigint
  END
$$;

-- Down Migration

CREATE OR REPLACE FUNCTION demo_event_instance(p_event_id text, p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT floor((floor(extract(epoch FROM p_at) * 1000) - (
    (SELECT coalesce(sum(ascii(c)), 0) FROM regexp_split_to_table(p_event_id, '') AS c) % 90) * 60000)
    / 5400000)::bigint
$$;
CREATE OR REPLACE FUNCTION is_demo_event(p_event_id text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT p_event_id ~ '^(LM-(0[1-9]|1[0-9]|2[0-4])|M-[0-9a-f]{12})$'
$$;
