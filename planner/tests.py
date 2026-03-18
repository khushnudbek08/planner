from datetime import date, time

from django.contrib.auth.models import User
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from .models import Task
from .services import daily_kpi_series_sql, local_date_time_to_utc


class KPIQueryTests(TestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_user(username="alice", email="alice@example.com", password="pass12345")
        self.client = Client()
        self.client.login(username="alice", password="pass12345")

    def test_kpi_range_includes_days_without_tasks(self) -> None:
        day1 = date(2026, 3, 1)
        day3 = date(2026, 3, 3)
        Task.objects.create(
            user=self.user,
            title="A",
            comment="",
            date=day1,
            start_datetime=timezone.now(),
            completed=True,
        )
        Task.objects.create(
            user=self.user,
            title="B",
            comment="",
            date=day3,
            start_datetime=timezone.now(),
            completed=False,
        )
        response = self.client.get(reverse("api_kpi_range"), {"start": "2026-03-01", "end": "2026-03-03"})
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["labels"], ["2026-03-01", "2026-03-02", "2026-03-03"])
        self.assertEqual(payload["kpi_values"], [100.0, 0, 0.0])

    def test_postgres_sql_uses_generate_series(self) -> None:
        sql = daily_kpi_series_sql("planner_task")
        self.assertIn("generate_series", sql)


class TaskToggleTests(TestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_user(username="bob", email="bob@example.com", password="pass12345")
        self.client = Client()
        self.client.login(username="bob", password="pass12345")
        self.task = Task.objects.create(
            user=self.user,
            title="Toggle me",
            comment="",
            date=date(2026, 3, 10),
            start_datetime=timezone.now(),
            completed=False,
        )

    def test_toggle_endpoint_flips_state(self) -> None:
        response = self.client.post(reverse("task_toggle", kwargs={"task_id": self.task.id}))
        self.assertEqual(response.status_code, 200)
        self.task.refresh_from_db()
        self.assertTrue(self.task.completed)


class TimezoneConversionTests(TestCase):
    def test_local_date_time_to_utc_conversion(self) -> None:
        utc_dt = local_date_time_to_utc(date(2026, 3, 15), time(9, 0), "UTC")
        self.assertEqual(utc_dt.hour, 9)
        self.assertEqual(utc_dt.minute, 0)
