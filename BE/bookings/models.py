from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from catalog.models import MAX_VND, ServiceReservation


def booking_id():
    return "BK" + uuid4().hex


def payment_code():
    return "TL" + uuid4().hex.upper()


class Booking(models.Model):
    id = models.CharField(primary_key=True, max_length=34, default=booking_id)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    reservation = models.OneToOneField(ServiceReservation, on_delete=models.PROTECT)
    request_key = models.CharField(max_length=160)
    request_hash = models.CharField(max_length=64)
    customer_name = models.CharField(max_length=150)
    customer_email = models.EmailField()
    customer_phone = models.CharField(max_length=32)
    service_name = models.CharField(max_length=150)
    destination_key = models.CharField(max_length=40)
    destination_name = models.CharField(max_length=150)
    unit_price = models.PositiveBigIntegerField()
    total = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["owner", "request_key"], name="booking_owner_request"),
            models.CheckConstraint(condition=Q(total__lte=MAX_VND, unit_price__lte=F("total")), name="booking_safe_total"),
        ]
        indexes = [models.Index(fields=["owner", "-created_at", "id"])]


class Payment(models.Model):
    booking = models.OneToOneField(Booking, on_delete=models.PROTECT)
    code = models.CharField(max_length=34, unique=True, default=payment_code)
    status = models.CharField(max_length=16)
    received = models.PositiveBigIntegerField(default=0)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(status__in=["PENDING", "PAID", "FAILED", "NEEDS_REVIEW"]) |
                                   Q(status="NOT_REQUIRED", received=0), name="payment_valid_status"),
        ]


class BookingEvent(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.PROTECT, related_name="events")
    created_at = models.DateTimeField(default=timezone.now)
    actor = models.CharField(max_length=150)
    kind = models.CharField(max_length=20)
    title = models.CharField(max_length=150)
    detail = models.CharField(max_length=1000, blank=True)
    internal = models.BooleanField(default=False)

    class Meta:
        ordering = ["created_at", "pk"]
