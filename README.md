# Planner Assistant (Django MVP)

## Architecture decisions
- **Compute-on-read KPIs**: daily/monthly/yearly KPI values are calculated from `Task` rows at query time, which keeps writes simple and avoids drift from pre-aggregated stats tables.
- **Timezone rule**: users submit local `date + time`; backend converts with user profile timezone and stores all datetimes in UTC (`start_datetime`, `remind_at`).
- **Reminders**: a lightweight cron-safe management command (`send_reminders`) checks due tasks and sends emails; no Celery required for MVP.

## Stack
- Python 3.10+
- Django 4.x
- PostgreSQL
- HTMX (CDN) + Chart.js (CDN)

## Project layout
- `planner_assistant/` Django project config
- `planner/` app with models/views/forms/services/templates/tests/management command
- `templates/` global auth/base templates
- `static/` CSS + JavaScript

## Quick start
1. Create and activate a virtual environment.
2. Install deps:
   ```bash
   pip install -r requirements.txt
   ```
3. Configure environment:
   ```bash
   cp .env.example .env
   ```
4. Ensure PostgreSQL exists and `.env` DB values are correct.
5. Apply migrations:
   ```bash
   python manage.py migrate
   ```
6. Create admin user:
   ```bash
   python manage.py createsuperuser
   ```
7. Run:
   ```bash
   python manage.py runserver
   ```

## Environment variables
Core DB vars (Postgres):
- `DB_ENGINE=django.db.backends.postgresql`
- `DB_NAME`
- `DB_USER`
- `DB_PASSWORD`
- `DB_HOST`
- `DB_PORT`

Email (dev defaults to console backend):
- `EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend`
- For SMTP production: `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `DEFAULT_FROM_EMAIL`

## Reminder command
Send due reminders in the next 60 seconds:
```bash
python manage.py send_reminders
```

Dry run:
```bash
python manage.py send_reminders --dry-run
```

Cron example (every minute):
```cron
* * * * * /path/to/venv/bin/python /path/to/project/manage.py send_reminders --window-seconds 60
```

## Optional demo fixture
Load demo records:
```bash
python manage.py loaddata planner/fixtures/demo_seed.json
```

Set demo password (`demo12345`):
```bash
python manage.py shell -c "from django.contrib.auth.models import User; u=User.objects.get(username='demo'); u.set_password('demo12345'); u.save()"
```

## Key endpoints
- `GET /` redirect to login or today day-view
- `GET /day/<YYYY-MM-DD>/`
- `POST /task/add/`
- `POST /task/<id>/toggle/`
- `POST /task/<id>/edit/`
- `POST /task/<id>/delete/`
- `POST /daycomment/save/`
- `GET /api/kpi-range/?start=YYYY-MM-DD&end=YYYY-MM-DD`
- `POST /profile/set_timezone/`

## Curl examples
Login and persist cookie:
```bash
curl -c cookies.txt -X POST http://127.0.0.1:8000/login/ \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data "username=demo&password=demo12345"
```

Fetch KPI range:
```bash
curl -b cookies.txt "http://127.0.0.1:8000/api/kpi-range/?start=2026-03-01&end=2026-03-31"
```

Set timezone:
```bash
curl -b cookies.txt -X POST http://127.0.0.1:8000/profile/set_timezone/ \
  -H "Content-Type: application/x-www-form-urlencoded" \
  --data "timezone=America/New_York"
```

Toggle task:
```bash
curl -b cookies.txt -X POST http://127.0.0.1:8000/task/1001/toggle/
```

## KPI SQL (PostgreSQL generate_series)
```sql
WITH days AS (
    SELECT generate_series('2026-03-01'::date, '2026-03-31'::date, INTERVAL '1 day')::date AS day
)
SELECT
    d.day,
    COALESCE(COUNT(t.id), 0) AS total_tasks,
    COALESCE(COUNT(t.id) FILTER (WHERE t.completed), 0) AS completed_tasks,
    CASE
        WHEN COUNT(t.id) = 0 THEN 0
        ELSE ROUND((COUNT(t.id) FILTER (WHERE t.completed))::numeric / COUNT(t.id)::numeric * 100, 2)
    END AS daily_kpi
FROM days d
LEFT JOIN planner_task t
    ON t.date = d.day
   AND t.user_id = 1001
GROUP BY d.day
ORDER BY d.day;
```

## ORM examples (compute-on-read)
Daily KPI:
```python
qs = Task.objects.filter(user=user, date=selected_date)
total = qs.count()
done = qs.filter(completed=True).count()
daily_kpi = 0 if total == 0 else round(done / total * 100, 2)
```

Monthly/Yearly KPI:
```python
qs = Task.objects.filter(user=user, date__gte=start_date, date__lte=end_date)
total = qs.count()
done = qs.filter(completed=True).count()
kpi = 0 if total == 0 else round(done / total * 100, 2)
```

## Tests
Run:
```bash
python manage.py test
```

Includes examples for:
- KPI series behavior with zero-task days.
- Task toggle endpoint.
- Timezone conversion utility.
