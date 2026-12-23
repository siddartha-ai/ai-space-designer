"""Sends the few emails that this app needs."""

import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import get_settings

log = logging.getLogger("spaces")


def available() -> bool:
    s = get_settings()
    return bool(s.smtp_host and s.mail_from)


def send(to: str, subject: str, text: str) -> None:
    s, mail = get_settings(), EmailMessage()
    mail["From"], mail["To"], mail["Subject"] = s.mail_from, to, subject
    mail.set_content(text)
    context = ssl.create_default_context()
    try:
        if s.smtp_port == 465:
            server = smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=20, context=context)
        else:
            server = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20)
        with server:
            if s.smtp_port not in (465, 1025):  # 1025: a mail catcher on one's own computer
                server.starttls(context=context)
            if s.smtp_user:
                server.login(s.smtp_user, s.smtp_password)
            server.send_message(mail)
    except (OSError, smtplib.SMTPException):
        # without the address, which is private
        log.exception("An email could not be sent")


def send_reset(to: str, name: str, link: str) -> None:
    if not available():
        # for running the app on one's own computer
        log.warning("No email is set up. Link to choose a new password: %s", link)
        return
    send(
        to,
        "Choose a new password",
        f"Hello {name},\n\nOpen this link to choose a new password for AI Space Designer. "
        f"It works once, for one hour:\n\n{link}\n\n"
        "If you did not ask for this, you can ignore this email. Your password stays as it is.\n",
    )
