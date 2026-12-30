"""Tests for safe page editing and concurrent configuration changes."""
import pytest
from custom_components.divoom_pixoo.editor_model import revision, validate_pages

TEXT = {"type": "text", "content": "{{ states('sensor.example') }}",
        "position": [0, 4], "color": [255, 255, 255], "font": "PICO_8"}
RECT = {"type": "rectangle", "position": [0, 0], "size": [64, 64],
        "color": [0, 1, 2], "filled": True}


def test_valid_pages():
    validate_pages([{"page_type": "clock", "id": 182},
                    {"page_type": "components", "components": [TEXT, RECT]}], [])


@pytest.mark.parametrize("component", [
    {**TEXT, "position": [-1, 0]},
    {**TEXT, "position": [64, 0]},
    {**TEXT, "color": [256, 0, 0]},
    {**RECT, "position": [1, 0]},
    {**RECT, "size": [0, 1]},
    {"type": "image", "image_url": "https://example.com/image.png"},
])
def test_invalid_new_component(component):
    with pytest.raises(ValueError):
        validate_pages([{"page_type": "components", "components": [component]}], [])


def test_preserve_advanced_existing_data():
    advanced = {"page_type": "PV", "power": "{{ states('sensor.example') }}"}
    image = {"type": "image", "image_path": "/config/example.png", "position": [0, 0]}
    custom = {"page_type": "components", "components": [image]}
    validate_pages([custom, advanced, {**custom, "components": [image, TEXT]}], [advanced, custom])


def test_no_pages_allowed():
    validate_pages([], [{"page_type": "clock", "id": 182}])


def test_revision_changes_and_order_independent():
    assert revision({"a": 1, "b": 2}) == revision({"b": 2, "a": 1})
    assert revision({"a": 1}) != revision({"a": 2})


def test_invalid_page_limit_and_duration():
    with pytest.raises(ValueError):
        validate_pages([{"page_type": "clock", "id": 1}] * 65, [])
    with pytest.raises(ValueError):
        validate_pages([{"page_type": "clock", "id": 1, "duration": 0}], [])
