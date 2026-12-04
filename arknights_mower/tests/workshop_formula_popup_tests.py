"""Formula-page material detail popup detection and crafting recovery."""

from pathlib import Path
from unittest.mock import MagicMock

import cv2
import pytest

from arknights_mower.tests.workshop_limits_tests import game as game
from arknights_mower.tests.workshop_limits_tests import inventory as inventory
from arknights_mower.utils import config
from arknights_mower.utils.config.conf import RIICPart, WorkShopItem
from arknights_mower.utils.workshop_ui import (
    DISMISS_FORMULA_POPUP,
    has_formula_item_popup,
    scale_point,
)

FIXTURES = Path(__file__).parent / "fixtures" / "workshop"


def _modal_image(base_image, *, color=(240, 240, 240)):
    image = base_image.copy()
    if image.ndim == 2:
        value = int(sum(color) / len(color))
        image[209:771, 576:1436] = value
    else:
        image[209:771, 576:1436] = color
    return image


def test_has_formula_item_popup_distinguishes_modal_from_normal_and_colored():
    formula_rgb = cv2.cvtColor(
        cv2.imread(str(FIXTURES / "deer_formula_transition_20261103.jpg")),
        cv2.COLOR_BGR2RGB,
    )
    formula_gray = cv2.cvtColor(formula_rgb, cv2.COLOR_RGB2GRAY)
    dashboard_rgb = cv2.cvtColor(
        cv2.imread(str(FIXTURES / "deer_dashboard_20261103.jpg")),
        cv2.COLOR_BGR2RGB,
    )
    dashboard_gray = cv2.cvtColor(dashboard_rgb, cv2.COLOR_RGB2GRAY)

    assert has_formula_item_popup(None) is False
    assert has_formula_item_popup("not-an-image") is False
    assert has_formula_item_popup(formula_rgb) is False
    assert has_formula_item_popup(formula_gray) is False
    assert has_formula_item_popup(dashboard_rgb) is False
    assert has_formula_item_popup(dashboard_gray) is False
    assert (
        has_formula_item_popup(_modal_image(formula_rgb, color=(255, 220, 40))) is False
    )

    assert has_formula_item_popup(_modal_image(formula_rgb)) is True
    assert has_formula_item_popup(_modal_image(formula_gray)) is True


def _setup_single_craft(game, inventory, target="切削原液"):
    solver, state, base = game
    config.conf.workshop_settings = [
        RIICPart.WorkShopSetting(
            operator="蜜莓",
            source="manual",
            items=[
                WorkShopItem(
                    item_names=[target], children_lower_limit=0, self_upper_limit=4
                )
            ],
        )
    ]
    inventory.save_inventory_counts(
        {"切削原液": 3, "化合切削液": 158, "晶体元件": 50, "RMA70-12": 80}
    )
    solver.op_data.operators["蜜莓"].mood = 24
    formula_rgb = cv2.cvtColor(
        cv2.imread(str(FIXTURES / "deer_formula_transition_20261103.jpg")),
        cv2.COLOR_BGR2RGB,
    )
    popup_rgb = _modal_image(formula_rgb)
    solver.recog.img = formula_rgb
    solver.recog.gray = cv2.cvtColor(formula_rgb, cv2.COLOR_RGB2GRAY)
    return solver, state, base, formula_rgb, popup_rgb


def test_long_press_popup_is_dismissed_by_tapping_blank_area_and_recovers(
    game, inventory
):
    solver, state, base, formula_rgb, popup_rgb = _setup_single_craft(game, inventory)
    original_tap = solver.tap
    dismiss_point = scale_point(solver.recog, DISMISS_FORMULA_POPUP)
    recipe_point = (15.0, 15.0)
    taps = []
    state.popup_open = False
    state.recipe_taps = 0

    def tap(pos, **kwargs):
        taps.append(pos)
        if pos == recipe_point:
            state.recipe_taps += 1
            if state.recipe_taps == 1:
                # Simulate long press opening the material detail modal instead of selecting.
                state.popup_open = True
                solver.recog.img = popup_rgb
                solver.recog.gray = cv2.cvtColor(popup_rgb, cv2.COLOR_RGB2GRAY)
                return
        elif pos == dismiss_point:
            state.popup_open = False
            solver.recog.img = formula_rgb
            solver.recog.gray = cv2.cvtColor(formula_rgb, cv2.COLOR_RGB2GRAY)
            return
        original_tap(pos, **kwargs)

    back_calls = 0

    def back():
        nonlocal back_calls
        back_calls += 1
        if not state.popup_open:
            state.scene = base.Scene.FACTORY_DASHBOARD

    solver.tap = tap
    solver.back = back

    solver.generate_product("蜜莓")

    base.save_exception.assert_not_called()
    assert state.crafts == [("切削原液", 1)]
    # Only the normal exit self.back() after crafting completes.
    assert back_calls == 1
    assert dismiss_point in taps
    assert state.recipe_taps == 2


@pytest.mark.parametrize("delayed_frames", [1, 2])
def test_formula_selection_handles_delayed_transition_and_dropped_tap(
    game, inventory, delayed_frames
):
    solver, state, base, formula_rgb, _ = _setup_single_craft(game, inventory)
    original_tap = solver.tap
    dismiss_point = scale_point(solver.recog, DISMISS_FORMULA_POPUP)
    recipe_point = (15.0, 15.0)
    taps = []
    state.pending_waits = 0
    state.recipe_taps = 0

    def tap(pos, **kwargs):
        taps.append(pos)
        if pos == recipe_point:
            state.recipe_taps += 1
            if state.recipe_taps == 1:
                state.pending_waits = delayed_frames
                return
        elif pos == dismiss_point:
            return
        original_tap(pos, **kwargs)

    def update():
        if state.pending_waits > 0:
            state.pending_waits -= 1
            if state.pending_waits == 0 and delayed_frames == 1:
                state.selected, state.count = "切削原液", 1
                state.scene = base.Scene.FACTORY_DASHBOARD

    solver.tap = tap
    solver.recog.update.side_effect = update

    solver.generate_product("蜜莓")

    base.save_exception.assert_not_called()
    assert state.crafts == [("切削原液", 1)]
    if delayed_frames == 1:
        assert state.recipe_taps == 1
        assert dismiss_point not in taps
    else:
        assert state.recipe_taps == 2
        assert dismiss_point in taps


def test_find_workshop_recipe_dismisses_popup_after_scroll(game, inventory):
    solver, _, _, formula_rgb, popup_rgb = _setup_single_craft(game, inventory)
    dismiss_point = scale_point(solver.recog, DISMISS_FORMULA_POPUP)
    box = ((10, 10), (20, 20))
    taps = []
    item_list_calls = 0

    def tap(pos, **kwargs):
        taps.append(pos)
        if pos == dismiss_point:
            solver.recog.img = formula_rgb
            solver.recog.gray = cv2.cvtColor(formula_rgb, cv2.COLOR_RGB2GRAY)

    def swipe(*args, **kwargs):
        solver.recog.img = popup_rgb
        solver.recog.gray = cv2.cvtColor(popup_rgb, cv2.COLOR_RGB2GRAY)

    def read_items():
        nonlocal item_list_calls
        assert not solver._formula_item_popup_open()
        item_list_calls += 1
        if item_list_calls == 1:
            return [("其他材料", box, True)]
        return [("切削原液", box, True)]

    solver.tap = tap
    solver.swipe_noinertia = swipe
    solver.item_list = read_items

    selected = solver._find_workshop_recipe(
        "精英材料",
        ["切削原液"],
        ranked=False,
        reject=MagicMock(),
        can_scan=lambda: True,
    )

    assert selected == ("切削原液", box)
    assert taps == [dismiss_point]
    assert item_list_calls == 2


def test_starting_on_formula_page_falls_back_to_dismiss_tap_when_back_is_ignored(
    game, inventory
):
    solver, state, base, formula_rgb, _ = _setup_single_craft(game, inventory)
    state.scene = base.Scene.FACTORY_FORMULA
    original_tap = solver.tap
    dismiss_point = scale_point(solver.recog, DISMISS_FORMULA_POPUP)
    taps = []
    back_calls = 0
    modal_blocking_back = True

    def tap(pos, **kwargs):
        nonlocal modal_blocking_back
        taps.append(pos)
        if pos == dismiss_point:
            modal_blocking_back = False
            return
        original_tap(pos, **kwargs)

    def back():
        nonlocal back_calls
        back_calls += 1
        if not modal_blocking_back:
            state.scene = base.Scene.FACTORY_DASHBOARD

    solver.tap = tap
    solver.back = back

    solver.generate_product("蜜莓")

    base.save_exception.assert_not_called()
    assert state.crafts == [("切削原液", 1)]
    # Two recovery backs (first ignored, second succeeds after dismiss tap) + exit back.
    assert back_calls == 3
    assert dismiss_point in taps
