"""Extract the published Anguor wholesale table into the app's public JSON feed."""

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup
from persiantools.jdatetime import JalaliDate

from market_retention import oldest_kept_day, prune_prices

SOURCE = "https://anguor.com/flower-day-price/"
DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
MONTHS = "فروردین اردیبهشت خرداد تیر مرداد شهریور مهر آبان آذر دی بهمن اسفند".split()
GRADES = ("فوق (+A)", "ممتاز (A)", "سوپر (B)", "یک (C)", "دو (D)", "بدون درجه")
PRICE = re.compile(r"(?<!\d)(\d+(?:[,.٬\s]\d{3})*)\s*تومان")
DATE = re.compile(
    r"آخرین\s+به[\s‌]*روز[\s‌]*رسانی\s+قیمت\s*[:：]?\s*"
    r"(\(?\s*(\d{1,2})\s+(" + "|".join(MONTHS) + r")\b[^()\n]{0,80}\)?)"
)


def download(url):
    request = Request(url, headers={"Accept": "text/html,application/json", "Cache-Control": "no-cache"})
    with urlopen(request, timeout=22) as response:
        if "/.wgchallenge/" in response.url:
            raise ValueError("the source returned a browser verification page")
        result = response.read(8_000_001)
        if len(result) > 8_000_000:
            raise ValueError("response exceeds 8 MB")
        return result


def published_date(page, now):
    text = page.get_text("\n", strip=True).translate(DIGITS)
    match = DATE.search(text)
    if not match:
        raise ValueError("publisher date is missing")
    label, day, month_name = match.groups()
    month = MONTHS.index(month_name) + 1
    current = JalaliDate(now.date())
    printed_year = re.search(r"\b(1[34]\d{2})\b", label)
    year = int(printed_year[0]) if printed_year else current.year
    if not printed_year and (month, int(day)) > (current.month, current.day):
        year -= 1
    date = JalaliDate(year, month, int(day))
    return label.strip("() \t"), f"{date.year:04d}/{date.month:02d}/{date.day:02d}"


def quote_from(text, grade):
    text = text.translate(DIGITS)
    match = PRICE.search(text)
    if not match:
        if re.search(r"\d", text):
            raise ValueError(f"unrecognized price formatting in grade {grade}")
        return None
    amount = int(re.sub(r"\D", "", match[1]))
    if amount <= 0 or amount > 1_000_000_000:
        raise ValueError(f"invalid amount in grade {grade}")
    detail = re.sub(r"^\s*(?:\+?[A-D]|[A-D]\+)\s*", "", text[:match.start()]).strip()
    return {"grade": grade, "amount": amount, "detail": detail}


def parse(html, now):
    page = BeautifulSoup(html, "html.parser")
    for table in page.find_all("table"):
        headers = [th.get_text(" ", strip=True) for th in table.select("thead th")]
        if len(headers) != 8 or "نام گل" not in headers[0] or "واحد" not in headers[1]:
            continue
        if not all(token in header for token, header in zip(("فوق", "ممتاز", "سوپر", "یک", "دو", "بدون"), headers[2:])):
            continue
        rows = []
        for tr in table.select("tbody tr") or table.find_all("tr"):
            cells = tr.find_all(["th", "td"], recursive=False)
            if not tr.find("td"):
                continue
            if len(cells) != 8:
                raise ValueError("unexpected price table row")
            name, unit, *values = [cell.get_text(" ", strip=True) for cell in cells]
            quotes = [quote for grade, value in zip(GRADES, values) if (quote := quote_from(value, grade))]
            if name and unit and quotes:
                rows.append({"name": name, "unit": unit, "quotes": quotes})
        if len(rows) < 5 or len({row["name"] for row in rows}) != len(rows):
            raise ValueError("price table is incomplete or has duplicate names")
        label, day = published_date(page, now)
        return {"published": label, "publishedDay": day, "status": "ok", "rows": rows}
    raise ValueError("the Anguor wholesale table was not found")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--source-url", default=SOURCE)
    parser.add_argument("--html", type=Path, help="Local copy of the publisher page for testing or recovery")
    args = parser.parse_args()
    previous = json.loads(args.out.read_text(encoding="utf-8"))
    if args.previous and args.previous.is_file():
        try:
            live = json.loads(args.previous.read_text(encoding="utf-8"))
            if (live.get("rows") or live.get("status") == "expired") and live["publishedDay"] >= previous["publishedDay"]:
                previous = live
        except (OSError, ValueError, KeyError) as error:
            print(f"Previous deployment unavailable: {error}", file=sys.stderr)

    now = datetime.now(ZoneInfo("Asia/Tehran"))
    previous = prune_prices(previous, now.date())
    try:
        if urlsplit(args.source_url).scheme != "https":
            raise ValueError("the publisher endpoint must use HTTPS")
        raw = args.html.read_bytes() if args.html else download(args.source_url)
        if raw.lstrip().startswith(b"{"):
            raw = json.loads(raw).get("content", {}).get("rendered")
            if not isinstance(raw, str):
                raise ValueError("the endpoint did not return a rendered wholesale table")
        fresh = parse(raw, now)
        if fresh["publishedDay"] < oldest_kept_day(now.date()):
            raise ValueError("publisher returned prices at least ten days old")
        if fresh["publishedDay"] < previous["publishedDay"]:
            raise ValueError("publisher returned a date older than the last good feed")
        if all(fresh[key] == previous.get(key) for key in ("published", "publishedDay", "rows")):
            result = dict(previous, status="ok")
        else:
            result = dict(fresh, checkedAt=now.isoformat(), retentionCheckedOn=previous["retentionCheckedOn"])
    except (OSError, ValueError) as error:
        print(f"::warning::Anguor update unavailable: {error}", file=sys.stderr)
        result = dict(previous, status="unavailable" if previous["rows"] else "expired")
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{result['status']}: {len(result['rows'])} rates dated {result['publishedDay']}")


if __name__ == "__main__":
    main()
