from datetime import timedelta

from django.core.management.base import BaseCommand
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from planner.models import Task
from planner.services import get_user_timezone_name, utc_to_local


class Command(BaseCommand):
    help = "Send reminder emails for due tasks. Intended for cron/platform scheduler."

    def add_arguments(self, parser) -> None:  # noqa: ANN001
        parser.add_argument(
            "--window-seconds",
            type=int,
            default=60,
            help="Send reminders due within now + window seconds.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Log reminders that would be sent without sending email or marking sent.",
        )

    def handle(self, *args, **options) -> None:  # noqa: ANN002
        window_seconds = options["window_seconds"]
        dry_run = options["dry_run"]

        now_utc = timezone.now()
        due_until = now_utc + timedelta(seconds=window_seconds)
        due_tasks = (
            Task.objects.select_related("user", "user__profile")
            .filter(remind_at__isnull=False, reminder_sent=False, remind_at__lte=due_until)
            .order_by("remind_at", "id")
        )

        sent_count = 0
        skipped_count = 0
        failed_count = 0

        for task in due_tasks:
            if not task.user.email:
                skipped_count += 1
                self.stdout.write(self.style.WARNING(f"Skipping task {task.id}: user has no email."))
                continue

            tz_name = get_user_timezone_name(task.user)
            local_remind = utc_to_local(task.remind_at, tz_name)
            local_start = utc_to_local(task.start_datetime, tz_name)
            subject = f"Task reminder: {task.title}"
            message_lines = [
                f"Hello {task.user.username},",
                "",
                "This is a reminder for your task:",
                f"- Title: {task.title}",
                f"- Planned date: {task.date.isoformat()}",
                f"- Start time ({tz_name}): {local_start.strftime('%Y-%m-%d %H:%M') if local_start else 'N/A'}",
                f"- Reminder time ({tz_name}): {local_remind.strftime('%Y-%m-%d %H:%M') if local_remind else 'N/A'}",
            ]
            if task.comment:
                message_lines += ["", f"Comment: {task.comment}"]
            message = "\n".join(message_lines)

            if dry_run:
                sent_count += 1
                self.stdout.write(f"[DRY RUN] Would send reminder for task {task.id} to {task.user.email}.")
                continue

            try:
                send_mail(subject, message, None, [task.user.email], fail_silently=False)
            except Exception as exc:  # noqa: BLE001
                failed_count += 1
                self.stderr.write(self.style.ERROR(f"Failed sending task {task.id}: {exc}"))
                continue

            with transaction.atomic():
                updated = Task.objects.filter(id=task.id, reminder_sent=False).update(
                    reminder_sent=True,
                    updated_at=timezone.now(),
                )
                if updated:
                    sent_count += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Reminder run complete. sent={sent_count} skipped={skipped_count} failed={failed_count}"
            )
        )
