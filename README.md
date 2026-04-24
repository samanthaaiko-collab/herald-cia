# Herald — LinkedIn DM Being for CIA

Herald is the LinkedIn DM being, modeled exactly after Echo (Nadav's SMS being) in CIA.

## What it does
- **Send** personalized LinkedIn DMs via Unipile (Athena writes every message using Claude + 4-12-4 framework)
- **Read inbox** — checks who replied and needs a response
- **Auto-reply webhook** — Unipile fires this when someone messages you, Athena responds automatically

## Endpoints
| Endpoint | Method | What |
|----------|--------|------|
| `/api/herald/send` | POST | Send DM to one or more LinkedIn contacts |
| `/api/herald/inbox` | GET | Read inbox, see who needs a reply |
| `/api/herald/webhook` | POST | Auto-reply (register this URL in Unipile) |

## Environment Variables Required
```
UNIPILE_API_KEY=
UNIPILE_LINKEDIN_ACCOUNT_ID=
UNIPILE_BASE_URL=https://api2.unipile.com:13465
OPENROUTER_API_KEY=
SUPABASE_CRM_URL=
SUPABASE_CRM_SERVICE_KEY=
```

## Status
- ⚠️ BUILD & TEST PHASE — do NOT push to CIA / Basheer_dev until Basheer gives explicit go-ahead
