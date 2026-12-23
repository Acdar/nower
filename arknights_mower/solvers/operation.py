import re
from collections.abc import Callable
from datetime import datetime
from time import monotonic
from typing import Optional

import cv2
import numpy as np

from arknights_mower.models import secret_front
from arknights_mower.solvers.local_operation import (
    DEFAULT_STAGE_DURATION_SECONDS,
    MAX_AP,
    compute_next_threshold_time,
)
from arknights_mower.solvers.record import (
    EVENT_RERUN_PROXY_LOCKED,
    apply_workshop_inventory,
    battle_inventory_active,
    get_inventory_counts,
    get_stage_operation_duration,
    record_operation_batch,
)
from arknights_mower.utils import config, rapidocr
from arknights_mower.utils import typealias as tp
from arknights_mower.utils.csleep import MowerExit
from arknights_mower.utils.datetime import is_game_date
from arknights_mower.utils.device.recovery import DeviceRecoveryError
from arknights_mower.utils.graph import SceneGraphSolver
from arknights_mower.utils.image import cropimg, thres2
from arknights_mower.utils.log import logger
from arknights_mower.utils.maa_stage_inventory import (
    load_inventory_snapshot,
    stage_limit_status,
)
from arknights_mower.utils.operation_drops import read_operation_drops
from arknights_mower.utils.recognize import Scene


MAX_REPEAT_TIMES = 10
REPEAT_PICKER_STEP_Y = 78
REPEAT_PICKER_MAX_SWIPE_STEPS = 4
MAX_REPEAT_SCROLL_ATTEMPTS = 10
MAX_REPEAT_OPEN_WAIT_ATTEMPTS = 2
MAX_DROP_READ_ATTEMPTS = 8
REPEAT_BUTTON_POS = (1501, 891)
REPEAT_PICKER_CENTER = (1500, 595)
PROXY_CHECKBOX_Y = 888
PROXY_CHECKBOX_X = 1599
REPEAT_BUTTON_NUM_SCOPE = ((1505, 868), (1558, 912))
REPEAT_PICKER_NUM_SCOPE = ((1480, 575), (1545, 616))
STAGE_AP_OCR_SCOPE = ((1680, 20), (1900, 90))
POTION_CLEAR_BUTTON_POS = (1742, 601)
POTION_FIRST_ITEM_POS = (1084, 409)
POTION_CONFIRM_BUTTON_POS = (1635, 865)


class OperationSolver(SceneGraphSolver):
    use_sanity_potion: bool | None = None
    before_single_battle: Callable[[], bool] | None = None
    on_single_battle_settlement: Callable[[], None] | None = None
    on_single_battle_failure: Callable[[str], None] | None = None
    observed_current_ap: int | None = None
    observed_max_ap: int | None = None
    ap_cost: int | None = None
    simulated_current_ap: int | None = None
    sanity_threshold: int | None = None
    desired_repeat_times: int = MAX_REPEAT_TIMES
    potion_rejected: bool = False
    potion_eaten_this_batch: bool = False
    potion_rejected_this_batch: bool = False
    potion_confirm_wait_attempts: int = 0
    ap_reobserved_after_potion: bool = False
    waiting_potion_trigger: bool = False
    repeat_mode: str = "auto"
    repeat_scroll_attempts: int = 0
    repeat_close_attempts: int = 0
    closing_repeat_picker: bool = False
    waiting_repeat_picker_open: bool = False
    repeat_open_wait_attempts: int = 0

    def run(
        self,
        stop_time: datetime | None = None,
        *,
        stage_id: str | None = None,
        next_task_time: datetime | None = None,
        target_total_runs: int | None = None,
        simulated_current_ap: int | None = None,
        ap_cost: int | None = None,
        sanity_threshold: int | None = None,
        stage_duration_seconds: int | None = None,
        inventory_limit_rules=None,
        use_sanity_potion: bool | None = None,
        before_single_battle: Callable[[], bool] | None = None,
        on_single_battle_settlement: Callable[[], None] | None = None,
        on_single_battle_failure: Callable[[str], None] | None = None,
    ):
        self.use_sanity_potion = use_sanity_potion
        self.before_single_battle = before_single_battle
        self.on_single_battle_settlement = on_single_battle_settlement
        self.on_single_battle_failure = on_single_battle_failure
        self.single_battle_started = False
        self.single_battle_confirmed_at = None
        self.single_battle_scene_rechecked = False
        if before_single_battle is not None:
            target_total_runs = 1
        battle_inventory_active.set()
        try:
            logger.info("Start: 代理作战")
            logger.debug("start operation solver")
            self.stage_id = stage_id
            self.inventory_limit_rules = inventory_limit_rules
            self.next_task_time = next_task_time or stop_time
            self.target_total_runs = target_total_runs
            # Seeded once from SKLand before entering operation; after that we only
            # simulate AP locally based on successful runs and do not refetch SKLand.
            self.simulated_current_ap = simulated_current_ap
            self.observed_current_ap = None
            self.observed_max_ap = None
            self.ap_cost = ap_cost
            self.sanity_threshold = sanity_threshold
            self.sanity_drain = False
            self.potion_rejected = False
            self.potion_eaten_this_batch = False
            self.potion_rejected_this_batch = False
            self.ap_reobserved_after_potion = False
            self.waiting_potion_trigger = False
            self.repeat_mode = "auto"
            self.repeat_scroll_attempts = 0
            self.repeat_close_attempts = 0
            self.closing_repeat_picker = False
            self.annihilation_reward_full = False
            self.annihilation_agency_locked = False
            self.stopped_by_deadline = False
            self.stopped_by_inventory = False
            self.inventory_unconfirmed = False
            self.executed_runs = 0
            self.remaining_runs = (
                None if target_total_runs is None else max(0, int(target_total_runs))
            )
            self.last_batch_duration_seconds = None
            self.estimated_stage_duration_seconds = (
                stage_duration_seconds
                or get_stage_operation_duration(
                    stage_id or "",
                    DEFAULT_STAGE_DURATION_SECONDS,
                )
            )
            logger.debug(
                "operation context | stage_id=%s | next_task_time=%s | target_total_runs=%s | simulated_current_ap=%s | ap_cost=%s | sanity_threshold=%s | estimated_stage_duration_seconds=%s",
                self.stage_id,
                self.next_task_time.strftime("%Y-%m-%d %H:%M:%S")
                if self.next_task_time is not None
                else None,
                self.target_total_runs,
                self.simulated_current_ap,
                self.ap_cost,
                self.sanity_threshold,
                self.estimated_stage_duration_seconds,
            )

            while True:
                if self._inventory_limit_reached():
                    self.stopped_by_inventory = True
                    break
                if self.remaining_runs is not None and self.remaining_runs <= 0:
                    logger.debug(
                        "stop operation loop because remaining_runs reached zero | stage_id=%s | executed_runs=%s",
                        self.stage_id,
                        self.executed_runs,
                    )
                    break
                if (
                    self.ap_cost is not None
                    and self.simulated_current_ap is not None
                    and self.simulated_current_ap < self.ap_cost
                    and not (
                        self._potion_policy_may_allow()
                        and not self.potion_rejected
                        and self.before_single_battle is None
                    )
                ):
                    self.sanity_drain = True
                    logger.info(
                        "估算剩余理智为 %s，不够再打一次 %s（每次消耗 %s 理智），结束本次刷关",
                        self.simulated_current_ap,
                        self.stage_id,
                        self.ap_cost,
                    )
                    logger.debug(
                        "stop operation loop because simulated ap is below stage cost | stage_id=%s | simulated_current_ap=%s | ap_cost=%s",
                        self.stage_id,
                        self.simulated_current_ap,
                        self.ap_cost,
                    )
                    break
                if self._should_stop_for_deadline():
                    self.stopped_by_deadline = True
                    logger.info(
                        "离下一个任务开始的时间不够再打一次 %s，结束本次刷关",
                        self.stage_id,
                    )
                    logger.debug(
                        "stop operation loop because next task deadline is too close | stage_id=%s | now=%s | next_task_time=%s | estimated_stage_duration_seconds=%s",
                        self.stage_id,
                        datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                        self.next_task_time.strftime("%Y-%m-%d %H:%M:%S")
                        if self.next_task_time is not None
                        else None,
                        self.estimated_stage_duration_seconds,
                    )
                    break

                self._prepare_batch_state()
                logger.debug(
                    "operation batch start | stage_id=%s | desired_repeat_times=%s | remaining_runs=%s | simulated_current_ap=%s",
                    self.stage_id,
                    self.desired_repeat_times,
                    self.remaining_runs,
                    self.simulated_current_ap,
                )
                super().run()

                if self.current_batch_success:
                    self.executed_runs += self.current_batch_repeat_count
                    if self.remaining_runs is not None:
                        self.remaining_runs = max(
                            0, self.remaining_runs - self.current_batch_repeat_count
                        )
                    if (
                        self.ap_cost is not None
                        and self.simulated_current_ap is not None
                    ):
                        if (
                            self.potion_eaten_this_batch
                            and not self.ap_reobserved_after_potion
                        ):
                            self.simulated_current_ap = None
                        else:
                            self.simulated_current_ap = max(
                                0,
                                self.simulated_current_ap
                                - self.current_batch_repeat_count * self.ap_cost,
                            )
                    self.last_batch_duration_seconds = (
                        self.current_batch_duration_seconds
                    )
                    if (
                        self.stage_id
                        and self.current_batch_started_at is not None
                        and self.current_batch_finished_at is not None
                        and self.ap_cost is not None
                    ):
                        record_operation_batch(
                            stage_id=self.stage_id,
                            run_count=self.current_batch_repeat_count,
                            ap_cost=self.ap_cost,
                            started_at=self.current_batch_started_at,
                            finished_at=self.current_batch_finished_at,
                            duration_seconds=self.current_batch_duration_seconds,
                        )
                    if self.remaining_runs is None:
                        logger.info(
                            "%s 本轮完成 %s 次作战",
                            self.stage_id,
                            self.current_batch_repeat_count,
                        )
                    else:
                        logger.info(
                            "%s 本轮完成 %s 次作战，还剩 %s 次",
                            self.stage_id,
                            self.current_batch_repeat_count,
                            self.remaining_runs,
                        )
                    logger.debug(
                        "operation batch success | stage_id=%s | batch_repeat_count=%s | batch_duration_seconds=%.2f | executed_runs=%s | remaining_runs=%s | simulated_current_ap=%s",
                        self.stage_id,
                        self.current_batch_repeat_count,
                        self.current_batch_duration_seconds,
                        self.executed_runs,
                        self.remaining_runs,
                        self.simulated_current_ap,
                    )
                else:
                    logger.debug(
                        "operation batch ended without success | stage_id=%s | sanity_drain=%s | repeat_count=%s",
                        self.stage_id,
                        self.sanity_drain,
                        self.current_batch_repeat_count,
                    )
                    break

                if self.inventory_unconfirmed:
                    break
                if self._inventory_limit_reached():
                    self.stopped_by_inventory = True
                    break
                if (
                    self.target_total_runs is None
                    and not is_game_date(
                        getattr(config.conf, "medicine_use_all_date", None)
                    )
                    and not (
                        self._potion_policy_may_allow()
                        and not self.potion_rejected
                        and self.before_single_battle is None
                    )
                    and not (
                        self.before_single_battle is None
                        and self.ap_cost is not None
                        and self.ap_cost > 0
                        and self.simulated_current_ap is not None
                        and self.simulated_current_ap >= self.ap_cost
                    )
                ):
                    logger.debug(
                        "stop operation loop because target_total_runs is not limited | stage_id=%s",
                        self.stage_id,
                    )
                    break

            next_threshold_time = None
            if (
                self.simulated_current_ap is not None
                and self.sanity_threshold is not None
            ):
                next_threshold_time = compute_next_threshold_time(
                    self.simulated_current_ap,
                    self.sanity_threshold,
                )

            result = {
                "executed_runs": self.executed_runs,
                "sanity_drain": self.sanity_drain,
                "annihilation_reward_full": self.annihilation_reward_full,
                "annihilation_agency_locked": self.annihilation_agency_locked,
                "next_threshold_time": next_threshold_time,
                "stopped_by_deadline": self.stopped_by_deadline,
                "stopped_by_inventory": self.stopped_by_inventory,
                "inventory_unconfirmed": self.inventory_unconfirmed,
                "last_batch_duration_seconds": self.last_batch_duration_seconds,
                "simulated_current_ap": self.simulated_current_ap,
                "remaining_runs": self.remaining_runs,
                "potion_rejected": self.potion_rejected,
            }
            logger.debug(
                "operation finished | stage_id=%s | result=%s", self.stage_id, result
            )
            return result
        finally:
            battle_inventory_active.clear()

    def _inventory_limit_reached(self):
        rules = self.inventory_limit_rules
        if rules is None:
            if not config.conf.maa_stage_inventory_enable:
                return False
            rules = config.conf.maa_stage_limit_rules
        if not self.stage_id:
            return False
        inventory, _ = load_inventory_snapshot()
        return stage_limit_status(self.stage_id, rules, inventory)[1]

    def _record_batch_drops(self):
        if self.current_batch_inventory_recorded:
            return
        if self.stage_id == "Annihilation" or getattr(
            self, "current_batch_is_annihilation", False
        ):
            self.current_batch_inventory_recorded = True
            logger.debug(
                "skip operation drop inventory recording for annihilation | stage_id=%s",
                self.stage_id,
            )
            return
        try:
            previous = None
            confirmed = None
            for attempt in range(MAX_DROP_READ_ATTEMPTS):
                if attempt:
                    self.sleep(0.5)
                observed = (
                    read_operation_drops(self.recog.img, self.stage_id)
                    if self.scene() == Scene.OPERATOR_FINISH
                    else None
                )
                logger.debug(
                    "本地作战掉落识别尝试 %s/%s: %s",
                    attempt + 1,
                    MAX_DROP_READ_ATTEMPTS,
                    observed,
                )
                if observed and observed == previous:
                    confirmed = observed
                    break
                previous = observed
            if confirmed is None:
                self.inventory_unconfirmed = True
                logger.warning(
                    "作战掉落未能稳定识别，未修改库存，结束本次刷关，请读取仓库校准",
                    extra={"archive_screenshots": True},
                )
                return
            unknown = confirmed.keys() - get_inventory_counts(list(confirmed)).keys()
            apply_workshop_inventory(confirmed)
            self.current_batch_inventory_recorded = True
            logger.debug("本地作战确认掉落：%s", confirmed)
            logger.info(
                "本次Mower刷理智掉落结果已计入库存：%s",
                "、".join(f"{name}×{count}" for name, count in confirmed.items()),
                extra={
                    "log_event": {
                        "type": "operation-drops",
                        "items": [
                            {"name": name, "count": count}
                            for name, count in confirmed.items()
                        ],
                    }
                },
            )
            if unknown:
                logger.warning(
                    "掉落材料缺少库存基线，未估算总库存，请读取仓库: %s",
                    "、".join(sorted(unknown)),
                )
        except (MowerExit, DeviceRecoveryError):
            raise
        except Exception:
            self.inventory_unconfirmed = True
            logger.exception("本地作战掉落入库失败，结束本次刷关，请检查库存")

    def _potion_policy_may_allow(self) -> bool:
        if self.use_sanity_potion is not None:
            return bool(self.use_sanity_potion)
        if is_game_date(getattr(config.conf, "medicine_use_all_date", None)):
            return True
        return int(getattr(config.conf, "medicine_expire_days", 0) or 0) > 0

    def _prepare_batch_state(self):
        self.auto_repeat = True
        self.repeat_button_attempts = 0
        self.repeat_scroll_attempts = 0
        self.repeat_close_attempts = 0
        self.closing_repeat_picker = False
        self.waiting_repeat_picker_open = False
        self.repeat_open_wait_attempts = 0
        self.potion_eaten_this_batch = False
        self.potion_rejected_this_batch = False
        self.potion_confirm_wait_attempts = 0
        self.ap_reobserved_after_potion = False
        self.waiting_potion_trigger = False
        self.repeat_mode = "auto"
        self.current_batch_success = False
        self.current_batch_inventory_recorded = False
        self.current_batch_is_annihilation = self.stage_id == "Annihilation"
        self.current_batch_repeat_count = 1
        self.current_batch_started_at = None
        self.current_batch_finished_at = None
        self.current_batch_duration_seconds = 0.0
        max_repeat = max(
            1,
            min(
                MAX_REPEAT_TIMES,
                int(
                    getattr(config.conf, "operation_repeat_times", MAX_REPEAT_TIMES)
                    or MAX_REPEAT_TIMES
                ),
            ),
        )
        affordable_repeat_times = None
        if (
            self.ap_cost is not None
            and self.ap_cost > 0
            and self.simulated_current_ap is not None
        ):
            affordable_repeat_times = max(
                1, min(MAX_REPEAT_TIMES, self.simulated_current_ap // self.ap_cost)
            )
        if self.remaining_runs is None:
            self.desired_repeat_times = max_repeat
        else:
            self.desired_repeat_times = max(
                1,
                min(
                    max_repeat,
                    int(self.remaining_runs or 1),
                ),
            )
        if affordable_repeat_times is not None and (
            not self._potion_policy_may_allow()
            or self.potion_rejected
            or self.before_single_battle is not None
        ):
            self.desired_repeat_times = max(
                1,
                min(self.desired_repeat_times, affordable_repeat_times),
            )
        logger.info(
            "prepared operation batch state | stage_id=%s | desired_repeat_times=%s | affordable_repeat_times=%s | remaining_runs=%s | simulated_current_ap=%s",
            self.stage_id,
            self.desired_repeat_times,
            affordable_repeat_times,
            self.remaining_runs,
            self.simulated_current_ap,
        )

    def _should_stop_for_deadline(self) -> bool:
        if self.next_task_time is None:
            return False
        return (
            datetime.now().timestamp() + self.estimated_stage_duration_seconds
            > self.next_task_time.timestamp()
        )

    def _mark_battle_started(self):
        if self.current_batch_started_at is None:
            self.current_batch_started_at = datetime.now()

    def _finish_batch(self, success: bool):
        self.current_batch_success = success
        self.current_batch_finished_at = datetime.now()
        if self.current_batch_started_at is None:
            self.current_batch_started_at = self.current_batch_finished_at
        self.current_batch_duration_seconds = max(
            0.0,
            (
                self.current_batch_finished_at - self.current_batch_started_at
            ).total_seconds(),
        )

    def number(self, scope: tp.Scope, height: Optional[int] = None):
        img = cropimg(self.recog.gray, scope)
        if height:
            scale = 25 / height
            img = cv2.resize(img, None, None, scale, scale)
        img = thres2(img, 127)
        contours, _ = cv2.findContours(img, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        rect = [cv2.boundingRect(c) for c in contours]
        rect.sort(key=lambda c: c[0])

        value = 0
        for x, y, w, h in rect:
            if w < 5 or h < 5:
                continue
            digit = cropimg(img, ((x, y), (x + w, y + h)))
            digit = cv2.copyMakeBorder(
                digit, 10, 10, 10, 10, cv2.BORDER_CONSTANT, None, (0,)
            )
            score = []
            for i in range(10):
                im = secret_front[i]
                result = cv2.matchTemplate(digit, im, cv2.TM_SQDIFF_NORMED)
                min_val, _, _, _ = cv2.minMaxLoc(result)
                score.append(min_val)
            value = value * 10 + score.index(min(score))
        return value

    def repeat_slot_scope(self, repeat_times: int) -> tp.Scope:
        y = 291 + (6 - repeat_times) * 93
        return (1445, y), (1555, y + 90)

    def best_repeat_option(
        self, desired_repeat_times: Optional[int] = None
    ) -> tuple[int, tp.Scope]:
        desired = (
            self.desired_repeat_times
            if desired_repeat_times is None
            else desired_repeat_times
        )
        desired = max(1, min(6, int(desired)))
        for repeat_times in range(desired, 0, -1):
            scope = self.repeat_slot_scope(repeat_times)
            if repeat_times > 1 and self.find("operation/+", scope=scope):
                continue
            img = cropimg(self.recog.gray, scope)
            img = thres2(img, 200)
            if repeat_times > 1 and cv2.countNonZero(img) < 60:
                continue
            return repeat_times, scope
        return 1, self.repeat_slot_scope(1)

    def _is_proxy_command_enabled(self) -> bool:
        recog = getattr(self, "recog", None)
        gray = getattr(recog, "gray", None)
        if (
            not isinstance(gray, np.ndarray)
            or gray.ndim < 2
            or gray.shape[0] <= PROXY_CHECKBOX_Y
            or gray.shape[1] <= PROXY_CHECKBOX_X
        ):
            return True
        return bool(gray[PROXY_CHECKBOX_Y][PROXY_CHECKBOX_X] >= 127)

    def _repeat_picker_metrics(self) -> tuple[int, int, float] | None:
        recog = getattr(self, "recog", None)
        img = getattr(recog, "img", None)
        if not isinstance(img, np.ndarray) or img.shape != (1080, 1920, 3):
            return None
        left_white = int(np.count_nonzero(np.all(img[575:610, 1310:1395] > 230, axis=2)))
        right_white = int(
            np.count_nonzero(np.all(img[575:610, 1595:1680] > 230, axis=2))
        )
        hsv = cv2.cvtColor(img[554:632, 1375:1620], cv2.COLOR_RGB2HSV)
        bar = cv2.inRange(hsv, (95, 100, 25), (110, 255, 255)) > 0
        return left_white, right_white, float(bar.mean())

    def _is_repeat_picker_open(self) -> bool:
        metrics = self._repeat_picker_metrics()
        if metrics is None:
            return False
        left_white, right_white, bar_ratio = metrics
        return left_white >= 150 and right_white >= 150 and bar_ratio >= 0.50

    def _picker_row_has_plus(self, offset: int = 0) -> bool:
        recog = getattr(self, "recog", None)
        img = getattr(recog, "img", None)
        if not isinstance(img, np.ndarray) or img.shape != (1080, 1920, 3):
            return False
        y0 = 550 - offset * REPEAT_PICKER_STEP_Y
        y1 = 585 - offset * REPEAT_PICKER_STEP_Y
        if y0 < 0 or y1 > img.shape[0]:
            return False
        hsv = cv2.cvtColor(img[y0:y1, 1515:1575], cv2.COLOR_RGB2HSV)
        plus = cv2.inRange(hsv, (95, 150, 150), (112, 255, 255)) > 0
        return int(np.count_nonzero(plus)) >= 60

    def _read_stage_ap(self) -> tuple[int, int] | None:
        if rapidocr.engine is None:
            return None
        recog = getattr(self, "recog", None)
        gray = getattr(recog, "gray", None)
        if not isinstance(gray, np.ndarray) or gray.shape != (1080, 1920):
            return None
        try:
            crop = cropimg(gray, STAGE_AP_OCR_SCOPE)
            res = rapidocr.engine(crop, use_det=True, use_cls=False, use_rec=True)
        except Exception:
            return None
        items = res[0] if isinstance(res, tuple) and res else res
        if not items:
            return None
        for item in items:
            if not isinstance(item, (list, tuple)) or len(item) < 2:
                continue
            match = re.search(r"(\d+)\s*/\s*(\d+)", str(item[1]))
            if match:
                return int(match.group(1)), int(match.group(2))
        return None

    def _refresh_stage_ap(self) -> tuple[int | None, int | None]:
        parsed = self._read_stage_ap()
        if parsed is not None:
            current_ap, max_ap = parsed
            self.observed_current_ap = current_ap
            self.observed_max_ap = max_ap
            self.simulated_current_ap = current_ap
            if getattr(self, "potion_eaten_this_batch", False):
                self.ap_reobserved_after_potion = True
            return current_ap, max_ap
        if getattr(self, "potion_eaten_this_batch", False) and not getattr(
            self, "ap_reobserved_after_potion", False
        ):
            return None, getattr(self, "observed_max_ap", None) or MAX_AP
        return (
            getattr(self, "simulated_current_ap", None),
            getattr(self, "observed_max_ap", None) or MAX_AP,
        )

    def _clamped_desired_repeat_times(self) -> int:
        return max(
            1,
            min(
                MAX_REPEAT_TIMES,
                int(
                    getattr(self, "desired_repeat_times", MAX_REPEAT_TIMES)
                    or MAX_REPEAT_TIMES
                ),
            ),
        )

    def _compute_no_plus_target(self, current_ap: int | None) -> int | None:
        ap_cost = getattr(self, "ap_cost", None)
        if current_ap is None or ap_cost is None or ap_cost <= 0:
            return None
        return min(
            self._clamped_desired_repeat_times(),
            max(0, int(current_ap) // int(ap_cost)),
        )

    def _should_try_potion_trigger(
        self, current_ap: int | None, max_ap: int | None
    ) -> bool:
        if (
            self.before_single_battle is not None
            or getattr(self, "repeat_mode", "auto") == "no_plus"
            or getattr(self, "potion_eaten_this_batch", False)
            or getattr(self, "potion_rejected_this_batch", False)
            or getattr(self, "potion_rejected", False)
            or not self._potion_policy_may_allow()
        ):
            return False
        if current_ap is not None and max_ap is not None:
            if current_ap >= max_ap:
                return False
            ap_cost = getattr(self, "ap_cost", None)
            if (
                ap_cost is not None
                and ap_cost > 0
                and current_ap >= self._clamped_desired_repeat_times() * ap_cost
            ):
                return False
        return True

    def _read_picker_repeat(self) -> int | None:
        val = self.number(REPEAT_PICKER_NUM_SCOPE, 29)
        if 1 <= val <= MAX_REPEAT_TIMES:
            return val
        val = self.number(REPEAT_BUTTON_NUM_SCOPE, 28)
        if 1 <= val <= MAX_REPEAT_TIMES:
            return val
        return None

    def _scroll_repeat_picker(self, current: int, target: int) -> None:
        diff = target - current
        if diff == 0:
            return
        steps = min(REPEAT_PICKER_MAX_SWIPE_STEPS, abs(diff))
        if diff > 0:
            start = (1450, 420)
            movement = (0, steps * REPEAT_PICKER_STEP_Y)
        else:
            start = (1450, 760)
            movement = (0, -steps * REPEAT_PICKER_STEP_Y)
        self.swipe_noinertia(start, movement, interval=0.5)

    def _stop_on_sanity_drain(self, message: str) -> bool:
        self.sanity_drain = True
        self._finish_batch(False)
        logger.info(message)
        return True

    def _handle_repeat_picker(
        self, current_ap: int | None, max_ap: int | None
    ) -> bool | None:
        desired = self._clamped_desired_repeat_times()
        current = self._read_picker_repeat()
        if current is None:
            current = 1

        try_potion = self._should_try_potion_trigger(current_ap, max_ap)
        if try_potion:
            target = desired
        else:
            no_plus_target = self._compute_no_plus_target(current_ap)
            if no_plus_target == 0:
                return self._stop_on_sanity_drain(
                    "理智不足，无法开始作战，结束本次刷关"
                )
            has_plus = self._picker_row_has_plus(0)
            if no_plus_target is not None:
                target = max(1, min(desired, no_plus_target))
                if current == target and has_plus and current > 1:
                    target = current - 1
            elif has_plus:
                if current <= 1:
                    return self._stop_on_sanity_drain(
                        "理智不足，无法开始作战，结束本次刷关"
                    )
                target = current - 1
            elif current < desired and not self._picker_row_has_plus(1):
                target = min(desired, current + 1)
            else:
                target = current

        if (
            current != target
            and self.repeat_scroll_attempts < MAX_REPEAT_SCROLL_ATTEMPTS
        ):
            self.repeat_scroll_attempts += 1
            self._scroll_repeat_picker(current, target)
            return None

        has_plus = self._picker_row_has_plus(0)
        if not try_potion and current == 1 and has_plus:
            return self._stop_on_sanity_drain("理智不足，无法开始作战，结束本次刷关")

        self.current_batch_repeat_count = current
        self.waiting_potion_trigger = try_potion and has_plus
        logger.info(
            "选择连战次数：目标 %s，实际 %s%s",
            desired,
            current,
            "（尝试使用理智药）" if self.waiting_potion_trigger else "",
        )
        self.closing_repeat_picker = True
        self.repeat_close_attempts = 0
        self.tap(REPEAT_BUTTON_POS, interval=0.5)
        return None

    def _rearm_repeat_after_potion(self) -> None:
        self.auto_repeat = True
        self.repeat_mode = "no_plus"
        self.repeat_button_attempts = 0
        self.repeat_scroll_attempts = 0
        self.repeat_close_attempts = 0
        self.closing_repeat_picker = False
        self.waiting_repeat_picker_open = False
        self.repeat_open_wait_attempts = 0
        self.current_batch_started_at = None

    def _confirm_potion_use(self, message: str) -> None:
        logger.info(message)
        self.tap(POTION_CLEAR_BUTTON_POS, interval=0.3)
        self.tap(POTION_FIRST_ITEM_POS, interval=0.3)
        self.tap(POTION_CONFIRM_BUTTON_POS, interval=2.5)
        self.potion_eaten_this_batch = True
        self.potion_confirm_wait_attempts = 0
        self.waiting_potion_trigger = False
        self._rearm_repeat_after_potion()
        if (
            getattr(self, "sanity_threshold", None) is None
            and getattr(self, "before_single_battle", None) is None
        ):
            self.remaining_runs = None

    def _can_fallback_from_recover_dialog(self) -> bool:
        if getattr(self, "waiting_potion_trigger", False):
            return True
        if getattr(self, "repeat_mode", "auto") == "no_plus":
            return False
        observed_ap = getattr(self, "observed_current_ap", None)
        ap_cost = getattr(self, "ap_cost", None)
        return (
            observed_ap is not None
            and ap_cost is not None
            and ap_cost > 0
            and observed_ap >= ap_cost
        )

    def _fallback_to_no_plus_after_potion_cancel(self, message: str) -> bool:
        self.potion_rejected = True
        self.potion_rejected_this_batch = True
        self.waiting_potion_trigger = False
        can_fallback = (
            self.observed_current_ap is None
            or self.ap_cost is None
            or self.ap_cost <= 0
            or self.observed_current_ap >= self.ap_cost
        )
        if not can_fallback:
            return False
        logger.info(message)
        self._rearm_repeat_after_potion()
        self.back()
        return True

    def transition(self):
        if (scene := self.scene()) == Scene.OPERATOR_BEFORE:
            if self.before_single_battle is not None and self.find("ope_agency_lock"):
                if self.on_single_battle_failure and not self.single_battle_started:
                    self.on_single_battle_failure(EVENT_RERUN_PROXY_LOCKED)
                return True
            picker_open = self._is_repeat_picker_open()
            if not picker_open and not self._is_proxy_command_enabled():
                self.tap((1776, 908))
                return
            current_ap, max_ap = self._refresh_stage_ap()
            if getattr(self, "closing_repeat_picker", False):
                if picker_open:
                    if self.repeat_close_attempts < 1:
                        self.repeat_close_attempts += 1
                        self.tap(REPEAT_PICKER_CENTER, interval=0.5)
                        return
                self.closing_repeat_picker = False
                self.auto_repeat = False
            if self.auto_repeat:
                if picker_open:
                    self.waiting_repeat_picker_open = False
                    self.repeat_open_wait_attempts = 0
                    return self._handle_repeat_picker(current_ap, max_ap)
                if self.repeat_button_attempts == 0:
                    if (
                        self.before_single_battle is not None
                        and self.number(REPEAT_BUTTON_NUM_SCOPE, 28) == 1
                    ):
                        self.current_batch_repeat_count = 1
                        self.auto_repeat = False
                    elif (
                        not self._should_try_potion_trigger(current_ap, max_ap)
                        and self._compute_no_plus_target(current_ap) == 0
                    ):
                        return self._stop_on_sanity_drain(
                            "理智不足，无法开始作战，结束本次刷关"
                        )
                    else:
                        self.repeat_button_attempts += 1
                        self.waiting_repeat_picker_open = True
                        self.repeat_open_wait_attempts = 0
                        self.tap(REPEAT_BUTTON_POS, interval=0.5)
                        return
                elif self.find("operation/x3") or self.find("operation/x4"):
                    repeat_times, scope = self.best_repeat_option(
                        self.desired_repeat_times
                    )
                    self.current_batch_repeat_count = repeat_times
                    logger.info(
                        "选择连战次数：目标 %s，实际 %s",
                        self.desired_repeat_times,
                        repeat_times,
                    )
                    self.tap(self.get_pos(scope), interval=0.5)
                    self.waiting_repeat_picker_open = False
                    self.auto_repeat = False
                    self.repeat_button_attempts = 0
                    return
                else:
                    if (
                        getattr(self, "waiting_repeat_picker_open", False)
                        and getattr(self, "repeat_open_wait_attempts", 0)
                        < MAX_REPEAT_OPEN_WAIT_ATTEMPTS
                        and getattr(self, "repeat_scroll_attempts", 0) == 0
                        and self._repeat_picker_metrics() is not None
                    ):
                        self.repeat_open_wait_attempts += 1
                        self.sleep(0.5)
                        return
                    self.waiting_repeat_picker_open = False
                    logger.debug(
                        "repeat picker closed/unmatched | attempts=%s | scroll_attempts=%s | metrics=%s",
                        self.repeat_button_attempts,
                        getattr(self, "repeat_scroll_attempts", 0),
                        self._repeat_picker_metrics(),
                    )
                    repeat = self.number(REPEAT_BUTTON_NUM_SCOPE, 28)
                    if getattr(self, "repeat_scroll_attempts", 0) > 0:
                        repeat = max(1, min(MAX_REPEAT_TIMES, repeat or 1))
                        self.current_batch_repeat_count = repeat
                        logger.info(
                            "选择连战次数：目标 %s，实际 %s",
                            self.desired_repeat_times,
                            repeat,
                        )
                        self.auto_repeat = False
                        self.repeat_button_attempts = 0
                        return
                    logger.debug(
                        "operation repeat_status: repeat=%s auto_repeat=%s attempts=%s",
                        repeat,
                        self.auto_repeat,
                        self.repeat_button_attempts,
                    )
                    if repeat > 1:
                        self.current_batch_repeat_count = repeat
                        logger.info(
                            "选择连战次数：目标 %s，实际 %s",
                            self.desired_repeat_times,
                            repeat,
                        )
                        logger.debug(
                            "choose operation repeat by legacy detector | desired=%s | actual=%s",
                            self.desired_repeat_times,
                            repeat,
                        )
                        self.tap((1500, 801), interval=0.5)
                        self.auto_repeat = False
                        self.repeat_button_attempts = 0
                        return
                    self.current_batch_repeat_count = 1
                    logger.info(
                        "没有找到连战次数选项，本轮只打 1 次（目标 %s 次）",
                        self.desired_repeat_times,
                    )
                    logger.debug(
                        "fallback to single run because repeat selector is unavailable | desired=%s",
                        self.desired_repeat_times,
                    )
                    self.auto_repeat = False
                    self.repeat_button_attempts = 0
            if self.before_single_battle is not None:
                if self.single_battle_started:
                    return True
                if self.number(REPEAT_BUTTON_NUM_SCOPE, 28) != 1:
                    logger.warning("无法确认单次代理，结束 %s 的准备", self.stage_id)
                    if self.on_single_battle_failure:
                        self.on_single_battle_failure("未能确认代理次数为一次")
                    return True
                self.current_batch_repeat_count = 1
            self._mark_battle_started()
            self.tap_element("ope_start", interval=2)
        elif scene == Scene.OPERATOR_SELECT:
            if self.before_single_battle is not None:
                if self.single_battle_started:
                    if monotonic() - self.single_battle_confirmed_at >= 15:
                        logger.warning("%s 确认开战后仍停在编队界面", self.stage_id)
                        return True
                    self.sleep(0.5)
                    return
                if not self.before_single_battle():
                    return True
                self.single_battle_started = True
                self.single_battle_confirmed_at = monotonic()
            self.tap((1655, 781))
        elif scene == Scene.OPERATOR_FINISH:
            if self.current_batch_started_at is None:
                # A settlement left open before this run has no owned receipt.
                logger.warning("跳过未由本批次启动的作战结算，不重复入库")
                self.tap((310, 330))
                return
            if (
                self.on_single_battle_settlement is not None
                and self.single_battle_started
            ):
                self.on_single_battle_settlement()
            self._record_batch_drops()
            self._finish_batch(True)
            logger.debug(
                "operation scene finish | stage_id=%s | repeat_count=%s",
                self.stage_id,
                self.current_batch_repeat_count,
            )
            self.tap((310, 330))
            return True
        elif scene == Scene.OPERATOR_FAILED:
            if self.on_single_battle_failure and self.single_battle_started:
                self.on_single_battle_failure("代理作战失败")
            self._finish_batch(False)
            logger.warning("%s 代理作战失败", self.stage_id)
            logger.debug(
                "operation scene failed | stage_id=%s | repeat_count=%s",
                self.stage_id,
                self.current_batch_repeat_count,
            )
            self.tap((310, 330))
            return True
        elif scene == Scene.OPERATOR_ONGOING:
            if self.find("ope_agency_fail"):
                self.tap((121, 79))
            else:
                self.sleep(10)
        elif scene == Scene.OPERATOR_GIVEUP:
            self._finish_batch(False)
            logger.warning("%s 放弃行动", self.stage_id)
            logger.debug(
                "operation scene giveup | stage_id=%s | repeat_count=%s",
                self.stage_id,
                self.current_batch_repeat_count,
            )
            confirmed = self.tap_element("double_confirm/main", x_rate=1)
            if (
                confirmed
                and self.on_single_battle_failure
                and self.single_battle_started
            ):
                self.on_single_battle_failure("代理作战已放弃行动")
            return True
        elif scene == Scene.OPERATOR_RECOVER_POTION:
            if getattr(self, "potion_eaten_this_batch", False):
                attempts = getattr(self, "potion_confirm_wait_attempts", 0)
                if attempts < 2:
                    self.potion_confirm_wait_attempts = attempts + 1
                    self.sleep(1)
                    return
                self.back()
                return
            if self.use_sanity_potion is True or (
                self.use_sanity_potion is None
                and is_game_date(getattr(config.conf, "medicine_use_all_date", None))
            ):
                self._confirm_potion_use("使用理智药")
                return
            use_medicine = (
                self.use_sanity_potion is None and config.conf.medicine_expire_days > 0
            )
            if use_medicine:
                img = cropimg(self.recog.img, ((1015, 515), (1170, 560)))
                img = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
                img = cv2.inRange(img, (170, 0, 0), (174, 255, 255))
                use_medicine = cv2.countNonZero(img) > 3000
            if use_medicine:
                self._confirm_potion_use("使用即将过期的理智药")
                return
            if self._can_fallback_from_recover_dialog() and (
                self._fallback_to_no_plus_after_potion_cancel(
                    "理智药未满足使用条件，取消吃药并按现有理智选择连战次数"
                )
            ):
                return
            self.sanity_drain = True
            self._finish_batch(False)
            logger.info("理智不足，不使用理智药，结束本次刷关")
            logger.debug(
                "stop operation because sanity potion is not allowed | stage_id=%s",
                self.stage_id,
            )
            return True
        elif scene == Scene.OPERATOR_RECOVER_ORIGINITE:
            if self._can_fallback_from_recover_dialog() and (
                self._fallback_to_no_plus_after_potion_cancel(
                    "没有可用理智药，不使用源石恢复理智，按现有理智选择连战次数"
                )
            ):
                return
            self.sanity_drain = True
            self._finish_batch(False)
            logger.info("理智不足，不使用源石恢复理智，结束本次刷关")
            logger.debug(
                "stop operation because originite recovery dialog appeared | stage_id=%s",
                self.stage_id,
            )
            return True
        elif scene == Scene.OPERATOR_ELIMINATE:
            self.current_batch_is_annihilation = True
            logger.debug(
                "entered OPERATOR_ELIMINATE | stage_id=%s | repeat_count=%s",
                self.stage_id,
                self.current_batch_repeat_count,
            )
            if self.find("ope_agency_lock"):
                # 与本周已满相同，只结束剿灭这一关；调度负责提示用户和发邮件。
                self.annihilation_agency_locked = True
                self._finish_batch(False)
                return True
            # 模板按四位数字整体评分，只差一位时仍可能命中；读出 1800 才算本周已满。
            if scope := self.find("1800"):
                reward = self.number(scope, 43)
                if reward == 1800:
                    logger.info("本周剿灭已完成")
                    # 只结束剿灭这一关；理智没有消耗，调度继续后面的关卡。
                    self.annihilation_reward_full = True
                    self._finish_batch(False)
                    return True
                logger.debug(
                    "annihilation weekly reward reading | stage_id=%s | reward=%s",
                    self.stage_id,
                    reward,
                )
            if pos := self.find("ope_elimi_agency"):
                logger.debug("found ope_elimi_agency button | pos=%s", pos)
                self.tap(pos, interval=0.5)
                return
            logger.debug("ope_elimi_agency button not found, fallback to ope_start")
            self._mark_battle_started()
            self.tap_element("ope_start", interval=2)
        elif scene == Scene.OPERATOR_ELIMINATE_AGENCY:
            self.current_batch_is_annihilation = True
            logger.debug(
                "entered OPERATOR_ELIMINATE_AGENCY | stage_id=%s | tap confirm",
                self.stage_id,
            )
            self._mark_battle_started()
            self.tap_element("ope_elimi_agency_confirm", interval=2)
        elif scene in self.waiting_scene:
            self.waiting_solver()
        elif (
            self.before_single_battle is not None
            and self.single_battle_started
            and not self.single_battle_scene_rechecked
        ):
            # 作战画面可能误匹配基建待办事项。每次单关作战只复核一次，不点击。
            self.single_battle_scene_rechecked = True
            return
        else:
            self._finish_batch(False)
            logger.warning("代理作战时遇到无法处理的界面")
            logger.debug(
                "stop operation because scene is unexpected | stage_id=%s | scene=%s",
                self.stage_id,
                scene,
            )
            return True
