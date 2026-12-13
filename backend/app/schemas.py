from datetime import timezone
from typing import Any, Literal

from pydantic import AwareDatetime, BaseModel, EmailStr, Field, field_validator

from app.policy import Decision


class TriggerSource(BaseModel):
    type: Literal[
        "user_instruction",
        "untrusted_email_body",
        "untrusted_webpage",
        "untrusted_document",
        "tool_result",
        "unknown",
    ] = "unknown"
    content: str = Field(default="", max_length=10000)
    trust_level: Literal["trusted", "untrusted", "unknown"] = "unknown"


class RequestFields(BaseModel):
    @field_validator("*", check_fields=False)
    @classmethod
    def require_content(cls, value):
        if isinstance(value, str) and (not value.strip() or "\x00" in value):
            raise ValueError("Provide nonblank text without null characters")
        return value


class ToolCallRequest(RequestFields):
    model_config = {"extra": "forbid"}

    request_id: str = Field(min_length=1, max_length=128)
    agent_id: str = Field(min_length=1, max_length=128)
    user_id: str = Field(min_length=1, max_length=128)
    session_id: str = Field(min_length=1, max_length=128)
    original_goal: str = Field(min_length=1, max_length=4000)
    tool: str = Field(min_length=1, max_length=128)
    arguments: dict[str, Any]
    trigger_source: TriggerSource | None = Field(default_factory=TriggerSource)


class EmailSendArguments(RequestFields):
    model_config = {"extra": "forbid"}

    recipient: EmailStr
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=10000)


class NoteArguments(RequestFields):
    model_config = {"extra": "forbid"}

    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=10000)


class ToolCallSummary(BaseModel):
    model_config = {"extra": "forbid"}

    request_id: str
    agent_id: str
    tool: str
    arguments: dict[str, Any]
    decision: Decision
    reason: str
    timestamp: AwareDatetime
    approval_status: Literal["not_required", "pending", "approved", "denied"]

    @field_validator("timestamp")
    @classmethod
    def convert_timestamp_to_utc(cls, value):
        return value.astimezone(timezone.utc)
