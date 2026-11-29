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
