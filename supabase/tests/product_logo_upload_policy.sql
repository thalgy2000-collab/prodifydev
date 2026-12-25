-- Read-only regression test of the live upload policy, without creating files.
WITH cases (scenario, bucket, object_name, caller, expected) AS (
  VALUES
    ('own folder', 'product-logos', '11111111-1111-4111-8111-111111111111/product/logo.png', '11111111-1111-4111-8111-111111111111', true),
    ('another user folder', 'product-logos', '22222222-2222-4222-8222-222222222222/product/logo.png', '11111111-1111-4111-8111-111111111111', false),
    ('no user folder', 'product-logos', 'logo.png', '11111111-1111-4111-8111-111111111111', false),
    ('another bucket', 'avatars', '11111111-1111-4111-8111-111111111111/logo.png', '11111111-1111-4111-8111-111111111111', false),
    ('anonymous caller', 'product-logos', '11111111-1111-4111-8111-111111111111/logo.png', NULL, false)
), results AS (
  SELECT scenario, expected,
    ((xpath('/table/row/allowed/text()', query_to_xml(format(
      'SELECT COALESCE((%s), false) AS allowed FROM (VALUES (%L::text, %L::text)) AS object(bucket_id, name)',
      replace(p.with_check, 'auth.uid()', COALESCE(quote_literal(c.caller) || '::uuid', 'NULL::uuid')),
      c.bucket, c.object_name
    ), false, false, '')))[1]::text)::boolean AS allowed
  FROM cases c
  CROSS JOIN pg_policies p
  WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
    AND p.policyname = 'Authenticated users can upload product logos'
)
SELECT scenario, allowed, expected, allowed = expected AS passed
FROM results ORDER BY scenario;
