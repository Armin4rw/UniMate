# UniMate MVP 0.1

Persian RTL responsive student planner prototype.

## Included
- Dashboard with student overview
- Weekly class timetable
- Add and complete tasks
- Add and remove exams
- Add and remove class entries
- Local browser persistence via localStorage
- Installable PWA manifest and basic offline shell

## Run
Serve this folder over localhost or HTTPS. Service workers do not work from a file:// URL.

## MVP boundary
This is an interactive frontend prototype. Records are stored in the current browser only. No accounts, cloud sync, shared classrooms, push notifications, or payment processing are implemented yet.

## Next milestone
Add a Cloudflare Worker API and D1 database, authentication, per-user authorization, classroom membership, and server-side validation before public release.