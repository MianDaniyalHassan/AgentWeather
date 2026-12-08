import json
import re

from langchain_groq import ChatGroq

from config import GROQ_KEY, LLM_MODELS


def _ask(model, prompt):
    llm = ChatGroq(model=model, api_key=GROQ_KEY, temperature=0.3, max_retries=0, timeout=30)
    return llm.invoke(prompt).content


def validate_response(raw, keys):
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("response must be non-empty text")
    clean = raw.strip()
    if keys is None:
        if clean.startswith(("```", "{", "[")):
            raise ValueError("report response must be plain text")
        return clean

    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", clean, flags=re.IGNORECASE | re.DOTALL)
    data = json.loads(fenced[1] if fenced else clean)
    if not isinstance(data, dict) or data.keys() != set(keys):
        raise ValueError("alert response must contain exactly the required audience keys")
    if not all(isinstance(value, str) and value.strip() for value in data.values()):
        raise ValueError("alert response must contain non-empty text for each audience")
    return {key: data[key].strip() for key in keys}


def generate(log, agent, prompt, template, keys=None):
    for model in LLM_MODELS:
        out = log.call(agent, model, prompt, lambda name=model: _ask(name, prompt),
                       validate=lambda raw: validate_response(raw, keys))
        if out is not None:
            return out, model
    log.call(agent, "template", prompt, lambda: json.dumps(template) if keys else template)
    return template, "template"
