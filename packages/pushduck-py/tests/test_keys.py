"""The shared object-key case table.

``packages/pushduck/src/__tests__/fixtures/key-cases.json`` is read by the
TypeScript, Python and Go suites alike, so a rule changed in one language and
not the others fails CI instead of quietly giving one upload two keys.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from pushduck import UploadError
from pushduck.keys import generate_key, resolve_key, unique_name

CASES = json.loads(
    (
        Path(__file__).resolve().parents[2]
        / "pushduck/src/__tests__/fixtures/key-cases.json"
    ).read_text(encoding="utf-8")
)


def _label(text: str) -> str:
    return ascii(text[:40])


@pytest.mark.parametrize("case", CASES["accept"], ids=lambda c: _label(c["fragment"]))
def test_accepts(case):
    assert resolve_key(case["fragment"], "x") == case["key"]


@pytest.mark.parametrize("case", CASES["reject"], ids=lambda c: _label(c["fragment"]))
def test_rejects(case):
    with pytest.raises(UploadError) as raised:
        resolve_key(case["fragment"], "x")
    assert raised.value.code == "VALIDATION_FAILED"


@pytest.mark.parametrize("case", CASES["default"], ids=lambda c: _label(c["name"]))
def test_default_key(case):
    assert generate_key(case["name"]) == case["key"]


@pytest.mark.parametrize(
    "name, shape",
    [
        ("Q3 report.pdf", r"Q3_report-[0-9a-z]{10}\.pdf"),
        ("README", r"README-[0-9a-z]{10}"),
        (".env", r"\.env-[0-9a-z]{10}"),
        ("文档.pdf", r"文档-[0-9a-z]{10}\.pdf"),
    ],
)
def test_unique_name_adds_an_id_before_the_extension(name, shape):
    assert re.fullmatch(shape, unique_name(name))
    assert unique_name(name) != unique_name(name)
    # Survives the sanitising a channel's path goes through.
    path = f"tenant/{unique_name(name)}"
    assert resolve_key(path, name) == path


def test_a_lone_surrogate_is_refused_not_a_crash():
    """JSON can carry one; UTF-8 cannot encode it. Encoding used to raise
    ``UnicodeEncodeError`` deep inside signing."""
    with pytest.raises(UploadError) as raised:
        resolve_key("a\ud800b.png", "x")
    assert raised.value.code == "VALIDATION_FAILED"
    assert "well-formed" in raised.value.message
