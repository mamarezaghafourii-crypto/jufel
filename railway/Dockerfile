FROM python:3.12-slim

WORKDIR /srv/jufel
COPY scripts/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY scripts/update-market.py ./update-market.py
COPY scripts/market_retention.py ./market_retention.py
COPY market-prices.json ./seed.json
COPY railway/serve-market.py ./serve-market.py

CMD ["python", "-u", "serve-market.py"]
