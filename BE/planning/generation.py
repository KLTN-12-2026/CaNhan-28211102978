import hashlib
import json
from copy import deepcopy
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from accounts.errors import Problem

from . import itineraries as plans
from . import providers
from .models import DayPreview, Itinerary, TripRequest
from .recommendations import candidates, group_cost, owned
from .serializers import ActivityFields, criteria, itinerary_data, totals


def provider_error():
    return Problem(502, "AI_ERROR", "AI trả về dữ liệu lịch trình không hợp lệ. Vui lòng thử lại.")


def call_provider(mode, request_data, places, *args):
    fields = [
        {
            "id": d.pk,
            "name": d.name,
            "region": d.region,
            "category": d.category.name,
            "openingHours": d.opening_hours,
            "estimatedCostVnd": d.estimated_cost_vnd,
        }
        for d in places
    ]
    provider = providers.get_provider()
    try:
        if mode == "generate":
            return provider.generate(request_data, fields)
        return provider.preview(request_data, fields, *args)
    except (TimeoutError, OSError) as exc:
        raise Problem(
            503, "AI_ERROR", "Chưa nhận được phản hồi từ AI. Dữ liệu hiện tại vẫn được giữ."
        ) from exc


def normalize(raw, number, places, req):
    if not isinstance(raw, list) or not 1 <= len(raw) <= 100:
        raise provider_error()
    result = []
    try:
        for index, value in enumerate(raw):
            field = ActivityFields(data=value)
            field.is_valid(raise_exception=True)
            data = field.validated_data
            if data["destinationId"] is not None and data["destinationId"] not in places:
                raise provider_error()
            result.append(plans.activity(data, number, index, places, req))
        plans.no_overlap(result)
    except ValidationError as exc:
        raise provider_error() from exc
    return result


def check_candidates(req, selected):
    rows = candidates(req)
    if selected:
        rows = rows.filter(pk__in=selected)
    pool = list(rows)
    if not pool or (selected and len(pool) != len(set(selected))):
        raise ValidationError(
            {"selectedDestinationIds": "Chọn địa điểm công khai trong khu vực của chuyến đi."}
        )
    return pool


def reusable(req, fingerprint):
    return (
        Itinerary.objects.filter(
            request=req,
            generation_key=fingerprint,
            is_draft=True,
            expires_at__gt=timezone.now(),
            deleted_at=None,
        )
        .order_by("-created_at")
        .first()
    )


def generate(owner, key, selected):
    req = owned(owner, key)
    pool = check_candidates(req, selected)
    fingerprint = hashlib.sha256(json.dumps(sorted(set(selected))).encode()).hexdigest()
    existing = reusable(req, fingerprint)
    if existing:
        return itinerary_data(existing)
    raw = call_provider("generate", criteria(req), pool)
    if not isinstance(raw, list) or len(raw) != req.days_count:
        raise provider_error()
    with transaction.atomic():
        TripRequest.objects.select_for_update().get(pk=req.pk)
        existing = reusable(req, fingerprint)
        if existing:
            return itinerary_data(existing)
        places = {
            d.pk: d
            for d in candidates(req).select_for_update().filter(pk__in=[d.pk for d in pool]).order_by("pk")
        }
        days = [
            {
                "dayNumber": i,
                "date": (req.start_date + timedelta(days=i - 1)).isoformat(),
                "activities": normalize(items, i, places, req),
            }
            for i, items in enumerate(raw, 1)
        ]
        totals(days)
        row = Itinerary.objects.create(
            request=req,
            title=f"Hành trình {req.region} {req.days_count} ngày",
            start_date=req.start_date,
            days=days,
            generation_key=fingerprint,
            expires_at=timezone.now() + plans.TTL,
        )
        plans.retain(row, plans.refs(days))
        return itinerary_data(row)


def preview(owner, key, number, data):
    with transaction.atomic():
        row = plans.locked(owner, key, data.get("expectedVersion"))
        version = row.version
        before = plans.day_at(plans.working(row), number)
        request_data = criteria(row.request)
        request_data.update(startDate=row.start_date.isoformat(), endDate=plans.working(row)[-1]["date"])
    pool = check_candidates(row.request, [])
    raw = call_provider("preview", request_data, pool, deepcopy(before), data["prompt"])
    with transaction.atomic():
        row = plans.locked(owner, key, version)
        places = {
            d.pk: d
            for d in candidates(row.request)
            .select_for_update()
            .filter(pk__in=[d.pk for d in pool])
            .order_by("pk")
        }
        after = normalize(raw, number, places, row.request)
        after_total, _ = totals([{"activities": after}])
        DayPreview.objects.update_or_create(
            itinerary=row, day_number=number, defaults={"version": version, "activities": after}
        )
        return {
            "itineraryId": str(row.pk),
            "dayNumber": number,
            "date": before["date"],
            "prompt": data["prompt"],
            "beforeActivities": before["activities"],
            "afterActivities": after,
            "beforeTotalVnd": totals([before])[0],
            "afterTotalVnd": after_total,
            "disclaimer": "Chi phí tham khảo cho toàn đoàn, chưa tạo đặt chỗ.",
        }


@transaction.atomic
def apply(owner, key, number, data):
    row = plans.locked(owner, key, data["expectedVersion"])
    days = deepcopy(plans.working(row))
    day = plans.day_at(days, number)
    saved = DayPreview.objects.filter(itinerary=row, day_number=number, version=row.version).first()
    if not saved or saved.activities != data["activities"]:
        raise Problem(409, "CONFLICT", "Bản xem trước không còn khớp. Vui lòng tạo lại bản xem trước.")
    day["activities"] = saved.activities
    places = plans.current_places(plans.refs([day]))
    for item in saved.activities:
        dest = places.get(item["destinationId"])
        if dest and (
            dest.name != item["destinationName"]
            or group_cost(dest, row.request) != item["estimatedGroupCostVnd"]
        ):
            raise Problem(409, "CONFLICT", "Thông tin địa điểm đã thay đổi. Vui lòng tạo lại bản xem trước.")
    plans.retain(row, places)
    saved.delete()
    return plans.change_days(row, days)
