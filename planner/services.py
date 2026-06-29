import calendar
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.db import connection
from django.db.models import Count, Q
from django.utils import timezone

from .models import Task


def get_user_timezone_name(user) -> str:  # noqa: ANN001,ANN201
    profile = getattr(user, "profile", None)
    if profile and profile.timezone:
        return profile.timezone
    return "UTC"


def get_user_timezone(user) -> ZoneInfo:  # noqa: ANN001
    return ZoneInfo(get_user_timezone_name(user))


def local_date_time_to_utc(local_date: date, local_time: time, tz_name: str) -> datetime:
    """
    Convert local day/time into UTC for storage.
    """
    naive = datetime.combine(local_date, local_time)
    local_aware = naive.replace(tzinfo=ZoneInfo(tz_name))
    return local_aware.astimezone(dt_timezone.utc)


def utc_to_local(dt: datetime | None, tz_name: str) -> datetime | None:
    if not dt:
        return None
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, dt_timezone.utc)
    return dt.astimezone(ZoneInfo(tz_name))


def month_bounds(selected_date: date) -> tuple[date, date]:
    first = selected_date.replace(day=1)
    last_day = calendar.monthrange(selected_date.year, selected_date.month)[1]
    return first, selected_date.replace(day=last_day)


def year_bounds(selected_date: date) -> tuple[date, date]:
    return date(selected_date.year, 1, 1), date(selected_date.year, 12, 31)


def build_calendar_weeks(selected_date: date, task_counts: dict[date, int] | None = None) -> list[list[dict[str, Any]]]:
    month_calendar = calendar.Calendar(firstweekday=0).monthdatescalendar(selected_date.year, selected_date.month)
    counts = task_counts or {}
    weeks: list[list[dict[str, Any]]] = []
    for week in month_calendar:
        row: list[dict[str, Any]] = []
        for day in week:
            count = counts.get(day, 0)
            row.append(
                {
                    "date": day,
                    "in_month": day.month == selected_date.month,
                    "is_selected": day == selected_date,
                    "has_tasks": count > 0,
                    "task_count": count,
                }
            )
        weeks.append(row)
    return weeks


def get_dates_with_tasks(user, start_date: date, end_date: date) -> dict[date, int]:  # noqa: ANN001
    rows = (
        Task.objects.filter(user=user, date__gte=start_date, date__lte=end_date)
        .values("date")
        .annotate(total=Count("id"))
    )
    return {row["date"]: int(row["total"]) for row in rows}


def get_daily_kpi(user, selected_date: date) -> dict[str, Any]:  # noqa: ANN001
    qs = Task.objects.filter(user=user, date=selected_date)
    total = qs.count()
    completed = qs.filter(completed=True).count()
    kpi = 0 if total == 0 else round((completed / total) * 100, 2)
    return {"total_tasks": total, "completed_tasks": completed, "daily_kpi": kpi}


def get_period_kpi(user, start_date: date, end_date: date) -> dict[str, Any]:  # noqa: ANN001
    qs = Task.objects.filter(user=user, date__gte=start_date, date__lte=end_date)
    total = qs.count()
    completed = qs.filter(completed=True).count()
    kpi = 0 if total == 0 else round((completed / total) * 100, 2)
    return {"total_tasks": total, "completed_tasks": completed, "kpi": kpi}


def get_year_progress(selected_date: date) -> float:
    total_days = 366 if calendar.isleap(selected_date.year) else 365
    day_of_year = selected_date.timetuple().tm_yday
    return round((day_of_year / total_days) * 100, 2)


def daily_kpi_series_sql(task_table_name: str) -> str:
    """
    PostgreSQL optimized query with generate_series so missing days appear with KPI 0.
    """
    return f"""
    WITH days AS (
        SELECT generate_series(%s::date, %s::date, INTERVAL '1 day')::date AS day
    )
    SELECT
        d.day,
        COALESCE(COUNT(t.id), 0) AS total_tasks,
        COALESCE(COUNT(t.id) FILTER (WHERE t.completed), 0) AS completed_tasks,
        CASE
            WHEN COUNT(t.id) = 0 THEN 0
            ELSE ROUND((COUNT(t.id) FILTER (WHERE t.completed))::numeric / COUNT(t.id)::numeric * 100, 2)
        END AS kpi
    FROM days d
    LEFT JOIN {task_table_name} t
        ON t.date = d.day
       AND t.user_id = %s
    GROUP BY d.day
    ORDER BY d.day ASC;
    """


def get_daily_kpi_series(user, start_date: date, end_date: date) -> list[dict[str, Any]]:  # noqa: ANN001
    if connection.vendor == "postgresql":
        task_table = Task._meta.db_table
        sql = daily_kpi_series_sql(task_table)
        with connection.cursor() as cursor:
            cursor.execute(sql, [start_date, end_date, user.id])
            rows = cursor.fetchall()
        data = []
        for day, total, completed, kpi in rows:
            normalized_kpi = float(kpi) if isinstance(kpi, Decimal) else kpi
            data.append(
                {
                    "date": day.isoformat(),
                    "total_tasks": int(total),
                    "completed_tasks": int(completed),
                    "kpi": float(normalized_kpi),
                }
            )
        return data

    # Fallback path for test/dev sqlite while preserving compute-on-read behavior.
    grouped = (
        Task.objects.filter(user=user, date__gte=start_date, date__lte=end_date)
        .values("date")
        .annotate(total=Count("id"), completed=Count("id", filter=Q(completed=True)))
    )
    grouped_map = {item["date"]: item for item in grouped}
    data = []
    current = start_date
    while current <= end_date:
        item = grouped_map.get(current)
        total = item["total"] if item else 0
        completed = item["completed"] if item else 0
        kpi = 0 if total == 0 else round((completed / total) * 100, 2)
        data.append(
            {
                "date": current.isoformat(),
                "total_tasks": total,
                "completed_tasks": completed,
                "kpi": kpi,
            }
        )
        current += timedelta(days=1)
    return data
