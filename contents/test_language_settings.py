from django.test import TestCase
from django.utils import timezone
from contents.admin.settings_forms import ReplyGenerationSettingsForm, GreetingGenerationSettingsForm
from contents.admin.intelligence_dashboard import get_dashboard_metrics
from contents.core_services.datasets.job_pool_v2 import _load_dataset_items, JobPoolError
from contents.core_services.datasets.registry import get_dataset_config
from contents.models import AppSettings, GenerationType, GenerationJob, Language, Content, ContentExport, ExternalClient


class LanguageSettingsTests(TestCase):
    def test_admin_commit_false_saves_only_its_generation_languages(self):
        en = Language.objects.create(name='English', code='en')
        fr = Language.objects.create(name='French', code='fr')
        reply = GenerationType.objects.create(key='email_reply', name='Reply')
        greeting = GenerationType.objects.create(key='greeting', name='Greeting')
        greeting.languages.set([fr])
        config = AppSettings.objects.create()
        form = ReplyGenerationSettingsForm(data={'languages':[en.pk], 'daily_reply_generation_time':'03:00', 'daily_reply_generation_count':10, 'daily_reply_generation_delay_seconds':1}, instance=config)
        self.assertTrue(form.is_valid(), form.errors)
        instance = form.save(commit=False)
        instance.save()
        form.save_m2m()
        self.assertEqual(list(reply.languages.all()), [en])
        self.assertEqual(list(greeting.languages.all()), [fr])
        job = GenerationJob.objects.create(generation_type='email_reply')
        self.assertEqual(_load_dataset_items(job, get_dataset_config('language'), True, reply), [en])
        job.languages.set([fr])
        self.assertEqual(_load_dataset_items(job, get_dataset_config('language'), True, reply), [fr])
        en.is_active = False
        en.save()
        job.languages.clear()
        with self.assertRaises(JobPoolError):
            _load_dataset_items(job, get_dataset_config('language'), True, reply)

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
