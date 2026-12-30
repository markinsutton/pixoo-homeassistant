"""Regression tests for platform setup and dynamic page recovery.

These tests mock Home Assistant and the physical display; they do not require a Pixoo.
"""
from datetime import timedelta
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, Mock, call, patch

from custom_components.divoom_pixoo import sensor


class TestPixooSensorRecovery(IsolatedAsyncioTestCase):
    async def test_services_registered_before_adding_entity(self):
        pixoo = Mock()
        entry = SimpleNamespace(entry_id="test")
        hass = SimpleNamespace(data={sensor.DOMAIN: {"test": {"pixoo": pixoo}}})
        platform = Mock()
        entity = Mock()
        tracker = Mock()
        tracker.attach_mock(platform.async_register_entity_service, "register")
        tracker.attach_mock(tracker.add, "add")

        with patch.object(sensor.entity_platform, "async_get_current_platform",
                          return_value=platform), patch.object(
                              sensor, "Pixoo64", return_value=entity):
            await sensor.async_setup_entry(hass, entry, tracker.add)

        self.assertEqual(
            [c.args[0] for c in platform.async_register_entity_service.call_args_list],
            ["play_buzzer", "show_message", "restart", "update_page"],
        )
        self.assertEqual([c[0] for c in tracker.mock_calls],
                         ["register", "register", "register", "register", "add"])
        tracker.add.assert_called_once_with([entity], True)

    async def test_entity_added_without_platform_context(self):
        entry = SimpleNamespace(entry_id="test")
        hass = SimpleNamespace(data={sensor.DOMAIN: {"test": {}}})
        entity = SimpleNamespace(hass=hass, _config_entry=entry,
                                 _async_next_page=AsyncMock())

        with patch.object(sensor.entity_platform, "async_get_current_platform",
                          side_effect=RuntimeError("No current platform")) as lookup:
            await sensor.Pixoo64.async_added_to_hass(entity)

        lookup.assert_not_called()
        self.assertIs(hass.data[sensor.DOMAIN]["test"]["sensor"], entity)
        entity._async_next_page.assert_awaited_once()

    async def test_all_disabled_pages_retry_and_resume(self):
        entry = SimpleNamespace(entry_id="test")
        hass = SimpleNamespace(
            data={sensor.DOMAIN: {"test": {"available": True}}},
            async_add_executor_job=AsyncMock(),
        )
        pages = [{"page_type": "clock", "id": 1, "enabled": False},
                 {"page_type": "clock", "id": 2, "enabled": False}]
        entity = SimpleNamespace(
            hass=hass, _config_entry=entry, _pages=pages,
            _pixoo=SimpleNamespace(address="test"),
            _scan_interval=timedelta(seconds=30), _current_page_index=-1,
            async_schedule_next_page=AsyncMock(),
            schedule_update_ha_state=Mock(), _render_page=Mock(),
        )

        def fake_template(value, hass):
            return SimpleNamespace(async_render=lambda: value)

        with patch.object(sensor, "Template", side_effect=fake_template):
            await sensor.Pixoo64._async_next_page(entity)
            entity.async_schedule_next_page.assert_awaited_once_with(30)
            hass.async_add_executor_job.assert_not_awaited()

            pages[1]["enabled"] = True
            await sensor.Pixoo64._async_next_page(entity)

        self.assertEqual(entity.async_schedule_next_page.await_args_list,
                         [call(30), call(30)])
        hass.async_add_executor_job.assert_awaited_once_with(entity._render_page, pages[1])
        self.assertEqual(entity._current_page_index, 1)
        entity.schedule_update_ha_state.assert_called_once()

    async def test_fractional_and_invalid_durations(self):
        for configured, expected in (
            ("12.5", 12.5), ("30.0", 30), ("bad", 30),
            ("0", 30), ("-1", 30), ("nan", 30), ("inf", 30),
        ):
            with self.subTest(duration=configured):
                hass = SimpleNamespace(
                    data={sensor.DOMAIN: {"test": {"available": True}}},
                    async_add_executor_job=AsyncMock(),
                )
                page = {"page_type": "clock", "id": 1, "duration": configured}
                entity = SimpleNamespace(
                    hass=hass, _config_entry=SimpleNamespace(entry_id="test"),
                    _pages=[page], _pixoo=SimpleNamespace(address="test"),
                    _scan_interval=timedelta(seconds=30), _current_page_index=-1,
                    async_schedule_next_page=AsyncMock(),
                    schedule_update_ha_state=Mock(), _render_page=Mock(),
                )

                def fake_template(value, hass):
                    return SimpleNamespace(async_render=lambda: value)

                with patch.object(sensor, "Template", side_effect=fake_template):
                    await sensor.Pixoo64._async_next_page(entity)

                entity.async_schedule_next_page.assert_awaited_once_with(expected)
                hass.async_add_executor_job.assert_awaited_once_with(entity._render_page, page)
