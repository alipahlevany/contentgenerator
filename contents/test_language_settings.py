from django.test import TestCase
from django.utils import timezone
from contents.admin.settings_forms import ReplyGenerationSettingsForm, GreetingGenerationSettingsForm
from contents.admin.intelligence_dashboard import get_dashboard_metrics
from contents.core_services.datasets.job_pool_v2 import _load_dataset_items, JobPoolError
from contents.core_services.datasets.registry import get_dataset_config
from contents.models import AppSettings, GenerationType, GenerationJob, Language, Content, ContentExport, ExternalClient


class LanguageSettingsTests(TestCase):
    def test_export_report_counts_unique_successful_replies_and_unassigned(self):
        language = Language.objects.create(name='English', code='en')
        one = ExternalClient.objects.create(name='One', code='one')
        two = ExternalClient.objects.create(name='Two', code='two')
        reply = Content.objects.create(title='Reply', content_type='email_reply', language=language)
        unknown = Content.objects.create(title='Unknown', content_type='email_reply')
        for client in [one,two]:
            ContentExport.objects.create(content=reply, client=client, status='success', exported_at=timezone.now())
        ContentExport.objects.create(content=unknown, client=one, status='success', exported_at=timezone.now())
        ContentExport.objects.create(content=unknown, client=two, status='failed')
        report = get_dashboard_metrics(7)
        self.assertEqual(report['reply_exports_total'], 2)
        self.assertEqual({r['language']:r['count'] for r in report['reply_exports_by_language']}, {'English':1,'Unassigned':1})
