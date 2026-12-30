"""Check the editor API guards and options updates using stub HA connections."""
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from homeassistant.exceptions import Unauthorized
from custom_components.divoom_pixoo.editor import ws_list, ws_save
from custom_components.divoom_pixoo.editor_model import revision

OPTIONS = {"ip_address": "example.invalid", "scan_interval": 15,
           "pages_data": [{"page_type": "clock", "id": 1}], "other": "preserved"}


def fixture(admin=True, domain="divoom_pixoo"):
    entry = SimpleNamespace(entry_id="entry", domain=domain, disabled_by=None,
                            title="Test", options=dict(OPTIONS))
    hass = Mock()
    hass.config_entries.async_get_entry.return_value = entry
    hass.config_entries.async_entries.return_value = [entry]
    connection = Mock()
    connection.user.is_admin = admin
    return hass, connection, entry


def request(rev=None, pages=None):
    return {"id": 1, "entry_id": "entry", "revision": rev if rev is not None else revision(OPTIONS),
            "pages": pages if pages is not None else [{"page_type": "clock", "id": 182}]}


def test_list_does_not_expose_connection_details():
    hass, connection, entry = fixture()
    ws_list(hass, connection, {"id": 1})
    item = connection.send_result.call_args.args[1][0]
    assert "ip_address" not in item
    assert item["pages"] == OPTIONS["pages_data"]


def test_save_preserves_other_settings():
    hass, connection, entry = fixture()
    ws_save(hass, connection, request())
    hass.config_entries.async_update_entry.assert_called_once_with(
        entry, options={**OPTIONS, "pages_data": request()["pages"]})
    connection.send_result.assert_called_once()


def test_conflict_is_refused():
    hass, connection, _ = fixture()
    ws_save(hass, connection, request(rev="stale"))
    connection.send_error.assert_called_once()
    assert connection.send_error.call_args.args[1] == "conflict"
    hass.config_entries.async_update_entry.assert_not_called()


def test_wrong_integration_is_refused():
    hass, connection, _ = fixture(domain="other")
    ws_save(hass, connection, request())
    assert connection.send_error.call_args.args[1] == "not_found"
    hass.config_entries.async_update_entry.assert_not_called()


def test_non_admin_cannot_save_or_list():
    hass, connection, _ = fixture(admin=False)
    with pytest.raises(Unauthorized):
        ws_save(hass, connection, request())
    with pytest.raises(Unauthorized):
        ws_list(hass, connection, {"id": 1})
    hass.config_entries.async_update_entry.assert_not_called()
