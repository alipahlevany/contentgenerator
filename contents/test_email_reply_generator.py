from unittest import TestCase

from contents.core_services.generators.base import GeneratorOutputError
from contents.core_services.generators.email_reply import EmailReplyGenerator


class EmailReplyGeneratorTests(TestCase):
    def test_valid_placeholder_is_preserved(self):
        title, body = EmailReplyGenerator().extract_output(
            "Hello [[first_name]], thank you for writing.", "Reply"
        )
        self.assertEqual(title, "Reply")
        self.assertIn("[[first_name]]", body)

    def test_malformed_placeholder_is_rejected(self):
        for body in ("Hello [[first_name", "Hello first_name]]", "Hello [[name]] and [[other"):
            with self.subTest(body=body), self.assertRaises(GeneratorOutputError):
                EmailReplyGenerator().extract_output(body, "Reply")

    def test_prompt_keeps_constraints_and_retry_guidance_separate(self):
        generator = EmailReplyGenerator()
        kwargs = dict(app_settings=None, language="English", topic=None,
                      audience=None, goal=None, prompt_template=None,
                      selected_rules=[], variation_key=123)
        initial = generator.build_prompt_data(**kwargs)
        retried = generator.build_prompt_data(
            **dict(kwargs, variation_key=456), retry_feedback="Use complete placeholders."
        )
        self.assertEqual(initial["system_prompt"], retried["system_prompt"])
        for token in generator.ALLOWED_PLACEHOLDERS:
            self.assertIn(token, initial["system_prompt"])
        self.assertIn("40-120 words", initial["system_prompt"])
        self.assertIn("50-70", initial["system_prompt"])
        self.assertIn("English", initial["user_prompt"])
        self.assertIn("456", retried["user_prompt"])
        self.assertNotIn("Use complete placeholders.", retried["user_prompt"])
        self.assertIn("fresh standalone example", retried["user_prompt"])
        self.assertNotIn("Use complete placeholders.", initial["system_prompt"])

    def test_unknown_placeholder_is_rejected(self):
        with self.assertRaises(GeneratorOutputError):
            EmailReplyGenerator().extract_output("Hi [[customer_id]].", "Reply")

    def test_scenarios_are_concrete_deterministic_and_varied(self):
        generator = EmailReplyGenerator()
        self.assertEqual(generator.scenario_direction(123), generator.scenario_direction(123))
        self.assertEqual(len({generator.scenario_direction(i)[0] for i in range(16)}), 16)
        self.assertEqual(len({generator.scenario_direction(i) for i in range(384)}), 384)

    def test_retry_feedback_is_not_treated_as_source_email(self):
        prompt = EmailReplyGenerator().build_prompt_data(
            None, "English", None, None, None, None, [], variation_key=1,
            retry_feedback="Apologize for duplicate content. " * 1000,
        )
        self.assertNotIn("Apologize", prompt["user_prompt"])
        self.assertLess(len(prompt["user_prompt"]), 1000)
        self.assertIn("Scenario:", prompt["user_prompt"])

    def test_observed_meta_replies_are_rejected(self):
        for body in (
            "I don’t have the original message or the reply details in this chat.",
            "Please share the message you would like me to respond to, and I’ll draft a fresh reply.",
            "Thanks for flagging the duplication. I’ll use fresh wording.",
            "I’m sorry for the duplicate content. I’ll revise it.",
        ):
            with self.subTest(body=body), self.assertRaises(GeneratorOutputError):
                EmailReplyGenerator().extract_output(body, "Reply")

    def test_recipient_question_and_multilingual_body_remain_valid(self):
        for body in (
            "A short discussion sounds useful. Which time would work best for you?",
            "Merci pour votre proposition. Quel objectif souhaitez-vous privilégier ?",
        ):
            self.assertEqual(EmailReplyGenerator().extract_output(body, "Reply")[1], body)
