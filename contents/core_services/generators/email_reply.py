import re

from contents.core_services.generators.base import (
    BaseGenerator,
    GeneratorOutputError,
)


LEGACY_REPLY_TITLE = re.compile(r"^Email Reply [0-9a-f]{12}$", re.IGNORECASE)


def build_reply_title(body, language=None):
    """Build a short, human-readable label from a generated reply."""
    language_name = getattr(language, "name", language)
    language_name = " ".join(str(language_name or "").split())
    opening = " ".join(str(body or "").split())
    if len(opening) > 34:
        opening = opening[:31].rsplit(" ", 1)[0].rstrip(" ,;:-") + "…"
    prefix = f"{language_name} reply" if language_name else "Email reply"
    return f"{prefix} — {opening}"[:255] if opening else prefix


def reply_display_title(content):
    """Replace legacy UUID-like reply labels in admin views with readable titles."""
    if LEGACY_REPLY_TITLE.fullmatch(content.title or ""):
        return build_reply_title(content.generated_content, content.language)
    return content.title


class EmailReplyGenerator(BaseGenerator):

    def get_pool_log_message(
        self,
        languages,
        **kwargs,
    ):
        return (
            "Using email reply generation pool. "
            f"Languages: {len(languages)}."
        )

    def select_generation_context(
        self,
        *,
        languages,
        random_module,
        **kwargs,
    ):
        return {
            "language": (
                random_module.choices(languages, weights=[item.generation_weight for item in languages], k=1)[0]
                if languages and hasattr(languages[0], "generation_weight")
                else random_module.choice(languages)
            ),
            "topic": None,
            "audience": None,
            "goal": None,
            "prompt_template": None,
            "selected_rules": [],
            "variation_key": random_module.randrange(
                1,
                1_000_000_000,
            ),
        }

    # Concrete fictional situations prevent the model from asking the operator
    # for a source email. These are instructions, never user-supplied content.
    SCENARIOS = (
        "A colleague offered helpful feedback. Acknowledge one useful perspective and welcome continued collaboration.",
        "A colleague suggested a short discussion. Agree in principle and ask them to suggest a convenient time, without confirming a booking.",
        "Someone sent a useful resource. Appreciate the recommendation and explain your interest in exploring the topic, without claiming to have read it.",
        "A contact introduced themselves professionally. Respond warmly and invite them to describe their current focus.",
        "A colleague asked whether you would like to exchange ideas. Express interest and suggest starting with their main question.",
        "Someone offered to help. Appreciate the offer and ask which part they would be most comfortable contributing to.",
        "A colleague requested feedback on a draft. Welcome the opportunity and ask which aspect they want you to focus on, without claiming to have reviewed it.",
        "A contact asked to stay in touch. Welcome future conversation and invite updates on topics relevant to both of you.",
        "Someone proposed a collaboration. Express cautious interest and ask about the intended outcome and responsibilities, without making a commitment.",
        "A colleague shared an alternative approach. Recognize its potential and suggest comparing its practical benefits with the current approach.",
        "Someone asked for clarification on a broad request. Agree that a narrower focus would help and invite them to identify the most important question.",
        "A colleague sent a reminder about an open discussion. Acknowledge it and suggest clarifying the next step together, without promising a deadline.",
        "Someone invited you to contribute ideas. Welcome the invitation and suggest beginning with a shared goal before choosing an approach.",
        "A contact asked about your preferences for communication. Explain that a concise written outline is a useful starting point, with discussion when needed.",
        "A colleague raised a concern about an unclear plan. Validate the concern and suggest identifying the uncertain parts before moving forward.",
        "Someone thanked you for a constructive conversation. Reciprocate warmly and leave the door open for exchanging further perspectives.",
    )
    TONES = (
        "warm and straightforward", "calm and practical", "friendly and concise",
        "thoughtful and professional", "courteous and conversational", "confident but modest",
    )
    STRUCTURES = (
        "Open with the main response, then give one useful next step.",
        "Open by acknowledging the sender's point, then state your response directly.",
        "Begin with a brief personal reaction and end with a relevant invitation.",
        "Lead with a practical suggestion, then explain briefly why it helps.",
    )

    def scenario_direction(self, variation_key):
        try:
            key = abs(int(variation_key or 0))
        except (ValueError, TypeError):
            key = 0
        scenario = self.SCENARIOS[key % len(self.SCENARIOS)]
        key //= len(self.SCENARIOS)
        tone = self.TONES[key % len(self.TONES)]
        key //= len(self.TONES)
        return scenario, tone, self.STRUCTURES[key % len(self.STRUCTURES)]

    ALLOWED_PLACEHOLDERS = {
        "[[name]]",
        "[[first_name]]",
        "[[company]]",
        "[[email]]",
        "[[phone]]",
        "[[website]]",
        "[[link]]",
        "[[order_number]]",
        "[[date]]",
    }

    PLACEHOLDER_PATTERN = re.compile(
        r"\[\[[^\[\]\r\n]+\]\]"
    )

    def build_prompt_data(
        self,
        app_settings,
        language,
        topic,
        audience,
        goal,
        prompt_template,
        selected_rules,
        variation_key=None,
        retry_feedback="",
    ):
        # Reply generation intentionally ignores:
        # topic, audience, goal, prompt_template and content rules.
        language_name = getattr(
            language,
            "name",
            str(language),
        )

        placeholder_list = ", ".join(
            sorted(self.ALLOWED_PLACEHOLDERS)
        )

        # Keep shared instructions stable and compact; put variation and
        # retry-specific guidance only in the user input. Do not shorten the
        # answer budget: truncation can cause extra paid generation attempts.
        system_prompt = (
            "Create one reusable sample email reply for a template library in the requested language. "
            "The supplied scenario is the complete fictional context; no source email will be provided. "
            "Write directly to the fictional sender, never to the person running this generator. "
            "Do not ask for an original email, offer to draft a reply, discuss missing context, "
            "or mention duplication, revisions, instructions, or generation. "
            "A relevant question to the fictional sender is allowed when the scenario calls for it. "
            "Be natural and specific to the scenario, with varied openings and useful wording. "
            "Do not invent names, dates, completed actions, bookings, deadlines, promises, URLs or contact details. "
            f"Use placeholders only if essential and only these exact tokens: {placeholder_list}. "
            "40-120 words, ideally 50-70, in 2-3 short paragraphs. "
            "Return only the final reply body: no subject, labels, explanation, signature or initials. "
            "Finish every sentence. Never print the variation ID or scenario description."
        )
        scenario, tone, structure = self.scenario_direction(variation_key)
        user_prompt = (
            f"Language: {language_name}.\nScenario: {scenario}\n"
            f"Tone: {tone}.\nStructure: {structure}\nVariation: {variation_key}."
        )
        if retry_feedback:
            # Internal duplicate/validation messages must never become the
            # fictional sender's message. Keep regeneration guidance bounded.
            user_prompt += "\nWrite a fresh standalone example for this scenario with distinct wording."

        return {
            "system_prompt": system_prompt,
            "user_prompt": user_prompt,
            # Used only as a safe fallback if extraction ever returns no title.
            "fallback_title": "Email reply",
        }

    def _validate_placeholders(self, text):
        placeholders = set(
            self.PLACEHOLDER_PATTERN.findall(text)
        )

        invalid = placeholders - self.ALLOWED_PLACEHOLDERS

        if invalid:
            raise GeneratorOutputError(
                "Unsupported placeholders: "
                + ", ".join(sorted(invalid))
            )

        # The exact-token check above does not catch incomplete delimiters.
        without_valid_tokens = self.PLACEHOLDER_PATTERN.sub("", text)
        if "[[" in without_valid_tokens or "]]" in without_valid_tokens:
            raise GeneratorOutputError("Malformed reply placeholder.")

    def extract_output(
        self,
        generated_text,
        fallback_title,
        *,
        language=None,
    ):
        body = generated_text.strip()

        self._validate_placeholders(body)
        if re.search(
            r"(?:please (?:share|paste|provide|send).{0,80}(?:original (?:email|message)|message you.{0,30}respond))"
            r"|(?:I (?:don.t|do not) have the original (?:message|email))"
            r"|(?:(?:I.ll|I will) draft (?:a |the )?(?:fresh |ready.to.send )?(?:reply|response))"
            r"|(?:sorry for (?:the )?duplicate content)"
            r"|(?:flagging (?:the )?(?:duplication|duplicate))",
            body, re.IGNORECASE | re.DOTALL,
        ):
            raise GeneratorOutputError("Reply contains drafting commentary instead of an email reply.")

        title = build_reply_title(body, language) if language else fallback_title
        return title, body
