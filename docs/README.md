# Nexus documentation

Start with the [project README](../README.md). This page lists every document, grouped by what you want to do.

## Start here

- [Self-hosting guide](guides/self-hosting.md): install Nexus on a fresh Debian or Ubuntu host, first admin, updates, Tailscale HTTPS.
- [Environment reference](guides/env-reference.md): every `.env` variable in one table.
- [Backup and restore](guides/backup-restore.md): what to save, exact commands, rollback.
- [Security overview](security-overview.md): the owner's checklist.

## Use it

- [Sharing](guides/sharing.md): invite people, share lists, calendars and the smart home, revoke.
- [How sharing works](sharing-model.md): owners, instances, items, shares, view vs edit, and how the server enforces it.
- [Settings](settings.md): name, e-mail, password, display preferences, and (admins) who may register.
- [Two-step sign-in](guides/two-factor.md): authenticator-app codes, backup codes, lost phone.
- [Smart home and printer: first 10 minutes](guides/smart-home-and-printer.md)
- [Android app guide](guides/android-app.md)
- [Home Assistant integration](integrations/home-assistant.md)
- [Bambu printer integration](integrations/bambu.md)
- [Google OAuth setup](google-oauth.md)

## Run it

- [Self-hosting guide](guides/self-hosting.md)
- [Environment reference](guides/env-reference.md)
- [Backup and restore](guides/backup-restore.md)
- [HTTPS plan](HTTPS_PLAN.md): Tailscale HTTPS (Option A) and alternatives.
- [Building the Android APK](building-the-apk.md)
- [Play Protect and developer verification](play-protect.md)
- [Host service: updates and power from the Server page](deploy/host-service.md)
- [Firebase push for app updates](guides/firebase-push.md): optional push when a new app version is published (free).

## How it works

- [Architecture](architecture.md): containers, request flow, secrets, glossary.
- [Stack explained](STACK.md): each technology, why it was chosen, and the v2 additions.
- [Plan and decisions (ADRs)](PLAN.md)
- [Security model](security-model.md), [Security overview](security-overview.md), [ASVS L2 checklist](asvs-l2.md), [Security audit](SECURITY_AUDIT.md)
- [Evaluation of other sign-in methods](evaluation-other-logins.md)
- [Module briefs](briefs.md): the small card each module shows on the home page.
- [Current state of v1](CURRENT_STATE.md) and [progress log](PROGRESS.md)

## Develop

- [CONTRIBUTING.md](../CONTRIBUTING.md): dev setup, conventions, adding an endpoint or a string.
- [CLAUDE.md](../CLAUDE.md): project memory and rules.
- [Design tokens](design-tokens.md)
- API contract: `contracts/openapi.yaml`.
