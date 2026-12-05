from django.urls import path
from . import views

urlpatterns = [
    path("bookings", views.bookings),
    path("bookings/<str:key>", views.detail),
    path("bookings/<str:key>/cancel", views.cancel),
    path("payments/booking/<str:key>/status", views.detail),
    path("admin/bookings", views.SupportList.as_view()),
    path("admin/bookings/<str:key>", views.SupportDetail.as_view()),
    path("admin/bookings/<str:key>/notes", views.SupportNote.as_view()),
    path("admin/bookings/<str:key>/cancel", views.SupportCancel.as_view()),
]
