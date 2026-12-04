"""新版 10 次滚动连战选择器与理智药触发/回退离线回归。"""

from types import SimpleNamespace
from unittest.mock import MagicMock, call

import cv2
import numpy as np
import pytest

from arknights_mower.solvers import operation
from arknights_mower.utils import config
from arknights_mower.utils.recognize import Scene


def make_stage_frame(
    *,
    picker_open: bool = False,
    proxy_checked: bool = True,
    plus_offsets: tuple[int, ...] = (),
):
    img = np.zeros((1080, 1920, 3), dtype=np.uint8)
    gray = np.zeros((1080, 1920), dtype=np.uint8)
    if proxy_checked:
        gray[873:903, 1585:1614] = 155 if picker_open else 255
        if picker_open:
            # 模拟弹出滚轮时旧坐标 (907, 1600) 被半透明遮罩压暗到 81 的情况。
            gray[907, 1600] = 81
    else:
        gray[873:903, 1585:1614] = 27

    if picker_open:
        img[580:605, 1360:1383] = (255, 255, 255)
        img[580:605, 1607:1630] = (255, 255, 255)
        img[554:632, 1375:1620] = (10, 65, 95)

    for offset in plus_offsets:
        y0 = 558 - offset * operation.REPEAT_PICKER_STEP_Y
        y1 = 579 - offset * operation.REPEAT_PICKER_STEP_Y
        img[y0:y1, 1535:1558] = (0, 180, 240)

    return SimpleNamespace(img=img, gray=gray)


def make_solver(
    monkeypatch,
    *,
    ap_cost: int | None = 21,
    simulated_ap: int | None = 90,
    medicine_expire_days: int = 3,
    remaining_runs: int | None = None,
    sanity_threshold: int | None = None,
    use_sanity_potion: bool | None = None,
):
    conf = config.Conf()
    conf.medicine_expire_days = medicine_expire_days
    monkeypatch.setattr(operation.config, "conf", conf)

    solver = object.__new__(operation.OperationSolver)
    solver.stage_id = "DS-7"
    solver.ap_cost = ap_cost
    solver.simulated_current_ap = simulated_ap
    solver.remaining_runs = remaining_runs
    solver.sanity_threshold = sanity_threshold
    solver.use_sanity_potion = use_sanity_potion
    solver.before_single_battle = None
    solver.on_single_battle_settlement = None
    solver.on_single_battle_failure = None
    solver.waiting_scene = []
    solver.sanity_drain = False
    solver.annihilation_reward_full = False
    solver.annihilation_agency_locked = False
    solver.tap = MagicMock()
    solver.tap_element = MagicMock(return_value=True)
    solver.back = MagicMock()
    solver.sleep = MagicMock()
    solver.swipe_noinertia = MagicMock()
    solver.find = MagicMock(return_value=None)
    solver._finish_batch = MagicMock()
    solver._record_batch_drops = MagicMock()
    solver._mark_battle_started = MagicMock()
    solver._prepare_batch_state()
    return solver


def test_picker_open_and_dimmed_proxy_checkbox_detection(monkeypatch):
    solver = make_solver(monkeypatch)

    solver.recog = make_stage_frame(picker_open=False, proxy_checked=False)
    assert not solver._is_repeat_picker_open()
    assert not solver._is_proxy_command_enabled()

    solver.recog = make_stage_frame(picker_open=False, proxy_checked=True)
    assert not solver._is_repeat_picker_open()
    assert solver._is_proxy_command_enabled()

    solver.recog = make_stage_frame(
        picker_open=True, proxy_checked=True, plus_offsets=(0, -1, -2)
    )
    assert solver._is_repeat_picker_open()
    assert solver._is_proxy_command_enabled()
    assert solver._picker_row_has_plus(0)
    assert solver._picker_row_has_plus(-1)
    assert not solver._picker_row_has_plus(1)


def test_read_stage_ap_parses_current_and_max(monkeypatch):
    solver = make_solver(monkeypatch)
    solver.recog = make_stage_frame()
    monkeypatch.setattr(
        operation.rapidocr,
        "engine",
        MagicMock(return_value=([[None, "90/210", 0.99]], None)),
    )
    assert solver._read_stage_ap() == (90, 210)


def test_prepare_batch_state_allows_up_to_10_repeats(monkeypatch):
    solver = make_solver(
        monkeypatch, simulated_ap=300, ap_cost=21, medicine_expire_days=0
    )
    assert solver.desired_repeat_times == 10

    solver.remaining_runs = 8
    solver._prepare_batch_state()
    assert solver.desired_repeat_times == 8

    # 允许吃药且未达到上限时，即使当前 90 理智不够 10 连，目标次数仍保留 10 以尝试触发吃药。
    solver = make_solver(
        monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=3
    )
    assert solver.desired_repeat_times == 10


def test_scroll_direction_and_step_clamp(monkeypatch):
    solver = make_solver(monkeypatch)
    solver._scroll_repeat_picker(1, 10)
    start, movement = solver.swipe_noinertia.call_args.args
    assert start == (1450, 420)
    assert movement == (0, 4 * operation.REPEAT_PICKER_STEP_Y)
    assert solver.swipe_noinertia.call_args.kwargs == {"interval": 0.5}

    solver.swipe_noinertia.reset_mock()
    solver._scroll_repeat_picker(10, 4)
    start, movement = solver.swipe_noinertia.call_args.args
    assert start == (1450, 760)
    assert movement == (0, -4 * operation.REPEAT_PICKER_STEP_Y)
    assert solver.swipe_noinertia.call_args.kwargs == {"interval": 0.5}


def test_picker_open_detects_outward_bounced_triangles(monkeypatch):
    solver = make_solver(monkeypatch)
    img = np.zeros((1080, 1920, 3), dtype=np.uint8)
    gray = np.full((1080, 1920), 155, dtype=np.uint8)
    img[580:605, 1320:1343] = (255, 255, 255)
    img[580:605, 1647:1670] = (255, 255, 255)
    img[554:632, 1375:1620] = (10, 65, 95)
    solver.recog = SimpleNamespace(img=img, gray=gray)
    assert solver._is_repeat_picker_open()


def test_picker_open_detects_dimmed_scroll_animation_bar(monkeypatch):
    solver = make_solver(monkeypatch)
    img = np.zeros((1080, 1920, 3), dtype=np.uint8)
    gray = np.full((1080, 1920), 155, dtype=np.uint8)
    img[580:605, 1320:1343] = (255, 255, 255)
    img[580:605, 1647:1670] = (255, 255, 255)
    img[554:632, 1375:1620] = (2, 32, 45)  # HSV V=45 < 50
    solver.recog = SimpleNamespace(img=img, gray=gray)
    assert solver._is_repeat_picker_open()


def _drive_operator_before(
    solver,
    monkeypatch,
    *,
    current_ap: int,
    max_ap: int = 210,
    picker_values: list[tuple[int, tuple[int, ...]]],
):
    """驱动一次完整的 OPERATOR_BEFORE 选连战流程并返回最后一次动作。"""
    monkeypatch.setattr(
        operation.rapidocr,
        "engine",
        MagicMock(return_value=([[None, f"{current_ap}/{max_ap}", 0.99]], None)),
    )
    solver.scene = MagicMock(return_value=Scene.OPERATOR_BEFORE)
    # 先是关闭状态点按钮展开滚轮，再按 picker_values 依次滑动，最后关闭点开始行动。
    solver.recog = make_stage_frame(picker_open=False, proxy_checked=True)
    solver.number = MagicMock(return_value=1)
    assert solver.transition() is None
    solver.tap.assert_called_with(operation.REPEAT_BUTTON_POS, interval=0.5)

    for val, plus_offsets in picker_values:
        solver.recog = make_stage_frame(
            picker_open=True, proxy_checked=True, plus_offsets=plus_offsets
        )
        solver.number = MagicMock(return_value=val)
        res = solver.transition()
        if res is True:
            return True

    solver.recog = make_stage_frame(picker_open=False, proxy_checked=True)
    solver.number = MagicMock(return_value=picker_values[-1][0])
    solver.tap_element.reset_mock()
    return solver.transition()


def test_below_cap_eats_one_potion_then_rolls_back_to_post_potion_no_plus(monkeypatch):
    # 场景 A：90/210 不够 10 连，允许吃临期药 -> 选 10+ 触发吃 1 个药 -> 变成 190/210 退回选 9 次。
    solver = make_solver(monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=3)
    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=90,
        picker_values=[(1, ()), (10, (0, -1, -2))],
    )
    assert solver.waiting_potion_trigger
    assert solver.current_batch_repeat_count == 10
    solver.tap_element.assert_called_once_with("ope_start", interval=2)

    # 弹出理智药恢复界面（构造满足 >3000 红色像素的临期药区域）。
    solver.scene = MagicMock(return_value=Scene.OPERATOR_RECOVER_POTION)
    potion_img = np.zeros((1080, 1920, 3), dtype=np.uint8)
    potion_img[515:560, 1015:1170] = (200, 0, 53)  # HSV H≈172, S=255, V=200
    solver.recog = SimpleNamespace(img=potion_img, gray=np.zeros((1080, 1920), dtype=np.uint8))
    solver.tap.reset_mock()
    assert solver.transition() is None
    solver.tap.assert_has_calls(
        [
            call((1742, 601), interval=0.3),
            call((1084, 409), interval=0.3),
            call((1635, 865), interval=2.5),
        ]
    )
    assert solver.tap.call_count == 3
    assert solver.potion_eaten_this_batch

    # 吃药后变成 190/210，仍不够 10 连（需 210），回到 OPERATOR_BEFORE 后不带蓝 + 回退到 9 次。
    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=190,
        picker_values=[(10, (0,)), (9, (1,))],
    )
    assert not solver.waiting_potion_trigger
    assert solver.current_batch_repeat_count == 9
    assert solver.simulated_current_ap == 190
    solver.tap_element.assert_called_once_with("ope_start", interval=2)


def test_potion_entering_select_directly_clears_stale_simulated_ap(monkeypatch):
    # 场景 B：吃药后足够 10 连直接进入编队，不再用吃药前理智错误扣减。
    solver = make_solver(monkeypatch, simulated_ap=150, ap_cost=21, medicine_expire_days=3)
    solver.waiting_potion_trigger = True
    solver.current_batch_repeat_count = 10
    solver.potion_eaten_this_batch = True
    solver.ap_reobserved_after_potion = False

    def fake_batch(self):
        solver.current_batch_success = True
        solver.current_batch_repeat_count = 10
        solver.current_batch_duration_seconds = 30.0
        solver.current_batch_started_at = None
        solver.current_batch_finished_at = None

    solver._inventory_limit_reached = MagicMock(return_value=False)
    solver._should_stop_for_deadline = MagicMock(return_value=False)
    monkeypatch.setattr(operation.SceneGraphSolver, "run", fake_batch)

    orig_prepare = solver._prepare_batch_state

    def prepare_then_eat():
        orig_prepare()
        solver.potion_eaten_this_batch = True
        solver.ap_reobserved_after_potion = False

    solver._prepare_batch_state = prepare_then_eat
    # 第一轮吃药后直接完成 10 次并停下（设 target_total_runs=10）。
    result = solver.run(
        stage_id="DS-7",
        target_total_runs=10,
        simulated_current_ap=150,
        ap_cost=21,
        stage_duration_seconds=30,
    )
    assert result["executed_runs"] == 10
    assert result["simulated_current_ap"] is None


def test_rejected_potion_falls_back_to_existing_sanity_without_plus(monkeypatch):
    # 场景 C：90/210 选 10+ 触发弹窗，但没有临期药（红像素不足）-> back() 回退到 4 次开打。
    solver = make_solver(monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=3)
    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=90,
        picker_values=[(1, ()), (10, (0, -1, -2))],
    )
    assert solver.waiting_potion_trigger

    solver.scene = MagicMock(return_value=Scene.OPERATOR_RECOVER_POTION)
    solver.recog = SimpleNamespace(
        img=np.zeros((1080, 1920, 3), dtype=np.uint8),
        gray=np.zeros((1080, 1920), dtype=np.uint8),
    )
    solver.tap.reset_mock()
    assert solver.transition() is None
    solver.tap.assert_not_called()
    solver.back.assert_called_once()
    assert solver.potion_rejected
    assert not solver.sanity_drain

    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=90,
        picker_values=[(10, (0,)), (6, (0,)), (4, (1,))],
    )
    assert solver.current_batch_repeat_count == 4
    solver.tap_element.assert_called_once_with("ope_start", interval=2)


def test_originite_fallback_uses_existing_sanity_when_no_potions_exist(monkeypatch):
    # 场景 D：选 10+ 后直接弹出源石恢复界面（无任何药可用）-> back() 回退到 4 次开打，不吃源石。
    solver = make_solver(monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=3)
    solver.observed_current_ap = 90
    solver.waiting_potion_trigger = True
    solver.scene = MagicMock(return_value=Scene.OPERATOR_RECOVER_ORIGINITE)

    assert solver.transition() is None
    solver.back.assert_called_once()
    assert solver.potion_rejected
    assert not solver.sanity_drain

    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=90,
        picker_values=[(10, (0,)), (6, (0,)), (4, (1,))],
    )
    assert solver.current_batch_repeat_count == 4


def test_at_sanity_cap_skips_potion_and_uses_existing_sanity(monkeypatch):
    # 场景 E：已达理智上限 210/210，36 理智关卡 -> 不触发吃药，直接选 5 次开打。
    solver = make_solver(
        monkeypatch, simulated_ap=210, ap_cost=36, medicine_expire_days=3
    )
    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=210,
        picker_values=[(1, ()), (5, (1,))],
    )
    assert not solver.waiting_potion_trigger
    assert solver.current_batch_repeat_count == 5
    solver.tap_element.assert_called_once_with("ope_start", interval=2)


def test_potion_disallowed_never_triggers_plus_option(monkeypatch):
    # 场景 F：不允许吃药时，90/210 只选不带蓝 + 的 4 次。
    solver = make_solver(monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=0)
    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=90,
        picker_values=[(1, ()), (4, (1,))],
    )
    assert not solver.waiting_potion_trigger
    assert solver.current_batch_repeat_count == 4


def test_visual_only_no_plus_fallback_without_ap_cost(monkeypatch):
    # 场景 G：未知关卡消耗与 OCR 理智时，纯靠蓝 + 位置找到不带蓝 + 的最高次数；连 1 次也带蓝 + 则停止。
    solver = make_solver(
        monkeypatch, ap_cost=None, simulated_ap=None, medicine_expire_days=0
    )
    monkeypatch.setattr(operation.rapidocr, "engine", None)
    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=90,
        picker_values=[(10, (0,)), (9, (0,)), (8, (1,))],
    )
    assert solver.current_batch_repeat_count == 8

    solver2 = make_solver(
        monkeypatch, ap_cost=None, simulated_ap=None, medicine_expire_days=0
    )
    stopped = _drive_operator_before(
        solver2,
        monkeypatch,
        current_ap=5,
        picker_values=[(1, (0,))],
    )
    assert stopped is True
    assert solver2.sanity_drain


def test_rejected_potion_falls_back_even_without_waiting_flag_when_ap_remains(
    monkeypatch,
):
    solver = make_solver(monkeypatch, simulated_ap=78, ap_cost=21, medicine_expire_days=3)
    solver.observed_current_ap = 78
    solver.waiting_potion_trigger = False
    solver.scene = MagicMock(return_value=Scene.OPERATOR_RECOVER_POTION)
    solver.recog = SimpleNamespace(
        img=np.zeros((1080, 1920, 3), dtype=np.uint8),
        gray=np.zeros((1080, 1920), dtype=np.uint8),
    )

    assert solver.transition() is None
    solver.back.assert_called_once()
    assert solver.repeat_mode == "no_plus"
    assert not solver.sanity_drain

    _drive_operator_before(
        solver,
        monkeypatch,
        current_ap=78,
        picker_values=[(5, (0,)), (3, (1,))],
    )
    assert solver.current_batch_repeat_count == 3
    solver.tap_element.assert_called_once_with("ope_start", interval=2)


def test_potion_confirm_ignores_lingering_dialog_frames_then_backs_out(monkeypatch):
    solver = make_solver(
        monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=3, use_sanity_potion=True
    )
    solver.scene = MagicMock(return_value=Scene.OPERATOR_RECOVER_POTION)
    solver.recog = SimpleNamespace(
        img=np.zeros((1080, 1920, 3), dtype=np.uint8),
        gray=np.zeros((1080, 1920), dtype=np.uint8),
    )

    assert solver.transition() is None
    assert solver.tap.call_count == 3
    assert solver.potion_eaten_this_batch

    solver.tap.reset_mock()
    # 弹窗关闭动画残留第 1、2 帧：仅等待，不重复点确认。
    assert solver.transition() is None
    assert solver.transition() is None
    solver.tap.assert_not_called()
    assert solver.sleep.call_count == 2
    solver.sleep.assert_called_with(1)
    solver.back.assert_not_called()

    # 连续第 3 帧仍停留在恢复理智弹窗：返回上一层，仍不重复点确认。
    assert solver.transition() is None
    solver.tap.assert_not_called()
    solver.back.assert_called_once()


def test_repeat_picker_waits_for_delayed_open_animation_before_falling_back(
    monkeypatch,
):
    solver = make_solver(
        monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=0
    )
    monkeypatch.setattr(
        operation.rapidocr,
        "engine",
        MagicMock(return_value=([[None, "90/210", 0.99]], None)),
    )
    solver.scene = MagicMock(return_value=Scene.OPERATOR_BEFORE)
    solver.recog = make_stage_frame(picker_open=False, proxy_checked=True)
    solver.number = MagicMock(return_value=1)

    assert solver.transition() is None
    solver.tap.assert_called_once_with(operation.REPEAT_BUTTON_POS, interval=0.5)

    for _ in range(2):
        assert solver.transition() is None
        solver.tap_element.assert_not_called()
    assert solver.sleep.call_count == 2
    solver.sleep.assert_called_with(0.5)
    assert solver.auto_repeat

    for val, plus_offsets in [(1, ()), (4, (1,))]:
        solver.recog = make_stage_frame(
            picker_open=True, proxy_checked=True, plus_offsets=plus_offsets
        )
        solver.number = MagicMock(return_value=val)
        assert solver.transition() is None

    solver.recog = make_stage_frame(picker_open=False, proxy_checked=True)
    solver.number = MagicMock(return_value=4)
    solver.tap_element.reset_mock()
    assert solver.transition() is None
    assert solver.current_batch_repeat_count == 4
    solver.tap_element.assert_called_once_with("ope_start", interval=2)


def test_repeat_picker_falls_back_to_single_run_after_wait_limit(monkeypatch):
    solver = make_solver(
        monkeypatch, simulated_ap=90, ap_cost=21, medicine_expire_days=0
    )
    monkeypatch.setattr(
        operation.rapidocr,
        "engine",
        MagicMock(return_value=([[None, "90/210", 0.99]], None)),
    )
    solver.scene = MagicMock(return_value=Scene.OPERATOR_BEFORE)
    solver.recog = make_stage_frame(picker_open=False, proxy_checked=True)
    solver.number = MagicMock(return_value=1)

    assert solver.transition() is None
    for _ in range(2):
        assert solver.transition() is None
    assert solver.sleep.call_count == 2
    solver.tap_element.assert_not_called()

    solver.tap_element.reset_mock()
    assert solver.transition() is None
    assert solver.current_batch_repeat_count == 1
    assert not solver.auto_repeat
    solver.tap_element.assert_called_once_with("ope_start", interval=2)


def test_unlimited_target_continues_while_remaining_ap_can_afford_stage(monkeypatch):
    solver = make_solver(
        monkeypatch, simulated_ap=95, ap_cost=21, medicine_expire_days=0
    )
    solver._inventory_limit_reached = MagicMock(return_value=False)
    solver._should_stop_for_deadline = MagicMock(return_value=False)
    desired_history = []

    def fake_batch(self):
        desired_history.append(solver.desired_repeat_times)
        solver.current_batch_success = True
        solver.current_batch_repeat_count = (
            1 if len(desired_history) == 1 else solver.desired_repeat_times
        )
        solver.current_batch_duration_seconds = 30.0
        solver.current_batch_started_at = None
        solver.current_batch_finished_at = None

    monkeypatch.setattr(operation.SceneGraphSolver, "run", fake_batch)

    result = solver.run(
        stage_id="DS-7",
        target_total_runs=None,
        simulated_current_ap=95,
        ap_cost=21,
        stage_duration_seconds=30,
    )
    assert desired_history == [4, 3]
    assert result["executed_runs"] == 4
    assert result["simulated_current_ap"] == 11

    desired_history.clear()
    result_unknown_ap = solver.run(
        stage_id="DS-7",
        target_total_runs=None,
        simulated_current_ap=None,
        ap_cost=21,
        stage_duration_seconds=30,
    )
    assert desired_history == [10]
    assert result_unknown_ap["executed_runs"] == 1
