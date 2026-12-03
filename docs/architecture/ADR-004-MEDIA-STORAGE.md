# ADR-004: Media Storage

## Status

Accepted for Phase 13 planning.

## Context

Prototype videos are stored as local filesystem paths. This is unsuitable for
multi-instance deployment, signed upload/download, lifecycle management,
backup, or durable video streaming.

## Decision

Use Azure Blob Storage for production media: original uploads, processed audio,
subtitles, generated documents/images, and exported reports in separate
containers or a strict key namespace. Store the opaque object key and metadata
in PostgreSQL, never a server-local absolute path.

Use private containers, short-lived SAS or managed-identity server access,
content-type allowlisting, malware/format validation, lifecycle policies, and
tenant-scoped object keys.

## Alternatives

1. Local disk: poor availability and cannot scale across replicas.
2. AWS S3: strong object storage but conflicts with the Azure-oriented
   deployment decision unless Azure is explicitly rejected later.
3. Store media in PostgreSQL: large-object support adds database load and
   backup cost without CDN or lifecycle benefits.

## Consequences

- The media provider is abstracted behind upload, download, delete, and
  streaming interfaces.
- Signed or proxy streaming tokens are short-lived.
- File validation occurs before and after provider upload.
- Existing prototype local paths require a migration/import process.
