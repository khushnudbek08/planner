from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django import forms
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.models import User

from .models import DayComment


class RegisterForm(UserCreationForm):
    email = forms.EmailField(required=True)

    class Meta:
        model = User
        fields = ("username", "email", "password1", "password2")


class TaskInputForm(forms.Form):
    title = forms.CharField(max_length=200, required=True)
    comment = forms.CharField(required=False, widget=forms.TextInput)
    date = forms.DateField(required=True, input_formats=["%Y-%m-%d"])
    time = forms.TimeField(required=True, input_formats=["%H:%M"])
    remind_time = forms.TimeField(required=False, input_formats=["%H:%M"])

    def clean_title(self):  # noqa: ANN201
        value = self.cleaned_data["title"].strip()
        if not value:
            raise forms.ValidationError("Title is required.")
        return value


class DayCommentForm(forms.ModelForm):
    class Meta:
        model = DayComment
        fields = ("date", "comment")


class TimezoneForm(forms.Form):
    timezone = forms.CharField(max_length=64)

    def clean_timezone(self):  # noqa: ANN201
        value = self.cleaned_data["timezone"].strip()
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise forms.ValidationError("Invalid timezone.") from exc
        return value
