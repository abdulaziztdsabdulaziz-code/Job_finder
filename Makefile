.PHONY: install dev test lint typecheck check-locales check-assets audit-ui verify smoke clean

PYTHON ?= .venv/Scripts/python.exe

install:
	$(PYTHON) -m pip install -r requirements.txt

dev:
	$(PYTHON) -m uvicorn app.main:app --reload --port 8080

test:
	$(PYTHON) -m pytest -v

lint:
	$(PYTHON) -m ruff check app scripts tests

typecheck:
	$(PYTHON) -m mypy app/domain app/security.py app/config.py

check-locales:
	$(PYTHON) scripts/check_locales.py

check-assets:
	$(PYTHON) scripts/check_assets.py

audit-ui:
	$(PYTHON) scripts/audit_ui_actions.py

verify: lint typecheck check-locales check-assets audit-ui test

smoke:
	$(PYTHON) scripts/smoke_test.py

clean:
	rm -rf .pytest_cache .mypy_cache .ruff_cache __pycache__
