from datetime import timedelta
from unittest.mock import Mock
from django.test import TestCase, RequestFactory
from django.contrib.auth import get_user_model
from django.contrib import admin
from django.utils import timezone
from contents.models import GenerationType, Language, GenerationLanguage, GenerationJob, Content, ContentExport, ExternalClient, ReplyLanguage
from contents.core_services.datasets.job_pool_v2 import get_job_generation_pool_v2, JobPoolError
from contents.core_services.generators.email_reply import EmailReplyGenerator
from contents.admin.export_daily import daily_export_context
from contents.admin.generation_languages import ReplyLanguageAdmin

class LanguageStudioTests(TestCase):
    def setUp(self):
        self.en=Language.objects.create(name='English',code='en')
        self.fr=Language.objects.create(name='French',code='fr')
        self.reply=GenerationType.objects.create(key='email_reply',name='Reply')
        self.greeting=GenerationType.objects.create(key='greeting',name='Greeting')

    def test_weights_are_independent_and_all_disabled_stops(self):
        from contents.models import DatasetCategory, GenerationTypeDataset
        category=DatasetCategory.objects.create(key='language',name='Language')
        GenerationTypeDataset.objects.create(generation_type=self.reply,dataset_category=category)
        GenerationTypeDataset.objects.create(generation_type=self.greeting,dataset_category=category)
        for kind,weights in [(self.reply,(7,3)),(self.greeting,(1,9))]:
            for language,weight in zip([self.en,self.fr],weights):
                GenerationLanguage.objects.create(generation_type=kind,language=language,weight=weight)
        job=GenerationJob.objects.create(generation_type='email_reply')
        languages=get_job_generation_pool_v2(job)['language']['items']
        self.assertEqual([item.generation_weight for item in languages],[7,3])
        rng=Mock();rng.choices.return_value=[languages[0]]
        EmailReplyGenerator().select_generation_context(languages=languages,random_module=rng)
        rng.choices.assert_called_once_with(languages,weights=[7,3],k=1)
        job.generation_type='greeting'
        self.assertEqual([item.generation_weight for item in get_job_generation_pool_v2(job)['language']['items']],[1,9])
        GenerationLanguage.objects.filter(generation_type=self.reply).update(is_active=False)
        job.generation_type='email_reply'
        with self.assertRaises(JobPoolError):get_job_generation_pool_v2(job)

    def test_duplicate_language_is_rejected_and_admin_is_scoped(self):
        GenerationLanguage.objects.create(generation_type=self.reply,language=self.en)
        GenerationLanguage.objects.create(generation_type=self.greeting,language=self.en)
        user=get_user_model().objects.create_superuser(username='admin',password='local-test')
        request=RequestFactory().get('/');request.user=user
        model_admin=ReplyLanguageAdmin(ReplyLanguage,admin.site)
        self.assertEqual(model_admin.get_queryset(request).count(),1)
        form=model_admin.get_form(request)(data={'language':self.en.pk,'weight':3,'is_active':True})
        self.assertFalse(form.is_valid())
        self.assertIn('language',form.errors)

    def test_daily_exports_use_export_date_and_deduplicate(self):
        one=ExternalClient.objects.create(name='One',code='one')
        two=ExternalClient.objects.create(name='Two',code='two')
        content=Content.objects.create(title='Reply',content_type='email_reply',language=self.en)
        for client in [one,two]:ContentExport.objects.create(content=content,client=client,status='success',exported_at=timezone.now())
        request=RequestFactory().get('/')
        report=daily_export_context(request,ContentExport.objects.all())
        self.assertEqual(report['daily_export_total'],1)
        self.assertEqual(report['daily_export_destinations'],2)
        self.assertEqual(len(report['daily_export_rows']),2)
        request=RequestFactory().get('/',{'report_day':(timezone.localdate()-timedelta(days=3)).isoformat()})
        report=daily_export_context(request,ContentExport.objects.all())
        self.assertEqual(report['daily_export_total'],0)

    def test_export_cards_render_and_reference_links_work(self):
        from django.test import override_settings
        user=get_user_model().objects.create_superuser(username='viewer',password='local-test')
        self.client.force_login(user)
        with override_settings(SECURE_SSL_REDIRECT=False):
            for route in ['replycontentexport','greetingcontentexport']:
                response=self.client.get(f'/admin/contents/{route}/')
                self.assertEqual(response.status_code,200)
                self.assertContains(response,'What was exported?')
                self.assertContains(response,'0 exports')
            one=ExternalClient.objects.create(name='One',code='one')
            content=Content.objects.create(title='Reply',content_type='email_reply',language=self.en)
            ContentExport.objects.create(content=content,client=one,status='success',exported_at=timezone.now())
            request=RequestFactory().get('/')
            row=daily_export_context(request,ContentExport.objects.all())['daily_export_rows'][0]
            response=self.client.get('/admin/contents/replycontentexport/'+row['url'])
            self.assertEqual(response.status_code,200)
            self.assertContains(response,f'Reply #{content.pk}')

    def test_destination_today_and_yesterday_are_separate_and_unique(self):
        from datetime import datetime, time
        from contents.admin.export_daily import destination_recent_exports
        one=ExternalClient.objects.create(name='One',code='one')
        two=ExternalClient.objects.create(name='Two',code='two')
        en=Content.objects.create(title='English reply',content_type='email_reply',language=self.en)
        fr=Content.objects.create(title='French reply',content_type='email_reply',language=self.fr)
        yesterday=timezone.make_aware(datetime.combine(timezone.localdate()-timedelta(days=1),time(12)))
        ContentExport.objects.create(content=en,client=one,content_hash='v1',status='success',exported_at=timezone.now())
        ContentExport.objects.create(content=en,client=one,content_hash='v2',status='success',exported_at=timezone.now())
        ContentExport.objects.create(content=fr,client=one,status='success',exported_at=yesterday)
        ContentExport.objects.create(content=fr,client=two,status='success',exported_at=timezone.now())
        data=destination_recent_exports(ContentExport.objects.all())['clients']
        self.assertEqual(data[str(one.pk)]['today']['count'],1)
        self.assertEqual(data[str(one.pk)]['today']['languages'][0]['name'],'English')
        self.assertEqual(data[str(one.pk)]['yesterday']['count'],1)
        self.assertEqual(data[str(one.pk)]['yesterday']['languages'][0]['name'],'French')
        self.assertEqual(data[str(two.pk)]['today']['count'],1)
        self.assertEqual(data[str(two.pk)]['yesterday']['count'],0)

    def test_add_and_delete_languages_for_all_sections_preserves_content(self):
        from django.test import override_settings
        from contents.models import DatasetCategory, GenerationTypeDataset
        GenerationType.objects.create(key='standard',name='Standard')
        category=DatasetCategory.objects.create(key='language',name='Language')
        for kind in GenerationType.objects.all():GenerationTypeDataset.objects.create(generation_type=kind,dataset_category=category)
        saved=Content.objects.create(title='Saved reply',content_type='email_reply',language=self.en)
        user=get_user_model().objects.create_superuser(username='owner',password='local-test')
        self.client.force_login(user)
        with override_settings(SECURE_SSL_REDIRECT=False):
            for route,kind in [('replylanguage','email_reply'),('greetinglanguage','greeting'),('standardlanguage','standard')]:
                response=self.client.post(f'/admin/contents/{route}/add/',{'language':self.en.pk,'weight':5,'is_active':'on','_save':'Save'})
                self.assertEqual(response.status_code,302)
                row=GenerationLanguage.objects.get(generation_type__key=kind)
                page=self.client.get(f'/admin/contents/{route}/')
                self.assertContains(page, 'studio-trash')
                self.assertContains(page, 'aria-label="Delete English"')
                self.assertContains(page, 'operations_finish.css')
                response=self.client.post(f'/admin/contents/{route}/{row.pk}/delete/',{'post':'yes'})
                self.assertEqual(response.status_code,302)
                self.assertFalse(GenerationLanguage.objects.filter(generation_type__key=kind).exists())
                job=GenerationJob.objects.create(generation_type=kind)
                with self.assertRaises(JobPoolError):get_job_generation_pool_v2(job)
        saved.refresh_from_db()
        self.assertEqual(saved.language_id,self.en.pk)
        self.assertTrue(Language.objects.filter(pk=self.en.pk).exists())
