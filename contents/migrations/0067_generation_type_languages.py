from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("contents", "0066_reply_export_source_and_remove_duplicate"),
    ]

    operations = [
        migrations.AddField(
            model_name="generationtype",
            name="languages",
            field=models.ManyToManyField(
                blank=True,
                help_text=(
                    "Languages used by this generation type when a job does not "
                    "specify its own language selection. An empty selection uses "
                    "all active languages."
                ),
                related_name="generation_types",
                to="contents.language",
            ),
        ),
    ]
