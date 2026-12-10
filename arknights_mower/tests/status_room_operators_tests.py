from types import SimpleNamespace
from unittest.mock import patch

import server


class _FakeThread:
    def is_alive(self):
        return True


def _make_op(name, current_room="", current_index=-1):
    return SimpleNamespace(
        name=name, current_room=current_room, current_index=current_index
    )


def test_status_room_operators_requires_valid_token(monkeypatch):
    monkeypatch.setattr(server.app, "token", "room-status-secret", raising=False)
    client = server.app.test_client()

    assert client.get("/status").status_code == 403
    assert client.get("/status", headers={"token": "wrong-token"}).status_code == 403


def test_status_returns_empty_room_operators_when_stopped(monkeypatch):
    monkeypatch.setattr(server.app, "token", "room-status-secret", raising=False)
    monkeypatch.setattr(server, "mower_thread", None)
    client = server.app.test_client()

    with patch.object(
        server, "load_state", side_effect=AssertionError("must not read db")
    ):
        response = client.get("/status", headers={"token": "room-status-secret"})

    assert response.status_code == 200
    assert response.json["status"] == "stopped"
    assert response.json["room_operators"] == {}


def test_status_returns_stationed_room_operators_ordered_by_index(monkeypatch):
    monkeypatch.setattr(server.app, "token", "room-status-secret", raising=False)
    monkeypatch.setattr(server, "mower_thread", _FakeThread())

    op_data = SimpleNamespace(
        plan={},
        plan_condition=[],
        backup_plans=[],
        facility_states={},
        operators={
            "龙舌兰": _make_op("龙舌兰", "room_1_1", 1),
            "但书": _make_op("但书", "room_1_1", 0),
            "Current": _make_op("Current", "room_1_1", 2),
            "Free": _make_op("Free", "dormitory_4", 0),
            "_": _make_op("_", "dormitory_4", 1),
            "重岳": _make_op("重岳", "dormitory_4", 2),
            "杜林": _make_op("杜林", "dormitory_4", 0),
            "空闲干员": _make_op("空闲干员", "", -1),
        },
    )
    fake_scheduler = SimpleNamespace(op_data=op_data, sleeping=True, tasks=[])
    fake_device_control = SimpleNamespace(
        status=lambda: SimpleNamespace(status="connected")
    )

    with patch.dict(
        "sys.modules",
        {
            "arknights_mower.__main__": SimpleNamespace(
                base_scheduler=fake_scheduler,
                device_control=fake_device_control,
                get_manual_pause=lambda: None,
            )
        },
    ):
        response = server.app.test_client().get(
            "/status", headers={"token": "room-status-secret"}
        )

    assert response.status_code == 200
    assert response.json["room_operators"] == {
        "room_1_1": ["但书", "龙舌兰"],
        "dormitory_4": ["杜林", "重岳"],
    }
