"""Bounded municipal LAZ transport recovery, independent of package repair."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
import errno
from http.client import IncompleteRead
import logging
import socket
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

import lidar_catalog


# A service outage can outlast the previous three immediate workflow dispatches.
# Cap total backoff at 42.5 minutes per staging operation.
CAMPAIGN_DELAYS = (30, 120, 600, 1800)


def transient(error):
    if isinstance(error, HTTPError):
        return error.code in {408, 429, 500, 502, 503, 504}
    if isinstance(error, URLError):
        return transient(error.reason)
    if isinstance(error, socket.gaierror):
        return error.errno == socket.EAI_AGAIN
    return (isinstance(error, (ConnectionError, TimeoutError, IncompleteRead))
            or isinstance(error, OSError) and error.errno in
            {errno.ETIMEDOUT, errno.EHOSTUNREACH, errno.ENETUNREACH})


def download(sheet, path):
    # Limit idle socket time, not the duration of a large streaming transfer.
    def connect(url, timeout):
        return urlopen(url, timeout=min(timeout, 60))

    try:
        return lidar_catalog.download(sheet, path, opener=connect)
    except ValueError as error:
        # The catalog reports a short Content-Length read separately from
        # a malformed LAS header. Only the former is a transport error.
        if str(error) == f"Incomplete HTTP response for {sheet['id']}":
            raise ConnectionError(str(error)) from error
        raise


def stage(sources, transfer, delays):
    """Retry only transient failures. A receipt is published by transfer on success."""
    pending = sorted(sources)
    ready, errors = {}, {}

    def attempt(sid):
        try:
            return transfer(sid), None
        except Exception as exc:
            return None, exc

    # Non-campaign callers keep their existing single synchronous pass.
    with (ThreadPoolExecutor(max_workers=2) if delays else nullcontext()) as pool:
        run = pool.map if pool else map
        for number, delay in enumerate((0, *delays), 1):
            if not pending:
                break
            if delay:
                logging.warning("Retrying %d municipal LAZ sheets in %ds (attempt %d/%d)",
                                len(pending), delay, number, len(delays)+1)
                time.sleep(delay)
            retry = []
            for sid, (info, error) in zip(pending, run(attempt, pending)):
                if error is None:
                    ready[sid] = info
                    errors.pop(sid, None)
                    continue
                errors[sid] = str(error)
                recoverable = transient(error)
                logging.warning("LAZ %s attempt %d: %s (transient=%s)", sid, number,
                                type(error).__name__, recoverable)
                if recoverable:
                    retry.append(sid)
            pending = retry
    return ready, errors
