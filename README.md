
Demo video
[https://youtu.be/sOhpL5gOfeE]

Live deployment
App: https://www.cviola.tech (also reachable at https://cviola.tech)

# InsureTrack

A tracker for vehicle insurance renewals, policies, and claims, built for
private car owners and matatu/taxi/delivery drivers who currently track this
on paper (or not at all) and end up driving with lapsed cover because
nobody reminded them in time.

Add a vehicle by VIN, get make/model/year auto-filled from the free
[NHTSA vPIC VIN decode API](https://vpic.nhtsa.dot.gov/api/), log a policy
and its claims, see anything renewing within 14 days flagged front and
center on the dashboard, and track how much of the sum insured is left
after each claim.

## Tech stack

- **Backend:** Node.js + Express, `pg` (raw SQL, no ORM)
- **Frontend:** Plain HTML/CSS/JS, no framework, no build step
- **Database:** PostgreSQL, shared by both app servers
- **Auth:** Session cookies, `bcryptjs` password hashing, sessions stored
  in Postgres (`connect-pg-simple`) so either app server can serve any
  logged-in user
- **Deployment:** Two identical app servers (web-01, web-02) under
  systemd, behind an HAProxy load balancer (lb-01) doing round robin.
  An nginx config is also included as an alternative (see
  `deployment/nginx-lb.conf`), but the live deployment uses HAProxy
  since lb-01 already had it installed for a prior assignment.

## Project structure

```
server/
  index.js          Express app, sessions, /healthz, static file serving
  db/
    schema.sql       Table definitions (run once via `npm run migrate`)
    pool.js          pg connection pool + DATE type-parser fix (see below)
    migrate.js       Applies schema.sql
  lib/
    vin.js           VIN format validation (shared shape with client-side check)
    nhtsa.js         NHTSA VIN decode call, with timeout + graceful failure
    asyncHandler.js  Wraps async route handlers so thrown errors reach Express
  middleware/auth.js Session-based route guard
  routes/            auth.js, vehicles.js, claims.js
public/
  index.html         Login / sign up
  dashboard.html      Vehicle list + renewal alerts
  vehicle.html        Policy + claims log for one vehicle
  css/style.css       Design tokens + all styling
  js/                 api.js (fetch helper), auth.js, dashboard.js, vehicle.js
deployment/
  haproxy-lb.cfg      lb-01 config actually in use: round robin + /healthz
  nginx-lb.conf       lb-01 config, alternative if HAProxy isn't already there
  insuretrack.service systemd unit for web-01 / web-02
  deploy.sh           Deploy/update script to run on each app server
```

## Running locally

Requirements: Node.js 18+, a Postgres instance reachable from your machine.

```bash
npm install
cp .env.example .env    # edit DATABASE_URL / SESSION_SECRET as needed
npm run migrate         # creates tables (safe to re-run)
npm start                # http://localhost:3000
```

No local Postgres? The quickest option:

```bash
docker run -d --name insuretrack-pg \
  -e POSTGRES_USER=insuretrack -e POSTGRES_PASSWORD=insuretrack -e POSTGRES_DB=insuretrack \
  -p 5432:5432 postgres:16-alpine
```

then point `DATABASE_URL` in `.env` at `postgres://insuretrack:insuretrack@localhost:5432/insuretrack`.

### Env vars

| Var             | Purpose                                           |
|-----------------|----------------------------------------------------|
| `DATABASE_URL`  | Postgres connection string                        |
| `SESSION_SECRET`| Signs the session cookie, set a long random value in production |
| `PORT`          | App listen port (default 3000)                    |
| `INSTANCE_NAME` | Free-text label returned by `/healthz` and `/api/instance`, set to `web-01` / `web-02` in production so you can prove which server answered a request |

## What clients can do

- Sign up, log in, and add a vehicle by VIN (make/model/year auto-filled
  from NHTSA where the VIN is recognized).
- Attach a policy to a vehicle: insurer, policy number, premium, coverage
  type, sum insured, start date, and renewal date.
- See the renewal date on the dashboard, with anything due inside 14 days
  called out as an alert (and anything already past due flagged separately).
- Report a claim against a vehicle: date, description, amount, and status
  (filed, approved, or denied).
- See the running balance left on the sum insured after each claim, so
  the effect of an approved claim on remaining cover is visible at a
  glance rather than something the owner has to work out by hand.
- Sort and filter the claims log by date, amount, or status.
- Cross-check a vehicle's plate against a third-party insurance registry
  ([Check Car Insurance Italy](https://rapidapi.com/) on RapidAPI). This
  registry covers Italian-registered plates, so most vehicles here will
  come back with no match; that's expected, and shown as such rather than
  treated as an error.

## Deployment architecture

```
        Internet
           |
      [ lb-01 ]  HAProxy, round robin, :80
       /        \
 [ web-01 ]   [ web-02 ]   Node/Express app, systemd, :3000
       \        /
     [ Postgres ]          shared instance
```

**Where Postgres lives:** on `web-01`, not a separate data host. For a
two-server assignment deployment, standing up a third VM just to hold
Postgres is overhead the setup doesn't need since one of the two app
servers already exists and is a fine host for it. (For a real production
deployment past this scope, a managed/dedicated DB host is the better
call, noted here so the tradeoff is explicit, not accidental.)

Both app servers are stateless: no local session store, no SQLite, no
in-memory state. Every request from either server reads and writes the
same Postgres instance, including the session table, which is what makes
it safe for the load balancer to send consecutive requests from the same
browser to either server.

**Restricting Postgres to the app servers only**, on the Postgres host
(web-01):

```bash
# /etc/postgresql/16/main/pg_hba.conf: allow only web-02's private IP
host    insuretrack   insuretrack   WEB_02_PRIVATE_IP/32   scram-sha-256

# /etc/postgresql/16/main/postgresql.conf
listen_addresses = 'localhost,WEB_01_PRIVATE_IP'

# ufw, if in use: only accept 5432 from web-02
sudo ufw allow from WEB_02_PRIVATE_IP to any port 5432
```

## Step-by-step deployment

**1. Provision Postgres on web-01:**

```bash
sudo apt install postgresql
sudo -u postgres psql -c "CREATE USER insuretrack WITH PASSWORD 'CHANGE_ME';"
sudo -u postgres psql -c "CREATE DATABASE insuretrack OWNER insuretrack;"
# then lock pg_hba.conf / listen_addresses / ufw as above and restart postgresql
```

**2. On each app server (web-01 and web-02):**

```bash
git clone <this repo> /opt/insuretrack
cd /opt/insuretrack
npm ci --omit=dev
cp .env.example .env
# edit .env: DATABASE_URL points at web-01's private IP (both servers,
# including web-01 itself, connect over the private network, not
# localhost, so the connection string is identical on both), and set
# INSTANCE_NAME=web-01 or web-02 respectively.
npm run migrate            # only needs to succeed once total; safe to re-run
sudo cp deployment/insuretrack.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now insuretrack
```

(`deployment/deploy.sh <instance-name>` scripts steps 2 onward for
repeat deploys.)

**3. Configure lb-01:**

If HAProxy is already installed (it was here, reused from a prior
assignment's load balancer):

```bash
sudo cp /etc/haproxy/haproxy.cfg /etc/haproxy/haproxy.cfg.bak-$(date +%Y%m%d%H%M%S)
sudo cp deployment/haproxy-lb.cfg /etc/haproxy/haproxy.cfg
# edit WEB_01_PRIVATE_IP / WEB_02_PRIVATE_IP to the two private IPs
sudo haproxy -c -f /etc/haproxy/haproxy.cfg   # validate before reloading
sudo systemctl reload haproxy
```

Otherwise, with nginx:

```bash
sudo cp deployment/nginx-lb.conf /etc/nginx/sites-available/insuretrack-lb
# edit WEB_01_IP / WEB_02_IP to the two private IPs
sudo ln -s /etc/nginx/sites-available/insuretrack-lb /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## Verifying the load balancer actually splits traffic

Each app server reports its own `INSTANCE_NAME` via `GET /api/instance`.
From any machine that can reach lb-01:

```bash
for i in $(seq 1 10); do curl -s http://LB_01_IP/api/instance; echo; done
```

Expect to see `web-01` and `web-02` alternating in the output, which is
the round-robin proof. `GET /healthz` on the load balancer proxies to
whichever backend the LB picks next, and returns `{"status":"ok"}` only if
that backend's Postgres check also passes, so it's a real health check,
not just "the process is running." HAProxy's active health check (also
against `/healthz`) marks a backend `DOWN` and stops sending it traffic
if that check ever fails, visible live at `http://LB_01_IP:8404/stats`
(bound to the LB's public interface but not opened in ufw by default;
tunnel with `ssh -L 8404:localhost:8404 ubuntu@LB_01_IP` to view it).

## Live deployment

| Role   | Public IP      | Private IP     |
|--------|-----------------|-----------------|
| web-01 | 3.82.243.236    | 10.227.61.134   |
| web-02 | 44.210.112.183  | 10.227.29.87    |
| lb-01  | 3.84.61.96      | 10.227.104.231  |

- App: `https://www.cviola.tech/` (HTTP redirects to HTTPS; also reachable
  directly at `http://3.84.61.96/`)
- Note: `cviola.tech` (root, no `www`) currently resolves straight to
  web-01, bypassing the load balancer. That's an existing DNS record
  outside this deployment's scope to change. Use the `www` subdomain or
  the LB's IP to actually exercise round robin.
- Postgres lives on web-01, restricted via `pg_hba.conf`,
  `listen_addresses`, and ufw to only accept connections from web-02's
  and web-01's own private IPs.
- ufw on all three servers denies everything by default except: 22
  (SSH) everywhere, 80 and 443 on lb-01, 3000 on web-01/web-02 from
  lb-01's private IP only, and 5432 on web-01 from web-02's private IP
  only.

## Design decisions / ambiguity calls

- **One policy per vehicle, not a history log.** The spec says "track a
  policy per vehicle" (singular), so a vehicle has exactly one policy
  row that gets overwritten on renewal (`PUT /api/vehicles/:id/policy`,
  upsert). If policy history mattered, this would be a one-to-many table
  instead, flagged here as a possible follow-up rather than built
  speculatively.
- **Balance after each claim** is computed from the policy's sum insured
  minus a running total of approved claim amounts, in claim date order
  (ties broken by claim id). Filed and denied claims don't reduce the
  balance since no money has actually gone out against them; only an
  approved claim does. This is computed server-side (in
  `server/routes/vehicles.js`) so the frontend never has to duplicate
  the math, and it's recalculated fresh on every request rather than
  stored, so editing a claim's status can never leave a stale balance
  behind.
- **VIN validation** uses the standard 17-character charset excluding
  `I`, `O`, `Q` (real VINs never contain them), checked client-side before
  submit and server-side before ever calling NHTSA, so a malformed VIN
  never wastes an external request.
- **NHTSA failure handling:** not-found VINs, and any timeout/network
  error (5s timeout), return `{ ok: false }` from `GET
  /api/vehicles/decode/:vin` rather than an error status. The frontend
  treats that identically (show manual make/model/year fields) whether
  the VIN was simply unrecognized or NHTSA was unreachable.
- **Sessions in Postgres, not in-memory:** required for round robin to
  work at all with two stateless app servers. An in-memory session
  store would mean a user's second request landing on the other server
  looks logged out.
- **Sort/filter/search run client-side** against the already-fetched
  vehicle/claims list, not as server query params. The data set per
  owner is small, and it keeps both the API and the frontend simpler for
  an assignment-scoped app.
- **A real bug worth calling out:** Postgres `DATE` columns get parsed
  into JS `Date` objects in local time by default in `pg`; serializing
  that to JSON on a server not running in UTC shifts the date by a day.
  Fixed by registering a type parser that keeps `DATE` columns as plain
  `YYYY-MM-DD` strings (`server/db/pool.js`), worth knowing about if you
  add other date columns later.

## Credits

- Vehicle data from the National Highway Traffic Safety Administration's
  [vPIC VIN decode API](https://vpic.nhtsa.dot.gov/api/), free, no key
  required.
- Insurance record lookup from Check Car Insurance Italy, via
  [RapidAPI](https://rapidapi.com/). Requires a `RAPIDAPI_KEY` (see
  `.env.example`) and a subscription to that API on RapidAPI's own
  dashboard; without either, the app reports the lookup as unavailable
  rather than failing.
