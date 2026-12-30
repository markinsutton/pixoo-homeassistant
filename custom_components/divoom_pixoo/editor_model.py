"""Validation and optimistic concurrency for the graphical page editor."""
import hashlib
import json

MAX_PAGES = 64
MAX_COMPONENTS = 100
MAX_BYTES = 512 * 1024


def revision(options):
    """Detect changes from another editor or the integration's options flow."""
    raw = json.dumps(dict(options), sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def _integer(value, low, high):
    return type(value) is int and low <= value <= high


def _pair(value, low, high):
    return isinstance(value, list) and len(value) == 2 and all(
        _integer(n, low, high) for n in value
    )


def _color(value):
    return isinstance(value, list) and len(value) == 3 and all(
        _integer(n, 0, 255) for n in value
    )


def validate_pages(pages, previous):
    """Validate new graphic content; preserve existing advanced YAML as-is."""
    if not isinstance(pages, list) or len(pages) > MAX_PAGES:
        raise ValueError("A maximum of 64 pages is supported by the editor.")
    if len(json.dumps(pages, ensure_ascii=False).encode()) > MAX_BYTES:
        raise ValueError("The page configuration exceeds 512 KiB.")
    previous = previous if isinstance(previous, list) else []
    old_components = [
        component
        for page in previous if isinstance(page, dict)
        for component in (page.get("components") or [])
        if isinstance(component, dict)
    ]
    for page in pages:
        if not isinstance(page, dict):
            raise ValueError("Every page must be an object.")
        if page in previous:
            continue
        kind = str(page.get("page_type", "")).lower()
        if kind not in ("components", "custom", "clock"):
            raise ValueError("Advanced page types can be preserved, reordered or removed, not edited.")
        duration = page.get("duration")
        if duration is not None and not (
            _integer(duration, 1, 9999)
            or isinstance(duration, str) and duration.strip().startswith("{{")
        ):
            raise ValueError("Duration must be 1–9999 seconds or a template.")
        enabled = page.get("enabled", True)
        if type(enabled) is not bool and not isinstance(enabled, str):
            raise ValueError("Enabled must be a Boolean or template.")
        if kind == "clock":
            clock_id = page.get("id")
            if not (_integer(clock_id, 0, 999999999) or isinstance(clock_id, str)):
                raise ValueError("Clock ID must be a non-negative number or template.")
            continue
        components = page.get("components")
        if not isinstance(components, list) or len(components) > MAX_COMPONENTS:
            raise ValueError("A graphic page supports up to 100 components.")
        for component in components:
            if not isinstance(component, dict):
                raise ValueError("Every component must be an object.")
            if component in old_components:
                continue
            if not _pair(component.get("position"), 0, 63):
                raise ValueError("Component positions must be within the 64×64 display.")
            if not _color(component.get("color")):
                raise ValueError("Select a valid RGB colour.")
            if component.get("type") == "text":
                if not isinstance(component.get("content"), str) or len(component["content"]) > 1024:
                    raise ValueError("Text must contain at most 1024 characters.")
                if not isinstance(component.get("font", ""), str):
                    raise ValueError("Font name must be text.")
            elif component.get("type") == "rectangle":
                size = component.get("size")
                pos = component["position"]
                if not _pair(size, 1, 64) or any(pos[i] + size[i] > 64 for i in range(2)):
                    raise ValueError("The rectangle must fit within the display.")
                if type(component.get("filled", True)) is not bool:
                    raise ValueError("Rectangle fill must be a Boolean.")
            else:
                raise ValueError("Only text and rectangle components can be added or edited.")
