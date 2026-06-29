from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone


class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    language = models.CharField(max_length=16, default="en")
    dark_mode = models.BooleanField(default=False)
    timezone = models.CharField(max_length=64, default="UTC")
    created_at = models.DateTimeField(auto_now_add=True)

    def clean(self) -> None:
        try:
            ZoneInfo(self.timezone)
        except ZoneInfoNotFoundError as exc:
            raise ValidationError({"timezone": "Timezone must be a valid IANA timezone string."}) from exc

    def __str__(self) -> str:
        return f"{self.user.username} profile"


class Task(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="tasks")
    title = models.CharField(max_length=200)
    comment = models.TextField(blank=True)
    date = models.DateField()
    start_datetime = models.DateTimeField(help_text="Stored in UTC")
    remind_at = models.DateTimeField(null=True, blank=True, help_text="Stored in UTC")
    reminder_sent = models.BooleanField(default=False)
    completed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["user", "date"]),
            models.Index(fields=["remind_at", "reminder_sent"]),
        ]
        ordering = ["start_datetime", "id"]

    def clean(self) -> None:
        if self.remind_at is not None:
            if timezone.is_naive(self.remind_at):
                raise ValidationError({"remind_at": "remind_at must be timezone-aware UTC datetime."})
            if self.remind_at < timezone.now() - timedelta(minutes=1):
                raise ValidationError({"remind_at": "remind_at cannot be too far in the past."})

    def __str__(self) -> str:
        return f"{self.user.username} - {self.title} ({self.date.isoformat()})"


class DayComment(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="day_comments")
    date = models.DateField()
    comment = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "date"], name="uniq_day_comment_user_date"),
        ]
        ordering = ["-date"]

    def __str__(self) -> str:
        return f"{self.user.username} comment on {self.date.isoformat()}"
