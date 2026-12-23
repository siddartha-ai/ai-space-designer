from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    allowed_origins: str = "http://localhost:5173"
    # Left out: only over https when the site is on https
    cookie_secure: bool | None = None
    # The list of all calls at /api/docs. Turn it off on a public server.
    api_docs: bool = True
    session_days: int = 14
    max_body_bytes: int = 5_000_000
    max_model_bytes: int = 80_000_000
    max_picture_bytes: int = 15_000_000
    max_render_bytes: int = 25_000_000
    # What one person may keep, in projects and in megabytes of pictures
    most_projects: int = 300
    most_picture_mb: int = 2000
    # New accounts from one network address in an hour
    most_sign_ups: int = 20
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
    # Requests to the AI: one person in ten minutes and in a day, and everybody together in a day
    assistant_per_ten_minutes: int = 40
    assistant_per_day: int = 200
    assistant_per_day_all: int = 2000

    # Email, only for links to choose a new password. Without it the link goes to the server's log.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""

    @property
    def secure(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return all(o.startswith("https://") for o in self.origins)

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
