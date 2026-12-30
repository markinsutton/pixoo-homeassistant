"""Regression tests for the offline preview and new graphical components."""
import base64
from io import BytesIO
from unittest.mock import patch

import pytest
from PIL import Image

from custom_components.divoom_pixoo.editor_model import validate_pages
from custom_components.divoom_pixoo.editor_preview import PreviewCanvas, render_preview
from custom_components.divoom_pixoo.editor_widgets import widget_fraction
from custom_components.divoom_pixoo.pixoo64 import Pixoo, FontManager


def page(*components):
    return {"page_type": "components", "components": list(components)}


def pixel(data, x, y):
    start = (y * 64 + x) * 3
    return tuple(data[start:start+3])


def test_offline_preview_uses_real_pixel_buffer_without_network():
    font_manager = FontManager()
    components = [{"type": "text", "position": [1, 2], "content": "A",
                   "font": "PICO_8", "color": [255, 255, 255]}]
    with patch.object(Pixoo, "__init__", side_effect=AssertionError("Network device constructed")):
        encoded, warnings = render_preview(components, font_manager)
    actual = base64.b64decode(encoded)
    expected = PreviewCanvas()
    expected.draw_text("A", (1, 2), [255, 255, 255], font_manager.get_font("PICO_8"))
    assert len(actual) == 64 * 64 * 3
    assert actual == expected.rgb_bytes()
    assert any(actual)
    assert warnings == []
    with pytest.raises(RuntimeError):
        expected.push()


def test_image_and_progress_widget():
    output = BytesIO()
    Image.new("RGBA", (2, 2), (255, 0, 0, 255)).save(output, "PNG")
    image = {"type": "image", "position": [0, 0],
             "image_data": base64.b64encode(output.getvalue()).decode()}
    bar = {"type": "progress", "position": [0, 4], "size": [8, 3],
           "min": 0, "max": 100, "value": 50, "color": [0, 255, 0],
           "background": [1, 2, 3]}
    validate_pages([page(image, bar)], [])
    data, warnings = render_preview([image, bar], FontManager())
    pixels = base64.b64decode(data)
    assert pixel(pixels, 0, 0) == (255, 0, 0)
    assert pixel(pixels, 3, 4) == (0, 255, 0)
    assert pixel(pixels, 4, 4) == (1, 2, 3)
    assert not warnings
    with pytest.raises(ValueError):
        validate_pages([page({**image, "image_url": "https://example.invalid"})], [])
    with pytest.raises(ValueError):
        validate_pages([page({**bar, "max": 0})], [])


def test_names_preserve_advanced_and_limits():
    advanced = {"page_type": "solar", "power": "original"}
    validate_pages([{**advanced, "name": "Energy"}], [advanced])
    with pytest.raises(ValueError):
        validate_pages([{**advanced, "name": "x"*81}], [advanced])
    with pytest.raises(ValueError):
        validate_pages([{**advanced, "power": "changed"}], [advanced])


def test_widget_fraction_and_gauge():
    assert widget_fraction("unavailable", 0, 100) is None
    assert widget_fraction(200, 0, 100) == 1
    assert widget_fraction(-2, 0, 100) == 0
    assert widget_fraction(50, 0, 100) == .5
    gauge = {"type": "gauge", "position": [4, 4], "size": [32, 16],
             "min": 0, "max": 100, "value": 50,
             "color": [255, 0, 0], "background": [0, 0, 255]}
    validate_pages([page(gauge)], [])
    data, warnings = render_preview([gauge], FontManager())
    raw = base64.b64decode(data)
    assert not warnings
    colors = [tuple(raw[i:i+3]) for i in range(0, len(raw), 3)]
    assert (255, 0, 0) in colors and (0, 0, 255) in colors
