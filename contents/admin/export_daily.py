from datetime import datetime, time, timedelta, date
from urllib.parse import urlencode
from django.db.models import Count
from django.utils import timezone


def daily_export_context(request, queryset):
    try:
        selected = date.fromisoformat(request.GET.get('report_day', ''))
    except ValueError:
        selected = timezone.localdate()
    # Remove our report-only parameter before Django parses list filters.
    request.GET = request.GET.copy()
    request.GET.pop('report_day', None)
    start = timezone.make_aware(datetime.combine(selected, time.min))
    end = timezone.make_aware(datetime.combine(selected + timedelta(days=1), time.min))
    exports = queryset.filter(status='success', exported_at__gte=start, exported_at__lt=end)
    rows = list(exports.values('content__language__name', 'content__language__code', 'client__name', 'client_id', 'content__language_id').annotate(count=Count('content_id', distinct=True)).order_by('content__language__name', 'client__name'))
    for row in rows:
        row['language'] = row['content__language__name'] or 'Unassigned'
        row['destination'] = row['client__name']
        row['url'] = '?' + urlencode({'report_day':selected.isoformat(),'status__exact':'success','exported_at__gte':start.isoformat(),'exported_at__lt':end.isoformat(),'client__id__exact':row['client_id'], **({'content__language__id__exact':row['content__language_id']} if row['content__language_id'] else {'content__language__isnull':'True'})})
    return {'export_day':selected.isoformat(), 'export_timezone':timezone.get_current_timezone_name(), 'daily_export_rows':rows, 'daily_export_total':exports.values('content_id').distinct().count(), 'daily_export_languages':len({row['content__language_id'] for row in rows}), 'daily_export_destinations':len({row['client_id'] for row in rows})}


def destination_recent_exports(queryset):
    """Two local calendar days, grouped once for all destination cards."""
    from django.db.models.functions import TruncDate
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    start = timezone.make_aware(datetime.combine(yesterday, time.min))
    end = timezone.make_aware(datetime.combine(today + timedelta(days=1), time.min))
    rows = queryset.filter(status='success', exported_at__gte=start, exported_at__lt=end).annotate(
        day=TruncDate('exported_at'),
    ).values('client_id', 'day', 'content__language__name', 'content__language__code').annotate(
        count=Count('content_id', distinct=True),
    ).order_by('content__language__name')
    result = {}
    for row in rows:
        client = result.setdefault(str(row['client_id']), {
            'today': {'date': today.isoformat(), 'count': 0, 'languages': []},
            'yesterday': {'date': yesterday.isoformat(), 'count': 0, 'languages': []},
        })
        day = client['today' if row['day'] == today else 'yesterday']
        day['count'] += row['count']
        day['languages'].append({'name': row['content__language__name'] or 'Unassigned', 'code':row['content__language__code'] or '', 'count':row['count']})
    return {'clients':result, 'today':today.isoformat(), 'yesterday':yesterday.isoformat(), 'timezone':timezone.get_current_timezone_name()}
