from django import forms
from django.contrib import admin
from django.db.models import Sum, OuterRef, Subquery
from contents.models import GenerationLanguage
from django.utils.html import format_html
from django.urls import reverse
from contents.models import GenerationType, ReplyLanguage, GreetingLanguage, StandardLanguage


class GenerationLanguageForm(forms.ModelForm):
    def clean(self):
        cleaned = super().clean()
        language = cleaned.get('language')
        if language and self.instance.generation_type_id and GenerationLanguage.objects.filter(generation_type_id=self.instance.generation_type_id, language=language).exclude(pk=self.instance.pk).exists():
            self.add_error('language', 'This language is already configured in this section.')
        return cleaned


class GenerationLanguageAdmin(admin.ModelAdmin):
    form = GenerationLanguageForm
    change_list_template = 'admin/contents/languages/change_list.html'
    list_display = ('language', 'language_code', 'weight', 'selection_share', 'is_active', 'delete_link')
    list_editable = ('weight', 'is_active')
    list_filter = ('is_active',)
    search_fields = ('language__name', 'language__code')
    autocomplete_fields = ('language',)
    fields = ('language', 'weight', 'is_active')
    list_select_related = ('language', 'generation_type')
    ordering = ('language__name',)

    class Media:
        css = {'all': ('admin/language_export_studio.css',)}

    def get_queryset(self, request):
        totals = GenerationLanguage.objects.filter(generation_type_id=OuterRef('generation_type_id'), is_active=True, language__is_active=True).values('generation_type_id').annotate(total=Sum('weight')).values('total')
        return super().get_queryset(request).filter(generation_type__key=self.kind).annotate(active_weight_total=Subquery(totals))

    def get_form(self, request, obj=None, **kwargs):
        base = super().get_form(request, obj, **kwargs)
        kind = self.kind
        class ScopedForm(base):
            def __init__(self, *args, **kw):
                super().__init__(*args, **kw)
                self.instance.generation_type = GenerationType.objects.get(key=kind)
        return ScopedForm

    def save_model(self, request, obj, form, change):
        obj.generation_type = GenerationType.objects.get(key=self.kind)
        super().save_model(request, obj, form, change)
        GenerationType.objects.filter(pk=obj.generation_type_id).update(language_pool_configured=True)

    def delete_model(self, request, obj):
        GenerationType.objects.filter(pk=obj.generation_type_id).update(language_pool_configured=True)
        super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        GenerationType.objects.filter(key=self.kind).update(language_pool_configured=True)
        super().delete_queryset(request, queryset)

    @admin.display(description='Actions')
    def delete_link(self, obj):
        return format_html(
            '<a class="studio-trash" href="{}" title="Delete {}" aria-label="Delete {}">'
            '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">'
            '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v7M14 10v7" stroke-linecap="round" stroke-linejoin="round"/></svg></a>',
            reverse(f'admin:contents_{self.model._meta.model_name}_delete', args=[obj.pk]), obj.language.name, obj.language.name,
        )

    @admin.display(description='Code')
    def language_code(self, obj):
        return obj.language.code

    @admin.display(description='Selection share')
    def selection_share(self, obj):
        if not obj.is_active or not obj.language.is_active:
            return 'Disabled'
        return format_html('<span class="language-share">{}%</span>', round(obj.weight * 100 / max(obj.active_weight_total or 0, 1), 1))

    def changelist_view(self, request, extra_context=None):
        total_weight = self.get_queryset(request).filter(is_active=True, language__is_active=True).aggregate(total=Sum('weight'))['total'] or 0
        return super().changelist_view(request, extra_context={**(extra_context or {}), 'language_studio_title':self.model._meta.verbose_name_plural, 'language_total_weight':total_weight})


@admin.register(ReplyLanguage)
class ReplyLanguageAdmin(GenerationLanguageAdmin):
    kind = 'email_reply'


@admin.register(GreetingLanguage)
class GreetingLanguageAdmin(GenerationLanguageAdmin):
    kind = 'greeting'


@admin.register(StandardLanguage)
class StandardLanguageAdmin(GenerationLanguageAdmin):
    kind = 'standard'
