"""Background worker: picks up uploaded files (intake) and queued runs, one job at a time."""

from __future__ import annotations

import logging
import threading

from . import service

log = logging.getLogger("onboard.worker")


class Worker(threading.Thread):
    def __init__(self, poll_seconds: float = 1.0):
        super().__init__(name="onboard-worker", daemon=True)
        self.poll_seconds = poll_seconds
        self._stop = threading.Event()

    def run(self) -> None:
        service.recover_interrupted()
        log.info("worker started")
        while not self._stop.is_set():
            try:
                busy = service.work_once()
            except Exception:  # a job failure is recorded on the run; never let the loop die
                log.exception("worker job crashed")
                busy = False
            if not busy:
                self._stop.wait(self.poll_seconds)

    def stop(self) -> None:
        self._stop.set()
