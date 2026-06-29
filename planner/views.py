import json
from datetime import date, datetime, time as dt_time, timedelta
from zoneinfo import ZoneInfo

from django.contrib import messages
from django.contrib.auth import login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.db import transaction
from django.http import Http404, HttpRequest, HttpResponse, HttpResponseBadRequest, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_GET, require_POST

from .forms import DayCommentForm, RegisterForm, TaskInputForm, TimezoneForm
from .models import DayComment, Task, UserProfile
from .services import (
    build_calendar_weeks,
    get_daily_kpi,
    get_daily_kpi_series,
    get_dates_with_tasks,
    get_period_kpi,
    get_user_timezone_name,
    get_year_progress,
    local_date_time_to_utc,
    month_bounds,
    utc_to_local,
    year_bounds,
)


def _parse_iso_date(value: str) -> date:
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as exc:
        raise Http404("Invalid date.") from exc


def _build_dashboard_context(user: User, selected_date: date) -> dict:
    tz_name = get_user_timezone_name(user)
    tasks = list(Task.objects.filter(user=user, date=selected_date).order_by("start_datetime", "id"))
    for task in tasks:
        local_start = utc_to_local(task.start_datetime, tz_name)
        local_remind = utc_to_local(task.remind_at, tz_name)
        if local_start and (task.remind_at is not None or local_start.time() != dt_time(0, 0)):
            task.local_time = local_start.strftime("%H:%M")
        else:
            task.local_time = ""
        task.local_time_label = local_start.strftime("%Y-%m-%d %H:%M") if local_start else ""
        task.local_remind_time = local_remind.strftime("%H:%M") if local_remind else ""
    daily = get_daily_kpi(user, selected_date)
    month_start, month_end = month_bounds(selected_date)
    year_start, year_end = year_bounds(selected_date)
    monthly = get_period_kpi(user, month_start, month_end)
    yearly = get_period_kpi(user, year_start, year_end)
    year_progress = get_year_progress(selected_date)
    month_task_counts = get_dates_with_tasks(user, month_start, month_end)
    day_comment = DayComment.objects.filter(user=user, date=selected_date).first()
    if day_comment is None:
        day_comment = DayComment(user=user, date=selected_date)

    first_day = selected_date.replace(day=1)
    prev_month_date = first_day - timedelta(days=1)
    next_month_date = (first_day + timedelta(days=32)).replace(day=1)
    return {
        "selected_date": selected_date,
        "selected_date_iso": selected_date.isoformat(),
        "selected_date_label": selected_date.strftime("%A, %d %b %Y"),
        "tasks": tasks,
        "blank_rows": range(5),
        "day_comment": day_comment,
        "daily_stats": daily,
        "monthly_stats": monthly,
        "yearly_stats": yearly,
        "year_progress": year_progress,
        "month_start": month_start,
        "month_end": month_end,
        "month_start_iso": month_start.isoformat(),
        "month_end_iso": month_end.isoformat(),
        "calendar_weeks": build_calendar_weeks(selected_date, month_task_counts),
        "calendar_month_label": selected_date.strftime("%B %Y"),
        "prev_month_date": prev_month_date.isoformat(),
        "next_month_date": next_month_date.isoformat(),
        "task_dates_map_json": json.dumps({task_date.isoformat(): count for task_date, count in month_task_counts.items()}),
        "timezone_name": tz_name,
    }


def _render_task_mutation_response(request: HttpRequest, selected_date: date, task: Task | None = None) -> HttpResponse:
    context = _build_dashboard_context(request.user, selected_date)
    if task:
        tz_name = context["timezone_name"]
        local_start = utc_to_local(task.start_datetime, tz_name)
        local_remind = utc_to_local(task.remind_at, tz_name)
        task.local_time = local_start.strftime("%H:%M") if local_start else ""
        task.local_time_label = local_start.strftime("%Y-%m-%d %H:%M") if local_start else ""
        task.local_remind_time = local_remind.strftime("%H:%M") if local_remind else ""
    context["task"] = task
    response = render(request, "planner/partials/task_mutation_response.html", context)
    response["HX-Trigger"] = "kpi-updated"
    return response


def _render_dashboard_response(request: HttpRequest, selected_date: date) -> HttpResponse:
    response = render(
        request,
        "planner/partials/dashboard_content.html",
        _build_dashboard_context(request.user, selected_date),
    )
    response["HX-Trigger"] = "kpi-updated"
    return response


def _is_htmx(request: HttpRequest) -> bool:
    hx_request = str(request.headers.get("HX-Request", "")).lower() == "true"
    hx_current_url = bool(request.headers.get("HX-Current-URL"))
    return hx_request or hx_current_url


def register_view(request: HttpRequest) -> HttpResponse:
    if request.user.is_authenticated:
        return redirect("home")
    form = RegisterForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        user = form.save()
        login(request, user)
        messages.success(request, "Welcome to Planner Assistant.")
        return redirect("home")
    return render(request, "registration/register.html", {"form": form})


def home(request: HttpRequest) -> HttpResponse:
    if not request.user.is_authenticated:
        return redirect("login")
    tz_name = get_user_timezone_name(request.user)
    today = timezone.now().astimezone(ZoneInfo(tz_name)).date()
    return redirect("day_view", date_str=today.isoformat())


@login_required
def day_view(request: HttpRequest, date_str: str) -> HttpResponse:
    selected_date = _parse_iso_date(date_str)
    context = _build_dashboard_context(request.user, selected_date)
    template_name = "planner/partials/dashboard_content.html" if _is_htmx(request) else "planner/day_view.html"
    return render(request, template_name, context)


@login_required
@require_POST
def task_add(request: HttpRequest) -> HttpResponse:
    form = TaskInputForm(request.POST)
    if not form.is_valid():
        if not _is_htmx(request):
            return HttpResponseBadRequest(form.errors.as_json())
        return HttpResponseBadRequest(form.errors.as_json())
    tz_name = get_user_timezone_name(request.user)
    selected_date = form.cleaned_data["date"]
    selected_time = form.cleaned_data.get("time")
    start_utc = local_date_time_to_utc(selected_date, selected_time or dt_time(0, 0), tz_name)
    remind_utc = local_date_time_to_utc(selected_date, selected_time, tz_name) if selected_time else None
    if remind_utc and remind_utc < timezone.now() - timedelta(minutes=1):
        return HttpResponseBadRequest("Reminder time cannot be in the past.")

    with transaction.atomic():
        task = Task.objects.create(
            user=request.user,
            title=form.cleaned_data["title"],
            comment=form.cleaned_data["comment"],
            date=selected_date,
            start_datetime=start_utc,
            remind_at=remind_utc,
            reminder_sent=False,
            completed=False,
        )
    if not _is_htmx(request):
        return redirect("day_view", date_str=selected_date.isoformat())
    return _render_dashboard_response(request, selected_date)


@login_required
@require_POST
def task_toggle(request: HttpRequest, task_id: int) -> HttpResponse:
    task = get_object_or_404(Task, id=task_id, user=request.user)
    task.completed = not task.completed
    task.save(update_fields=["completed", "updated_at"])
    if not _is_htmx(request):
        return JsonResponse({"ok": True, "task_id": task.id, "completed": task.completed})
    return _render_task_mutation_response(request, task.date, task=task)


@login_required
@require_POST
def task_edit(request: HttpRequest, task_id: int) -> HttpResponse:
    task = get_object_or_404(Task, id=task_id, user=request.user)
    form = TaskInputForm(request.POST)
    if not form.is_valid():
        return HttpResponseBadRequest(form.errors.as_json())

    tz_name = get_user_timezone_name(request.user)
    selected_date = form.cleaned_data["date"]
    selected_time = form.cleaned_data.get("time")
    start_utc = local_date_time_to_utc(selected_date, selected_time or dt_time(0, 0), tz_name)
    remind_utc = local_date_time_to_utc(selected_date, selected_time, tz_name) if selected_time else None
    if remind_utc and remind_utc < timezone.now() - timedelta(minutes=1):
        return HttpResponseBadRequest("Reminder time cannot be in the past.")

    with transaction.atomic():
        previous_remind = task.remind_at
        task.title = form.cleaned_data["title"]
        task.comment = form.cleaned_data["comment"]
        task.date = selected_date
        task.start_datetime = start_utc
        task.remind_at = remind_utc
        if previous_remind != remind_utc:
            task.reminder_sent = False
        task.save()
    if not _is_htmx(request):
        return JsonResponse({"ok": True, "task_id": task.id})
    return _render_task_mutation_response(request, selected_date, task=task)


@login_required
@require_POST
def task_delete(request: HttpRequest, task_id: int) -> HttpResponse:
    task = get_object_or_404(Task, id=task_id, user=request.user)
    selected_date = task.date
    with transaction.atomic():
        task.delete()
    if not _is_htmx(request):
        return JsonResponse({"ok": True, "task_id": task_id, "deleted": True})
    return _render_task_mutation_response(request, selected_date, task=None)


@login_required
@require_POST
def daycomment_save(request: HttpRequest) -> HttpResponse:
    form = DayCommentForm(request.POST)
    if not form.is_valid():
        return HttpResponseBadRequest(form.errors.as_json())
    selected_date = form.cleaned_data["date"]
    with transaction.atomic():
        obj, _ = DayComment.objects.get_or_create(user=request.user, date=selected_date)
        obj.comment = form.cleaned_data["comment"]
        obj.save(update_fields=["comment", "updated_at"])
    context = {
        "day_comment": obj,
        "selected_date_iso": selected_date.isoformat(),
        "saved_message": "Saved.",
    }
    return render(request, "planner/partials/day_comment.html", context)


@login_required
@require_GET
def api_kpi_range(request: HttpRequest) -> JsonResponse:
    start_raw = request.GET.get("start")
    end_raw = request.GET.get("end")
    if not start_raw or not end_raw:
        return JsonResponse({"detail": "start and end query params are required."}, status=400)
    try:
        start_date = _parse_iso_date(start_raw)
        end_date = _parse_iso_date(end_raw)
    except Http404:
        return JsonResponse({"detail": "Invalid date format."}, status=400)
    if start_date > end_date:
        return JsonResponse({"detail": "start must be <= end."}, status=400)

    series = get_daily_kpi_series(request.user, start_date, end_date)
    payload = {
        "start": start_date.isoformat(),
        "end": end_date.isoformat(),
        "series": series,
        "labels": [item["date"] for item in series],
        "kpi_values": [item["kpi"] for item in series],
    }
    return JsonResponse(payload)


@login_required
@require_POST
def profile_set_timezone(request: HttpRequest) -> JsonResponse:
    form = TimezoneForm(request.POST)
    if not form.is_valid():
        return JsonResponse({"ok": False, "errors": form.errors.get_json_data()}, status=400)
    profile, _ = UserProfile.objects.get_or_create(user=request.user)
    profile.timezone = form.cleaned_data["timezone"]
    profile.save(update_fields=["timezone"])
    return JsonResponse({"ok": True, "timezone": profile.timezone})
