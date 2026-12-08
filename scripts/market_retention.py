"""Keep a rolling cache of Anguor prices on a ten-day cleanup cycle."""

from datetime import date, timedelta

from persiantools.jdatetime import JalaliDate


RETENTION_DAYS = 10


def oldest_kept_day(today):
    oldest = JalaliDate(today - timedelta(days=RETENTION_DAYS - 1))
    return f"{oldest.year:04d}/{oldest.month:02d}/{oldest.day:02d}"


def prune_prices(feed, today):
    try:
        last_cleanup = date.fromisoformat(feed.get("retentionCheckedOn") or "")
    except (TypeError, ValueError):
        last_cleanup = None
    if last_cleanup and 0 <= (today - last_cleanup).days < RETENTION_DAYS:
        return feed
    if feed["publishedDay"] < oldest_kept_day(today):
        return {
            "published": "",
            "publishedDay": feed["publishedDay"],
            "status": "expired",
            "rows": [],
            "retentionCheckedOn": today.isoformat(),
        }
    return dict(feed, retentionCheckedOn=today.isoformat())
