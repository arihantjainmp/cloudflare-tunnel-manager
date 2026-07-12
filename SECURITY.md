# Security Policy

## Reporting a vulnerability

Please report security issues privately via GitHub's **"Report a vulnerability"**
feature (Security → Advisories) on this repository, or by emailing the
maintainers. Do **not** open a public issue for security problems.

We aim to acknowledge reports within a few days and will keep you updated on
remediation progress.

## Scope & hardening notes

This tool manages Cloudflare tunnels and, optionally, reads the Docker socket.
Keep the following in mind when deploying:

- **Docker socket**: mount it read-only (`:ro`). Read access to the Docker
  socket still exposes metadata about all containers; only mount it if you want
  discovery.
- **UI exposure**: the UI is protected by a username/password login. For
  internet-facing deployments, additionally place it behind Cloudflare Access
  or another authenticating proxy, and set `COOKIE_SECURE=true` when serving
  over HTTPS.
- **Secrets**: `cert.pem`, tunnel credentials, the SQLite DB, and the session
  secret all live in the `/data` volume. Protect it accordingly.
- **Rate limiting**: login is rate-limited, but a strong password is still your
  primary defense.

## Supported versions

The latest released version receives security fixes. Older versions are not
maintained.
