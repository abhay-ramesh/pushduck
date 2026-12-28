### 🔁 Behaviour changes to check when upgrading

- **The client's `onComplete` now runs.** It was documented as the replacement
  for `onSuccess` and was never called. If you pass both, only `onComplete` runs.
- **Finished files on the client carry `storagePath` and `publicUrl`.** The
  server always sent them; the client dropped them. Files uploaded in parts now
  also have a `presignedUrl`, as smaller files do.
