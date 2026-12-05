from django.urls import path

from . import views

urlpatterns = [
    path("trip-requests", views.create_request),
    path("trip-requests/<uuid:key>/recommendations", views.recommend),
    path("trip-requests/<uuid:key>/generate-draft", views.generate),
    path("itineraries", views.history),
    path("itineraries/<uuid:key>", views.itinerary),
    path("itineraries/<uuid:key>/activities", views.activity),
    path("itineraries/<uuid:key>/activities/<uuid:activity_id>", views.action),
    path("itineraries/<uuid:key>/days/<int:day>/regenerate-preview", views.preview),
    path("itineraries/<uuid:key>/days/<int:day>/apply-preview", views.apply),
    path("itineraries/<uuid:key>/save", views.save),
    path("itineraries/<uuid:key>/discard-draft", views.discard),
    path("itineraries/<uuid:key>/clone", views.clone),
]
