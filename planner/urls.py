from django.contrib.auth import views as auth_views
from django.urls import path

from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("register/", views.register_view, name="register"),
    path(
        "login/",
        auth_views.LoginView.as_view(template_name="registration/login.html"),
        name="login",
    ),
    path("logout/", auth_views.LogoutView.as_view(), name="logout"),
    path("day/<str:date_str>/", views.day_view, name="day_view"),
    path("task/add/", views.task_add, name="task_add"),
    path("task/<int:task_id>/toggle/", views.task_toggle, name="task_toggle"),
    path("task/<int:task_id>/edit/", views.task_edit, name="task_edit"),
    path("task/<int:task_id>/delete/", views.task_delete, name="task_delete"),
    path("daycomment/save/", views.daycomment_save, name="daycomment_save"),
    path("api/kpi-range/", views.api_kpi_range, name="api_kpi_range"),
    path("profile/set_timezone/", views.profile_set_timezone, name="profile_set_timezone"),
]
