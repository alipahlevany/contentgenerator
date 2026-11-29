from django.contrib import admin

from .intelligence_dashboard import custom_admin_index


from contents.models import (
    AIUsageLog,
    Audience,
    BlockedKeyword,
    Content,
    EmailReply,
    ContentRule,
    DatasetEvent,
    DatasetPerformance,
    GenerationJob,
    GenerationJobLog,
    GenerationPattern,
    Greeting,
    WarmupTemplate,
    StandardGenerationSettings,
    SharedGenerationSettings,
    ReplyGenerationSettings,
    GreetingGenerationSettings,
    Goal,
    Language,
    PromptTemplate,
    Topic,
)

from .base_items import (
    AudienceAdmin,
    BlockedKeywordAdmin,
    ContentRuleAdmin,
    GoalAdmin,
    LanguageAdmin,
    PromptTemplateAdmin,
    TopicAdmin,
)
from .content import (
    ContentAdmin,
    EmailReplyAdmin,
    GreetingAdmin,
)
from .generation_job import GenerationJobAdmin
from .generation_log import (
    AIUsageLogAdmin,
    DatasetEventAdmin,
    DatasetPerformanceAdmin,
    GenerationJobLogAdmin,
    GenerationPatternAdmin,
)

# These modules register their models with @admin.register.
from . import settings_sections  # noqa: F401
from . import content_export  # noqa: F401
from . import delivery  # noqa: F401
from . import external_client  # noqa: F401
from . import warmup_template  # noqa: F401


admin.site.register(AIUsageLog, AIUsageLogAdmin)
admin.site.register(Topic, TopicAdmin)
admin.site.register(Audience, AudienceAdmin)
admin.site.register(Goal, GoalAdmin)
admin.site.register(Language, LanguageAdmin)
admin.site.register(BlockedKeyword, BlockedKeywordAdmin)
admin.site.register(ContentRule, ContentRuleAdmin)
admin.site.register(PromptTemplate, PromptTemplateAdmin)

admin.site.register(DatasetEvent, DatasetEventAdmin)
admin.site.register(DatasetPerformance, DatasetPerformanceAdmin)
admin.site.register(GenerationPattern, GenerationPatternAdmin)

admin.site.register(Content, ContentAdmin)
admin.site.register(EmailReply, EmailReplyAdmin)
admin.site.register(Greeting, GreetingAdmin)
# Registered in contents.admin.warmup_template for the separate template section.
admin.site.register(GenerationJob, GenerationJobAdmin)
admin.site.register(GenerationJobLog, GenerationJobLogAdmin)


admin.site.index = custom_admin_index

from . import generation_languages  # noqa: F401
