ALTER POLICY "Authenticated users can upload product logos"
ON storage.objects
TO authenticated
WITH CHECK (
  bucket_id = 'product-logos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
);