import React from "react";
import { copyToClipboard } from "../../util/copyToClipboard";
import { useWakeLock } from "../../components/useWakeLock";
import { useDiagnosticsClock } from "../../components/useDiagnosticsClock";
import { SlideshowEventTime } from "./SlideshowEventTime";
import { AppLink, DocumentHead } from "../../components/platform";
import { BUILD_VERSION } from "../../lib/buildVersion";
import { decideBuildUpdate } from "../../util/kioskRefresh";
import { navigateTo } from "../../util/navigate";
import {
  appendShellEvent,
  describeShellEvent,
  detectHeartbeatGap,
  HEARTBEAT_INTERVAL_MS,
  readHeartbeat,
  readShellLog,
  readStatusPillVisible,
  serialiseDiagnostics,
  STATUS_PILL_STORAGE_KEY,
  writeHeartbeat,
  writeShellStatus,
  type CodeReloadReason,
  type ShellLogEntry,
  type ShellStatusSnapshot,
} from "../../util/shellDiagnosticsLog";
import {
  buildSlideshowRuntimeUrl,
  buildSlideshowShellUrl,
  isModifiedClick,
  isSlideshowRuntimeMessage,
  planRuntimeReload,
  recordRuntimeReload,
  RuntimeReloadTracker,
  type SlideshowPresentation,
  SLIDESHOW_EXIT_MESSAGE,
  SLIDESHOW_NAVIGATE_MESSAGE,
  SLIDESHOW_SHELL_STATE_MESSAGE,
  SLIDESHOW_WAKE_REQUEST_MESSAGE,
} from "../../util/slideshowShell";
import {
  buildSlideshowDiagnosticsHref,
  hasOneShotSlideshowParams,
  stripAppliedSlideshowParams,
} from "../../util/slideshowUrl";
import styles from "./SlideshowShellScreen.module.css";
import { formatPageTitle } from "../../lib/seo";
import {
  RUNTIME_HEARTBEAT_MS,
  RUNTIME_HEALTH_TIMEOUT_MS,
  runtimeHealthFailure,
  type RuntimeHealthSnapshot,
} from "../../util/slideshowRuntimeHealth";

const useSafeLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect;

const VERSION_POLL_MS = 300000;
// How long a freshly mounted runtime frame has to report it is ready before the
// shell treats it as a failed load and attempts a capped recovery reload. This
// rescues a first-ever visit whose runtime request failed transiently: the
// version poll cannot help because the advertised and running versions match.
export const RUNTIME_READY_TIMEOUT_MS = 20000;
export const RUNTIME_RETRY_COOLDOWN_MS = 300000;
const VERSION_REQUEST_TIMEOUT_MS = 15000;
// Give the browser's automatic (gesture-free) wake-lock acquisition a moment to
// settle before offering the full-screen tap gate, so it does not flash and
// swallow taps during the acquire window on every launch.
export const AUTO_WAKE_SETTLE_MS = 1000;
// How long the lock may stay inactive (while settled and visible) before the
// shell treats it as a SUSTAINED loss and re-shows the one-tap wake gate. A
// short blip while the hook re-acquires must not re-surface the affordance, so
// only a continuous loss past this window counts.
export const WAKE_LOSS_RESET_MS = 60000;

type VersionManifest = {
  buildVersion?: string;
};

type CodeStatus = "loading" | "checking" | "current" | "reloading" | "retry" | "error" | "offline";

type RuntimeFrame = { src: string; generation: number };

const shortVersion = (version: string): string => version.slice(0, 8);

const codeStatusLabel = (status: CodeStatus): string => {
  switch (status) {
    case "loading":
      return "Starting runtime";
    case "checking":
      return "Checking code";
    case "reloading":
      return "Reloading code";
    case "retry":
      return "Update retry pending";
    case "error":
      return "Code check failed";
    case "offline":
      return "Code check offline";
    default:
      return "Code current";
  }
};

/**
 * Persistent document for the installed slideshow PWA. The photo application
 * runs in a same-origin frame, so a deploy can replace that frame without
 * tearing down this document or the screen wake lock it owns.
 */
export const SlideshowShellScreen = () => {
  const frameRef = React.useRef<HTMLIFrameElement | null>(null);
  const latestVersionRef = React.useRef<string>(BUILD_VERSION);
  const runtimeSearchRef = React.useRef("");
  const checkRequestRef = React.useRef<AbortController | null>(null);
  // A controller change can land while a normal version check is already in
  // flight. Keep the signal until a valid manifest is observed so that check
  // can still attribute any resulting reload to the service worker.
  const serviceWorkerUpdatePendingRef = React.useRef(false);
  const runtimeReadyRef = React.useRef(false);
  const runtimeHealthRef = React.useRef<RuntimeHealthSnapshot | null>(null);
  const reloadTrackerRef = React.useRef<RuntimeReloadTracker | null>(null);
  const reloadTimerRef = React.useRef<number | null>(null);
  // The target a pending backoff timer is aiming at, so a re-plan toward the same
  // target can keep the existing timer instead of resetting it.
  const pendingReloadTargetRef = React.useRef<string | null>(null);
  // The target version we last recorded a "retry cap reached" event for, so the
  // repeating version poll logs that milestone once per stuck deploy, not per poll.
  const retryCapVersionRef = React.useRef<string | null>(null);
  const retryAfterRef = React.useRef(0);
  const [runtimeFrame, setRuntimeFrame] = React.useState<RuntimeFrame | null>(null);
  const [runtimeVisible, setRuntimeVisible] = React.useState(false);
  const [presentation, setPresentation] = React.useState<SlideshowPresentation | null>(null);
  const [runtimeVersion, setRuntimeVersion] = React.useState(BUILD_VERSION);
  const runtimeVersionRef = React.useRef(BUILD_VERSION);
  const [codeStatus, setCodeStatus] = React.useState<CodeStatus>("checking");
  const [isOnline, setIsOnline] = React.useState(true);
  const [diagnosticsOpen, setDiagnosticsOpen] = React.useState(false);
  // Whether the corner pill is shown at all. Read after mount rather than during
  // render: this document is prerendered, and reading storage inline would
  // hydrate into a mismatch. Starts hidden, which is also the honest first paint
  // — a pill that appeared a moment after load would be its own distraction.
  const [statusPillVisible, setStatusPillVisible] = React.useState(false);
  const [wakePromptAcknowledged, setWakePromptAcknowledged] = React.useState(false);
  const [autoWakeDelayPassed, setAutoWakeDelayPassed] = React.useState(false);
  const [lastCheckedAt, setLastCheckedAt] = React.useState<Date | null>(null);
  const [pageVisible, setPageVisible] = React.useState(true);
  const [wakeLossCount, setWakeLossCount] = React.useState(0);
  const [lastWakeLossAt, setLastWakeLossAt] = React.useState<Date | null>(null);
  const [eventHistory, setEventHistory] = React.useState<ShellLogEntry[]>([]);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const diagnosticsNow = useDiagnosticsClock(statusPillVisible && diagnosticsOpen && historyOpen);
  const [copiedDiagnostics, setCopiedDiagnostics] = React.useState(false);
  const copiedTimerRef = React.useRef<number | null>(null);
  // iPadOS can repaint its opaque PWA status-bar backing from the root
  // document when a screen wake lock is acquired. Mark the document before
  // paint so the shell's black canvas reaches that system-owned edge too.
  useSafeLayoutEffect(() => {
    document.documentElement.dataset.slideshowShell = "";
    return () => {
      delete document.documentElement.dataset.slideshowShell;
    };
  }, []);
  React.useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );
  // When this session started, for the copied report. Taken once, in a lazy
  // initialiser, and never set again — so it never triggers a render.
  const [sessionStart] = React.useState(() => Date.now());
  // The live state as last mirrored into storage, so the heartbeat can re-stamp
  // it without depending on (and re-subscribing to) every state value.
  const statusRef = React.useRef<ShellStatusSnapshot | null>(null);
  // The last runtime build we recorded as skewed, so the per-photo re-post of the
  // ready message during a stuck deploy records "version skew" once per episode
  // rather than on every advance.
  const lastSkewVersionRef = React.useRef<string | null>(null);
  const {
    isSupported: isWakeLockSupported,
    isActive: isWakeLockActive,
    status: wakeStatus,
    ref: wakeRef,
    acquire: acquireWakeLock,
    subscribe: subscribeWakeEvents,
  } = useWakeLock(false);
  const autoWakeSettled = autoWakeDelayPassed && wakeStatus !== "requesting";
  const prevWakeActiveRef = React.useRef(isWakeLockActive);
  // Whether a loss is currently outstanding, so a later true transition is
  // logged as a genuine "re-acquired after loss" rather than the initial acquire.
  const hadWakeLossRef = React.useRef(false);

  React.useEffect(() => {
    runtimeSearchRef.current = window.location.search;
    setRuntimeFrame({ src: buildSlideshowRuntimeUrl(runtimeSearchRef.current), generation: 0 });
    setIsOnline(navigator.onLine);
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setAutoWakeDelayPassed(true), AUTO_WAKE_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Track document visibility so the sustained-loss detector does not count a
  // backgrounded page (whose lock is inactive by design) as a wake-lock loss,
  // and record each hidden/visible transition to the timeline.
  const prevVisibleRef = React.useRef(true);
  React.useEffect(() => {
    const syncVisibility = () => {
      const visible = document.visibilityState === "visible";
      setPageVisible(visible);
      if (visible !== prevVisibleRef.current) {
        prevVisibleRef.current = visible;
        setEventHistory(
          appendShellEvent({ category: "visibility", type: visible ? "visible" : "hidden" }),
        );
      }
    };
    prevVisibleRef.current = document.visibilityState === "visible";
    setPageVisible(prevVisibleRef.current);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  // Heartbeat gap forensics. Every 60s overwrite ONE rolling storage key with the
  // current time — deliberately WITHOUT setState, so a days-long kiosk never
  // re-renders per beat. On mount and on every return to visibility, compare the
  // last persisted beat against now. Check before EVERY write: a resumed interval
  // can run before visibilitychange. A gap is evidence of an execution pause,
  // not proof of device sleep (suspension and a stalled main thread look alike).
  React.useEffect(() => {
    const recordGapIfAny = () => {
      const now = Date.now();
      const gap = detectHeartbeatGap(readHeartbeat(), now);
      if (gap !== null) {
        setEventHistory(appendShellEvent({ category: "gap", type: "gap", durationMs: gap }, now));
      }
      writeHeartbeat(now);
    };
    // Mount check reads the PRE-relaunch beat before the interval overwrites it.
    recordGapIfAny();
    const beat = window.setInterval(() => {
      const now = Date.now();
      recordGapIfAny();
      // Re-stamp the mirrored status too: a kiosk can run for hours without a
      // single state change, and a snapshot frozen at launch would read to the
      // report page as hours-stale rather than as steady.
      // Kept in the ref as well as in storage: the runtime's health report
      // writes the ref back every 15 seconds, and a stamp that lived only in
      // storage was overwritten by the time of the last state change.
      if (statusRef.current) {
        statusRef.current = { ...statusRef.current, at: now };
        writeShellStatus(statusRef.current);
      }
    }, HEARTBEAT_INTERVAL_MS);
    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        recordGapIfAny();
      }
    };
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      window.clearInterval(beat);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, []);

  // Load the persisted event timeline once on mount so an overnight incident is
  // still readable the morning after a relaunch.
  React.useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- storage is read after hydration: this page is prerendered, where it does not exist
    setEventHistory(readShellLog());
  }, []);

  // Subscribe to the hook's internal outcomes (re-acquire failures, cap
  // reached/decayed) — the only wake facts the shell cannot see from isActive —
  // and append each to the persistent log.
  React.useEffect(() => {
    return subscribeWakeEvents((event, details) => {
      setEventHistory(appendShellEvent({ category: "wake", type: event, ...details }));
    });
  }, [subscribeWakeEvents]);

  // Record wake-lock losses for the diagnostics panel so the next field report
  // is debuggable. Count only a true→false transition while the page is
  // visible — a backgrounding turns the lock off deliberately and is not a loss.
  // The paired false→true transition (only after a real loss) records a
  // re-acquisition, so the persistent log shows the full lost/regained cycle.
  React.useEffect(() => {
    const wasActive = prevWakeActiveRef.current;
    prevWakeActiveRef.current = isWakeLockActive;
    if (wasActive === isWakeLockActive) {
      return;
    }
    if (!isWakeLockActive && document.visibilityState === "visible") {
      // oxlint-disable-next-line react/set-state-in-effect -- a loss is judged by page visibility at the moment the lock drops, and is written to storage
      setWakeLossCount((count) => count + 1);
      setLastWakeLossAt(new Date());
      hadWakeLossRef.current = true;
      setEventHistory(appendShellEvent({ category: "wake", type: "lost" }));
    } else if (isWakeLockActive && hadWakeLossRef.current) {
      hadWakeLossRef.current = false;
      setEventHistory(appendShellEvent({ category: "wake", type: "acquired" }));
    }
  }, [isWakeLockActive]);

  // Mirror the live state for `/slideshow/diagnostics`, which runs as its own
  // document (it replaces this one, or sits in a second window) and so cannot
  // see this tree. Storage is the only channel between them. The code status is
  // stored already-labelled so the report page needs none of this file's
  // vocabulary.
  React.useEffect(() => {
    const snapshot: ShellStatusSnapshot = {
      at: Date.now(),
      sessionStart,
      shellVersion: BUILD_VERSION,
      runtimeVersion,
      codeStatus: codeStatusLabel(codeStatus),
      online: isOnline,
      wake: { supported: isWakeLockSupported, active: isWakeLockActive, losses: wakeLossCount },
      ...(runtimeHealthRef.current ? { runtimeHealth: runtimeHealthRef.current } : {}),
    };
    statusRef.current = snapshot;
    writeShellStatus(snapshot);
  }, [
    codeStatus,
    isOnline,
    isWakeLockActive,
    isWakeLockSupported,
    runtimeVersion,
    sessionStart,
    wakeLossCount,
  ]);

  // A lock lost long after the launch tap must bring the one-tap gate back, but
  // only on a SUSTAINED loss — a brief blip while the hook re-acquires must not
  // re-surface it. Arm a timer while the lock stays off (settled and visible);
  // it is cleared the moment the lock returns, the page hides, or we unmount.
  // Acknowledging the gate is itself a fresh user interaction, so it is a
  // dependency here: dismissing restarts the window, buying a full 60s before
  // the gate can reappear (and moving the wake-failure e2e's flake horizon from
  // settle+60s to dismissal+60s).
  React.useEffect(() => {
    if (!isWakeLockSupported || !autoWakeSettled || isWakeLockActive || !pageVisible) {
      return;
    }
    const timer = window.setTimeout(() => setWakePromptAcknowledged(false), WAKE_LOSS_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [isWakeLockSupported, autoWakeSettled, isWakeLockActive, pageVisible, wakePromptAcknowledged]);

  // A pointer gesture on the SHELL CHROME (the diagnostics control, the wake
  // gate, and any letterbox margin around the frame) while the lock is off is a
  // chance to acquire it, since Safari grants wake locks under user activation
  // where it rejects a gesture-free request. This window listener does NOT see
  // taps inside the runtime iframe — those never bubble to the parent window;
  // the runtime forwards its own gestures via SLIDESHOW_WAKE_REQUEST_MESSAGE,
  // which covers the main slideshow surface. Passive, no visual change, removed
  // once active.
  React.useEffect(() => {
    if (!isWakeLockSupported || isWakeLockActive) {
      return;
    }
    const handlePointerDown = () => {
      void acquireWakeLock();
    };
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [isWakeLockSupported, isWakeLockActive, acquireWakeLock]);

  const clearPendingReload = React.useCallback(() => {
    if (reloadTimerRef.current !== null) {
      window.clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = null;
    }
    pendingReloadTargetRef.current = null;
  }, []);

  const reloadRuntime = React.useCallback((buildVersion: string, reason: CodeReloadReason) => {
    runtimeReadyRef.current = false;
    runtimeHealthRef.current = null;
    setRuntimeVisible(false);
    setCodeStatus("reloading");
    setEventHistory(
      appendShellEvent({ category: "code", type: "reload", version: buildVersion, reason }),
    );
    setRuntimeFrame((current) => ({
      src: buildSlideshowRuntimeUrl(runtimeSearchRef.current, buildVersion),
      generation: (current?.generation ?? -1) + 1,
    }));
  }, []);

  // Reboot the runtime frame toward a target build under a per-target retry cap
  // and escalating backoff, so a version the served bundle can never satisfy
  // (CDN skew, a stale cached document, or a frame that never loads) stops
  // rebooting the slideshow forever. Shared by the version poll and the
  // readiness-recovery path. The attempt budget is spent only when a reload
  // actually runs, and a re-plan toward a target that already has a pending
  // timer keeps that timer rather than resetting it — otherwise a kiosk waking
  // several times inside one backoff window would burn the whole budget without
  // a single frame ever reloading.
  const attemptRuntimeReload = React.useCallback(
    (targetVersion: string, reason: CodeReloadReason) => {
      if (reloadTrackerRef.current?.targetVersion !== targetVersion) {
        retryAfterRef.current = 0;
      }
      if (retryAfterRef.current && Date.now() >= retryAfterRef.current) {
        reloadTrackerRef.current = null;
        retryAfterRef.current = 0;
      }
      const plan = planRuntimeReload(targetVersion, reloadTrackerRef.current);
      if (!plan.shouldReload) {
        // Budget exhausted — pause this burst, not recovery forever. Record
        // the cap once per target: the version poll keeps re-planning the same
        // exhausted target every few minutes, and an unguarded append would flood
        // the timeline out of every other event over a night.
        clearPendingReload();
        if (!retryAfterRef.current) retryAfterRef.current = Date.now() + RUNTIME_RETRY_COOLDOWN_MS;
        setCodeStatus("retry");
        if (retryCapVersionRef.current !== targetVersion) {
          retryCapVersionRef.current = targetVersion;
          setEventHistory(appendShellEvent({ category: "code", type: "retry-cap-reached" }));
        }
        return;
      }
      if (plan.delayMs === 0) {
        // Immediate reload: cancel any pending timer and count this execution.
        clearPendingReload();
        reloadTrackerRef.current = recordRuntimeReload(targetVersion, reloadTrackerRef.current);
        reloadRuntime(targetVersion, reason);
        return;
      }
      // Backoff. Keep an existing timer toward the same target untouched so
      // repeated re-plans neither reset the delay nor spend the budget, but
      // still reflect the pending retry in diagnostics — checkForCodeUpdate
      // optimistically sets "checking" before this call, and without this the
      // status would read as an in-flight check that already finished.
      if (reloadTimerRef.current !== null && pendingReloadTargetRef.current === targetVersion) {
        setCodeStatus("retry");
        return;
      }
      clearPendingReload();
      setCodeStatus("retry");
      pendingReloadTargetRef.current = targetVersion;
      reloadTimerRef.current = window.setTimeout(() => {
        reloadTimerRef.current = null;
        pendingReloadTargetRef.current = null;
        // The attempt is counted here, at actual execution, not when planned.
        reloadTrackerRef.current = recordRuntimeReload(targetVersion, reloadTrackerRef.current);
        reloadRuntime(targetVersion, reason);
      }, plan.delayMs);
    },
    [clearPendingReload, reloadRuntime],
  );

  React.useEffect(
    () => () => {
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
      }
    },
    [],
  );

  // A deliberate user gesture (the diagnostics "Reload slideshow" button) always
  // reloads, bypassing the retry budget cap — but it must still cancel a pending
  // backoff timer (otherwise that timer later fires a spurious back-to-back
  // second reload) and record the attempt, same as every other reload path.
  const reloadRuntimeManually = React.useCallback(() => {
    const targetVersion = latestVersionRef.current;
    clearPendingReload();
    reloadTrackerRef.current = recordRuntimeReload(targetVersion, reloadTrackerRef.current);
    reloadRuntime(targetVersion, "manual");
  }, [clearPendingReload, reloadRuntime]);

  // Serialise a full diagnostics report ON DEMAND (built only here, retained
  // nowhere) and copy it to the clipboard so a field report is one tap away. The
  // device/runtime context is read transiently; the payload is the event
  // timeline plus current status. Clipboard write falls back to the hidden
  // textarea + execCommand path used elsewhere in the slideshow for browsers
  // without the async Clipboard API.
  const copyDiagnostics = React.useCallback(async () => {
    const payload = serialiseDiagnostics({
      now: Date.now(),
      sessionStart,
      buildVersion: BUILD_VERSION,
      runtimeVersion: runtimeVersionRef.current,
      ...(runtimeHealthRef.current ? { runtimeHealth: runtimeHealthRef.current } : {}),
      codeStatus,
      wake: {
        supported: isWakeLockSupported,
        active: isWakeLockActive,
        losses: wakeLossCount,
      },
      online: isOnline,
      device: {
        userAgent: navigator.userAgent,
        standalone:
          typeof window.matchMedia === "function" &&
          window.matchMedia("(display-mode: standalone)").matches,
        screen: {
          width: window.screen?.width ?? 0,
          height: window.screen?.height ?? 0,
        },
        devicePixelRatio: window.devicePixelRatio ?? 1,
      },
      log: readShellLog(),
    });
    try {
      await copyToClipboard(payload);
      setCopiedDiagnostics(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedDiagnostics(false);
      }, 1800);
    } catch (error) {
      console.error("Failed to copy slideshow diagnostics", error);
    }
  }, [codeStatus, isOnline, isWakeLockActive, isWakeLockSupported, sessionStart, wakeLossCount]);

  // Recover a frame that never reports it is ready — e.g. a first-ever visit
  // whose runtime request failed transiently, where the version poll cannot
  // help because the advertised and running versions already match. Each new
  // generation gets one readiness deadline; missing it triggers a capped,
  // backed-off reload toward the version we intend to run.
  // A healthy first photograph is not a perpetual health certificate. Only
  // runtimes speaking the health protocol get this lease; old runtimes retain
  // the existing initial-readiness/version recovery contract.
  React.useEffect(() => {
    let lastCheck = Date.now();
    let resumeGraceUntil = 0;
    const resume = () => {
      resumeGraceUntil = Date.now() + RUNTIME_HEALTH_TIMEOUT_MS;
    };
    const check = () => {
      const now = Date.now();
      const executionGap = now - lastCheck > RUNTIME_HEARTBEAT_MS * 2;
      lastCheck = now;
      if (document.visibilityState !== "visible") {
        resume();
        return;
      }
      // The parent's interval may resume before the child's timer or the
      // browser's visibility event. Allow both documents time to catch up.
      if (executionGap) resume();
      if (now < resumeGraceUntil || !runtimeReadyRef.current || !runtimeHealthRef.current) return;
      if (runtimeHealthFailure(runtimeHealthRef.current, now)) {
        runtimeReadyRef.current = false;
        setRuntimeVisible(false);
        attemptRuntimeReload(latestVersionRef.current, "runtime-unresponsive");
      }
    };
    const interval = window.setInterval(check, RUNTIME_HEARTBEAT_MS);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [attemptRuntimeReload]);

  const generation = runtimeFrame?.generation;
  React.useEffect(() => {
    if (generation === undefined || runtimeReadyRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (runtimeReadyRef.current) {
        return;
      }
      attemptRuntimeReload(latestVersionRef.current, "runtime-timeout");
    }, RUNTIME_READY_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [generation, attemptRuntimeReload]);

  const checkForCodeUpdate = React.useCallback(async () => {
    if (checkRequestRef.current) {
      return;
    }
    if (!navigator.onLine) {
      setCodeStatus("offline");
      setIsOnline(false);
      return;
    }

    const controller = new AbortController();
    checkRequestRef.current = controller;
    setCodeStatus("checking");
    const deadline = window.setTimeout(() => controller.abort(), VERSION_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch("/version.json", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (checkRequestRef.current !== controller) return;
      if (!response.ok) {
        setCodeStatus("error");
        return;
      }

      const manifest = (await response.json()) as VersionManifest;
      if (checkRequestRef.current !== controller) return;
      const latestVersion = manifest.buildVersion?.trim();
      setIsOnline(true);
      setLastCheckedAt(new Date());
      if (!latestVersion) {
        setCodeStatus("error");
        return;
      }

      const reason: CodeReloadReason = serviceWorkerUpdatePendingRef.current
        ? "service-worker-update"
        : "build-update";
      serviceWorkerUpdatePendingRef.current = false;
      latestVersionRef.current = latestVersion;
      if (decideBuildUpdate(latestVersion, runtimeVersionRef.current)) {
        attemptRuntimeReload(latestVersion, reason);
        return;
      }
      if (runtimeReadyRef.current) {
        // Healthy: the running build matches the latest advertised one. Clear
        // any spent retry budget so a future update starts from a full count,
        // and cancel a pending backoff reload — the frame is fine, so a stale
        // timer would otherwise fire a spurious reboot.
        reloadTrackerRef.current = null;
        retryAfterRef.current = 0;
        // The stuck episode is over — allow the NEXT one toward the same
        // target to log its own retry-cap event rather than being deduped
        // against a night that ended weeks ago.
        retryCapVersionRef.current = null;
        clearPendingReload();
        setCodeStatus("current");
      } else {
        setCodeStatus(retryAfterRef.current ? "retry" : "loading");
        // The generation's one-shot deadline has already fired if its retry
        // budget is cooling down. The periodic check must revive that path.
        if (retryAfterRef.current && Date.now() >= retryAfterRef.current) {
          attemptRuntimeReload(latestVersion, "runtime-timeout");
        }
      }
    } catch (error) {
      if (checkRequestRef.current !== controller) return;
      console.error("Slideshow code update check failed", error);
      const online = navigator.onLine;
      setIsOnline(online);
      setCodeStatus(online ? "error" : "offline");
    } finally {
      window.clearTimeout(deadline);
      if (checkRequestRef.current === controller) checkRequestRef.current = null;
    }
  }, [attemptRuntimeReload, clearPendingReload]);

  React.useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- polls the server for a new build; the state records the response
    void checkForCodeUpdate();
    const interval = window.setInterval(() => {
      void checkForCodeUpdate();
    }, VERSION_POLL_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForCodeUpdate();
      }
    };
    const handleOnline = () => {
      setIsOnline(true);
      setEventHistory(appendShellEvent({ category: "network", type: "online" }));
      void checkForCodeUpdate();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setCodeStatus("offline");
      setEventHistory(appendShellEvent({ category: "network", type: "offline" }));
    };
    const handleServiceWorkerControllerChange = () => {
      serviceWorkerUpdatePendingRef.current = true;
      void checkForCodeUpdate();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    navigator.serviceWorker?.addEventListener(
      "controllerchange",
      handleServiceWorkerControllerChange,
    );
    return () => {
      const request = checkRequestRef.current;
      checkRequestRef.current = null;
      request?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      navigator.serviceWorker?.removeEventListener(
        "controllerchange",
        handleServiceWorkerControllerChange,
      );
    };
  }, [checkForCodeUpdate]);

  // The pill's preference is set on `/slideshow/diagnostics`, which replaces this
  // document rather than running beside it — storage is the only channel between
  // the two. Watched rather than read once, so a kiosk that has been running for
  // hours starts showing the pill the moment someone asks for it, and stops
  // again without a reload. `visibilitychange` covers the same-document case,
  // where the reader left for the report page and came back.
  React.useEffect(() => {
    const syncStatusPill = () => {
      const visible = readStatusPillVisible();
      setStatusPillVisible(visible);
      // Turning the pill off closes the panel with it, so turning it back on
      // later opens to the glance-sized pill rather than to whatever was
      // expanded when someone last hid it.
      if (!visible) {
        setDiagnosticsOpen(false);
      }
    };

    syncStatusPill();
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STATUS_PILL_STORAGE_KEY) {
        syncStatusPill();
      }
    };

    window.addEventListener("storage", handleStorage);
    document.addEventListener("visibilitychange", syncStatusPill);
    return () => {
      window.removeEventListener("storage", handleStorage);
      document.removeEventListener("visibilitychange", syncStatusPill);
    };
  }, []);

  React.useEffect(() => {
    const sendShellState = () => {
      frameRef.current?.contentWindow?.postMessage(
        {
          type: SLIDESHOW_SHELL_STATE_MESSAGE,
          isSupported: isWakeLockSupported,
          isActive: isWakeLockActive,
          sessionStart,
        },
        window.location.origin,
      );
    };
    const handleRuntimeMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frameRef.current?.contentWindow ||
        !isSlideshowRuntimeMessage(event.data)
      ) {
        return;
      }

      if (event.data.type === SLIDESHOW_EXIT_MESSAGE) {
        navigateTo("/");
        return;
      }
      if (event.data.type === SLIDESHOW_NAVIGATE_MESSAGE) {
        // A saved show replaces the child only. The shell retains the last
        // presented frame and its wake lock throughout the handover.
        if (event.data.href.startsWith("/slideshow/shell?")) {
          const url = new URL(event.data.href, window.location.origin);
          window.history.replaceState(window.history.state, "", url.href);
          runtimeSearchRef.current = url.search;
          reloadRuntimeManually();
          return;
        }
        navigateTo(event.data.href);
        return;
      }
      if (event.data.type === SLIDESHOW_WAKE_REQUEST_MESSAGE) {
        void acquireWakeLock();
        return;
      }

      const nextVersion = event.data.buildVersion.trim();
      if (event.data.health) {
        runtimeHealthRef.current = { at: Date.now(), health: event.data.health };
        if (statusRef.current) {
          // A report arriving is itself the slideshow reporting: stamp it.
          statusRef.current = {
            ...statusRef.current,
            at: runtimeHealthRef.current.at,
            runtimeHealth: runtimeHealthRef.current,
          };
          writeShellStatus(statusRef.current);
        }
      }
      if (typeof event.data.search === "string") {
        runtimeSearchRef.current = event.data.search;
        // The runtime applies a display or clip setting from the URL once and
        // drops it from its own address. This document's address is what a
        // reload of the shell boots from, so it lets go of them too — or the
        // reload would bring back a setting the toolbar has since changed.
        if (!hasOneShotSlideshowParams(event.data.search)) {
          const applied = stripAppliedSlideshowParams(window.location.href);
          if (applied !== window.location.href) {
            window.history.replaceState(window.history.state, "", applied);
          }
        }
      }
      runtimeVersionRef.current = nextVersion;
      setRuntimeVersion(nextVersion);
      if (event.data.presentation) {
        setPresentation(event.data.presentation);
        runtimeReadyRef.current = true;
        setRuntimeVisible(true);
      }
      if (!runtimeReadyRef.current) {
        setCodeStatus("loading");
        sendShellState();
        return;
      }
      if (nextVersion === latestVersionRef.current) {
        // The frame loaded the intended build: cancel any pending backoff reload
        // (e.g. a slow first load that reports ready mid-backoff) so a stale
        // timer cannot reboot it, and clear any spent retry budget. A ready
        // message reporting a DIFFERENT (stale) version must NOT cancel a
        // pending backoff timer — the runtime re-posts this message on every
        // photo advance, so during version skew the frame keeps reporting its
        // old version and an unconditional cancel here would suppress every
        // retry toward the version that is still outstanding.
        clearPendingReload();
        reloadTrackerRef.current = null;
        retryAfterRef.current = 0;
        lastSkewVersionRef.current = null;
        retryCapVersionRef.current = null;
      } else if (lastSkewVersionRef.current !== nextVersion) {
        // Newly-observed skew: the running frame is behind the advertised build.
        // The runtime re-posts this on every photo advance, so record it once per
        // episode rather than on every advance.
        lastSkewVersionRef.current = nextVersion;
        setEventHistory(
          appendShellEvent({ category: "code", type: "version-skew", version: nextVersion }),
        );
      }
      setCodeStatus(
        !navigator.onLine
          ? "offline"
          : nextVersion === latestVersionRef.current
            ? "current"
            : "retry",
      );
      sendShellState();
    };

    window.addEventListener("message", handleRuntimeMessage);
    sendShellState();
    return () => window.removeEventListener("message", handleRuntimeMessage);
  }, [
    acquireWakeLock,
    reloadRuntimeManually,
    clearPendingReload,
    isWakeLockActive,
    isWakeLockSupported,
    runtimeFrame?.generation,
    sessionStart,
  ]);

  const diagnosticsSummary = [
    isWakeLockActive ? "awake" : isWakeLockSupported ? "wake lock off" : "no wake lock",
    codeStatus === "current" ? `code ${shortVersion(runtimeVersion)}` : codeStatusLabel(codeStatus),
    isOnline ? "online" : "offline",
  ].join(", ");

  return (
    <main className={styles.shell}>
      <DocumentHead>
        <title>{formatPageTitle("Slideshow")}</title>
        <meta name="theme-color" content="#000000" />
      </DocumentHead>

      {presentation ? (
        <div
          className={styles.retainedPhoto}
          data-count={presentation.sources.length}
          data-cover={String(presentation.cover)}
          aria-hidden={runtimeVisible}
        >
          {presentation.sources.map((src, index) => (
            <img key={src} src={src} alt={index === 0 ? "Last displayed photograph" : ""} />
          ))}
        </div>
      ) : (
        <div className={styles.bootStatus} role="status">
          Starting slideshow…
        </div>
      )}
      {runtimeFrame ? (
        <iframe
          key={runtimeFrame.generation}
          ref={frameRef}
          className={styles.runtime}
          src={runtimeFrame.src}
          title="Slideshow"
          data-runtime-generation={runtimeFrame.generation}
          data-ready={String(runtimeVisible)}
          data-retained={String(presentation !== null)}
          aria-hidden={!runtimeVisible && presentation !== null}
          // `autoplay` lets the runtime play a clip with sound where the
          // platform permits it; its slides start muted regardless, because a
          // kiosk has no gesture to unlock audio with.
          // Semicolons matter: a space reads "autoplay" as an origin allowed to go
          // fullscreen, which left this frame unable to.
          allow="fullscreen; autoplay"
          allowFullScreen
        />
      ) : null}

      {autoWakeSettled && isWakeLockSupported && !isWakeLockActive && !wakePromptAcknowledged ? (
        <button
          type="button"
          className={styles.wakeGate}
          aria-label="Keep slideshow awake"
          onClick={() => {
            void acquireWakeLock().then(() => {
              setWakePromptAcknowledged(Boolean(wakeRef.current && !wakeRef.current.released));
            });
          }}
        >
          <span className={styles.wakeGateDot} aria-hidden="true" />
          Screen may lock · Retry
        </button>
      ) : null}

      <section
        className={styles.diagnostics}
        role="group"
        aria-label="Slideshow diagnostics"
        data-open={String(diagnosticsOpen)}
        data-code-status={codeStatus}
        data-wake-settled={String(autoWakeSettled)}
      >
        {/* Opt-in, and off by default: the slideshow is something to look at,
            and a build hash with a wake-lock dot floating over the photos is
            instrumentation. The enclosing group stays mounted either way — its
            `data-wake-settled` is how the report page and the e2e tests learn
            that the automatic wake attempt has finished. */}
        {statusPillVisible ? (
          <>
            <button
              type="button"
              className={styles.diagnosticsToggle}
              aria-expanded={diagnosticsOpen}
              aria-label="Slideshow diagnostics"
              title={diagnosticsSummary}
              onClick={() => setDiagnosticsOpen((current) => !current)}
            >
              <span
                className={[
                  styles.statusDot,
                  isWakeLockActive ? styles.statusGood : styles.statusWarn,
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-hidden="true"
              />
              <span className={styles.diagnosticsCompactLabel}>
                {codeStatus === "current"
                  ? shortVersion(runtimeVersion)
                  : codeStatusLabel(codeStatus)}
              </span>
              <span className={styles.networkLabel}>{isOnline ? "Online" : "Offline"}</span>
            </button>

            <div className={styles.diagnosticsPanel} hidden={!diagnosticsOpen}>
              <div className={styles.diagnosticRow}>
                <span>Screen</span>
                <strong>
                  {isWakeLockActive
                    ? "Screen awake"
                    : isWakeLockSupported
                      ? "Wake lock off"
                      : "Unavailable"}
                </strong>
              </div>
              <div className={styles.diagnosticRow}>
                <span>Code</span>
                <strong>{codeStatusLabel(codeStatus)}</strong>
              </div>
              <div className={styles.diagnosticRow}>
                <span>Network</span>
                <strong>{isOnline ? "Online" : "Offline"}</strong>
              </div>
              <div className={styles.diagnosticRow}>
                <span>Wake losses</span>
                <strong>{wakeLossCount}</strong>
              </div>
              {lastWakeLossAt ? (
                <div className={styles.versionRow}>
                  last loss {lastWakeLossAt.toLocaleTimeString("en-GB")}
                </div>
              ) : null}
              <div className={styles.versionRow} title={runtimeVersion}>
                runtime {shortVersion(runtimeVersion)} · shell {shortVersion(BUILD_VERSION)}
              </div>
              {lastCheckedAt ? (
                <div className={styles.versionRow}>
                  checked {lastCheckedAt.toLocaleTimeString("en-GB")}
                </div>
              ) : null}
              {eventHistory.length > 0 ? (
                <details
                  className={styles.wakeHistory}
                  onToggle={(event) => {
                    const open = event.currentTarget.open;
                    setHistoryOpen(open);
                    // Event storage is read on opening, not on each clock tick.
                    if (open) {
                      setEventHistory(readShellLog());
                    }
                  }}
                >
                  <summary>Event history</summary>
                  <ul className={styles.wakeHistoryList}>
                    {eventHistory
                      .slice(-10)
                      .reverse()
                      .map((entry, index) => (
                        <li
                          key={`${entry.at}-${index}`}
                          className={styles.wakeHistoryItem}
                          data-category={entry.category}
                        >
                          <span>{describeShellEvent(entry)}</span>
                          <SlideshowEventTime entry={entry} now={diagnosticsNow} />
                        </li>
                      ))}
                  </ul>
                </details>
              ) : null}
              <div className={styles.diagnosticActions}>
                {isWakeLockSupported && !isWakeLockActive ? (
                  <button
                    type="button"
                    className={styles.wakeAction}
                    onClick={() => void acquireWakeLock()}
                  >
                    Keep screen awake
                  </button>
                ) : null}
                <button type="button" onClick={() => void checkForCodeUpdate()}>
                  Check for code update
                </button>
                <button type="button" onClick={reloadRuntimeManually}>
                  Reload slideshow
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Reload the slideshow shell to update screen-lock handling? The screen lock will be requested again after reopening.",
                      )
                    ) {
                      navigateTo(buildSlideshowShellUrl(runtimeSearchRef.current));
                    }
                  }}
                >
                  Update slideshow shell
                </button>
                <button
                  type="button"
                  className={styles.copyAction}
                  onClick={() => void copyDiagnostics()}
                >
                  {copiedDiagnostics ? "Copied" : "Copy diagnostics"}
                </button>
                {/* The same evidence at document size, for reading on a tablet
                  rather than squinting at this corner overlay. */}
                <AppLink
                  className={styles.reportLink}
                  href="/slideshow/diagnostics"
                  onClick={(event) => {
                    if (isModifiedClick(event)) return;
                    // Tell the report what to come back to: the album filter
                    // and topic live only in the slideshow's query.
                    event.preventDefault();
                    navigateTo(buildSlideshowDiagnosticsHref(runtimeSearchRef.current));
                  }}
                >
                  Open full report
                </AppLink>
              </div>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
};

export default SlideshowShellScreen;
