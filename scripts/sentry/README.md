# Running the simulator against Sentry WMS

[Sentry WMS](https://github.com/hightower-systems/sentry-wms) (Apache-2.0) is an open-source WMS. The simulator only calls its HTTP API; no Sentry code is in this repo.

## 1. Run Sentry (outside this repo)

```bash
git clone https://github.com/hightower-systems/sentry-wms.git   # anywhere except inside this repo
cd sentry-wms
cp .env.example .env
# Fill in .env locally:
#   JWT_SECRET, SENTRY_TOKEN_PEPPER, SENTRY_PUBSUB_HMAC_KEY, REDIS_PASSWORD:  python -c "import secrets; print(secrets.token_hex(32))"
#   SENTRY_ENCRYPTION_KEY:  python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
# For a browser sim, add its origin (e.g. http://localhost:8081) to CORS_ORIGINS.
docker compose up -d
curl http://localhost:5000/api/health        # {"service":"sentry-wms","status":"ok"}
```

Never commit Sentry's `.env` or any password. The `sentry-celery` container may crash-loop (an upstream redis-py version mismatch). That only affects background connector jobs, not the endpoints used here.

## 2. One-time credentials

```bash
node scripts/sentry/setup_live.js            # --url http://localhost:5000
```

On a fresh install this logs in as `admin/admin`, completes the forced password change with a random password, and creates the picker users `sim-picker-1` and `sim-picker-2`. Everything goes to `~/.3d-wms-sentry/sentry.env`, which is outside the repo; override the path with `SENTRY_ENV_FILE`.

Use one Sentry user per simulated picker: Sentry's wave-create cancels the caller's own open batches ("no-resume"), so pickers that share one account cancel each other's waves.

## 3. Seed

```bash
node scripts/sentry/seed_sentry.js --waves 3                  # write files only
node scripts/sentry/seed_sentry.js --date 2023-01-05 --post --release \
     --warehouse-id 2 --warehouse-code SIM                    # also import into Sentry
```

This writes `zones.json`, `bins.csv`, `items.csv`, `inventory-adjustments.csv`, `sales-orders.csv` and `manifest.json` (default folder: `<tmp>/3d-wms-sentry-seed`). With `--post`, the script looks up the warehouse by `--warehouse-code` (default `SIM3D`) and creates it when missing. `--warehouse-id` is used only when given explicitly. Never seed into Sentry's demo warehouses (`APT-LAB` is #1). Item SKUs, SO numbers and PO numbers are global in Sentry, so a second warehouse reuses the items and reports the SOs as already present. The script exits non-zero if any import row fails. Mapping:

| Simulator | Sentry |
|---|---|
| Location `A-14-11`, levels 1-2 | Bin `A-14-11`, `Pickable`, zone = aisle letter |
| Levels 3-4 (reserve) | `Pickable`, zone `RSV`, `pick_sequence` ≥ 1,000,000 (Sentry has no reserve type) |
| Receiving / packing | `STG-IN-01`, `PACK-01`, `Staging` |
| Walk order | `pick_sequence`: a static serpentine walk, unique per bin |
| SKU `REF\|size` | item `REF-size`; UPC from a GS1 prefix-2 in-house number |
| Customer_Order in a wave | SO `SO-<wave>-<order>` |
| Replenishment | `POST /api/transfers/move`, reason `REPLENISH` (Sentry has no replenishment entity) |

**Data honesty.** The opening stock is synthetic (`inventory.js`, seed 9173). Every stock row's memo says so, and so does `manifest.json`. The dataset does not link order lines to SKUs, so that assignment is synthetic too.

## 4. Point the simulator at Sentry

- **Node:** set `WMS=sentry`, `SENTRY_URL` and `SENTRY_ENV_FILE`, or pass a config to `new SentryWms({...})` (see `src/core/sim/wms/README.md`).
- **Browser:** add `?wms=sentry&wmsUrl=http://localhost:5000`. Do not put passwords in the URL. The page should prompt for them, or take a short-lived JWT (`token` in the config). Sentry's `CORS_ORIGINS` must include the sim's origin.

## 5. Tests

```bash
npm run test:wms                              # LocalWms vs SentryWms against fake_sentry.js (no Docker)
node scripts/test_wms_adapter.js --live       # same scenarios against the live Sentry above
```

The live run creates a fresh warehouse, and tags every SO and PO with the run, so runs never collide with each other or with the demo data. `fake_sentry.js` is a contract-test double, not Sentry.
