from django.contrib import admin

from .models import DayComment, Task, UserProfile


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "timezone", "language", "dark_mode", "created_at")
    search_fields = ("user__username", "user__email", "timezone")


@admin.register(Task)
class TaskAdmin(admin.ModelAdmin):
    list_display = ("title", "user", "date", "completed", "remind_at", "reminder_sent", "updated_at")
    list_filter = ("completed", "reminder_sent", "date")
    search_fields = ("title", "comment", "user__username", "user__email")


@admin.register(DayComment)
class DayCommentAdmin(admin.ModelAdmin):
    list_display = ("user", "date", "updated_at")
    search_fields = ("user__username", "comment")
