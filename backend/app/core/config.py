from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    allowed_origins: str = "http://localhost:5173"
    cookie_secure: bool = False
    session_days: int = 14
    max_body_bytes: int = 5_000_000
    max_model_bytes: int = 80_000_000
    max_picture_bytes: int = 15_000_000
    # Python with the bpy package (Blender), for photo-real pictures. Empty: this server makes none.
    render_python: str = ""
    render_dir: str = ""
    render_minutes: int = 120
    # processor threads for one picture. 0: all of them
    render_threads: int = 0
    # The AI assistant (Claude). Empty: the website reads simple requests by itself.
    anthropic_api_key: str = ""
    anthropic_base_url: str = ""
    assistant_model: str = "claude-opus-5-6"

    # Email, only for links to choose a new password. Without it the link goes to the server's log.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
