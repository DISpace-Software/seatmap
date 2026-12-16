import { tenantStorageKey } from "../../config/tenantRuntime";
import React from "react";
import CofeinAdminHallNavigation from "./CofeinAdminHallNavigation";
import { clampCofeinCamera } from "../../domain/floorPlans/cofeinCamera";
import {
  ADMIN_MAP_CAMERA,
  ADMIN_MAP_WORLD,
  getAdminMapZone,
} from "../../domain/adminMap/mapConfig";
import {
  clampCamera,
  focusCameraOnWorldPoint,
  pinchCamera,
  preserveWorldCenter,
  zoomCameraAt,
} from "../../domain/adminMap/mapCamera";
import {
  isTabletMapViewport,
  shouldStartMapGesture,
  shouldUseNativeMapFullscreen,
} from "../../domain/adminMap/mapInteraction";

const cameraStorageKey = () => tenantStorageKey("casa-admin-unified-map-camera");
const INTERACTIVE_MAP_SELECTOR = "button, a, input, select, textarea, [role='button'], [data-map-keep-open='true']";

function readSavedCamera(storageKey = cameraStorageKey()) {
  if (!ADMIN_MAP_CAMERA.persistCamera || typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey) || "null");
    return Number.isFinite(value?.x) && Number.isFinite(value?.y) && Number.isFinite(value?.scale)
      ? value
      : null;
  } catch {
    return null;
  }
}

export default function UnifiedMapViewport({
  children,
  geometry,
  zones,
  activeZone,
  onZoneChange,
  focusTarget,
  onBackgroundClick,
  overlay,
  hud,
  expandedControls,
  autoExpand = false,
  onExitExpanded,
  language = "bg",
  viewMode = "scroll",
  onViewModeChange,
  storageNamespace,
  surfaceClassName = "",
  minimumScale,
  detailViews,
  hallNavigation = false,
  hallTables,
  activeDetailView,
  onDetailViewChange,
  selectionSummary,
}) {
  const world = geometry?.world || ADMIN_MAP_WORLD;
  const minScale = minimumScale ?? ADMIN_MAP_CAMERA.minScale;
  const storageKey = storageNamespace ? tenantStorageKey(`admin-map-camera:${storageNamespace}`) : cameraStorageKey();
  const getZone = React.useCallback(id => {
    const zone = geometry?.zones.find(item => item.id === id) || geometry?.zones[0];
    if (zone) return { ...zone, ...geometry.views?.[zone.viewId], id: zone.id };
    return !geometry ? getAdminMapZone(id) : { x: 0, y: 0, ...world };
  }, [geometry, world]);
  const shellRef = React.useRef(null);
  const viewportRef = React.useRef(null);
  const worldRef = React.useRef(null);
  const [initialCamera] = React.useState(() => readSavedCamera(storageKey) || { x: 0, y: 0, scale: 1 });
  const cameraRef = React.useRef(initialCamera);
  const viewportSizeRef = React.useRef({ width: 1, height: 1 });
  const pointersRef = React.useRef(new Map());
  const gestureRef = React.useRef(null);
  const animationRef = React.useRef(0);
  const pendingCameraRef = React.useRef(null);
  const wheelEndTimerRef = React.useRef(0);
  const movedRef = React.useRef(false);
  const initializedRef = React.useRef(false);
  const exitNotifiedRef = React.useRef(false);
  const onExitExpandedRef = React.useRef(onExitExpanded);
  const [selectedDetailId, setSelectedDetailId] = React.useState("all");
  const [scaleLabel, setScaleLabel] = React.useState(initialCamera.scale);
  const [isExpanded, setIsExpanded] = React.useState(() => Boolean(autoExpand));
  const useNativeFullscreen = typeof window !== "undefined"
    && shouldUseNativeMapFullscreen(window.navigator);
  const focusKey = focusTarget?.key;
  const focusX = focusTarget?.x;
  const focusY = focusTarget?.y;
  const focusScale = focusTarget?.scale;
  const appliedFocusRef = React.useRef("");
  const detailBoundsRef = React.useRef(activeDetailView);
  const activeDetailId = activeDetailView?.id;
  React.useLayoutEffect(() => { detailBoundsRef.current = activeDetailView; }, [activeDetailView]);

  React.useEffect(() => {
    onExitExpandedRef.current = onExitExpanded;
  }, [onExitExpanded]);

  const closeExpanded = React.useCallback(() => {
    if (exitNotifiedRef.current) return;
    exitNotifiedRef.current = true;
    setIsExpanded(false);
    onExitExpandedRef.current?.();
  }, []);

  const applyCamera = React.useCallback((nextCamera, { animate = false, persist = true } = {}) => {
    const bounds = detailBoundsRef.current;
    const viewport = viewportSizeRef.current;
    const scopedMinimum = hallNavigation && bounds ? Math.max(minScale, Math.min((viewport.width - 32) / bounds.width, (viewport.height - 32) / bounds.height)) : minScale;
    const scaled = { ...nextCamera, scale: Math.min(ADMIN_MAP_CAMERA.maxScale, Math.max(scopedMinimum, nextCamera.scale)) };
    const camera = hallNavigation && bounds
      ? clampCofeinCamera(scaled, viewport, world, bounds, true, 16)
      : clampCamera(scaled, viewport, world, ADMIN_MAP_CAMERA.panOverscan);
    cameraRef.current = camera;
    if (worldRef.current) {
      worldRef.current.style.transition = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "transform 260ms cubic-bezier(.22,.8,.3,1)"
        : "none";
      // Counterbalance zoom for a readable digit without redrawing the map on pan.
      const badgeScale = Math.min(3.2, Math.max(0.74, 0.94 / camera.scale)).toFixed(2);
      if (worldRef.current.style.getPropertyValue("--map-count-scale") !== badgeScale)
        worldRef.current.style.setProperty("--map-count-scale", badgeScale);
      const zoom = camera.scale.toFixed(2);
      if (worldRef.current.dataset.labelZoom !== zoom) worldRef.current.dataset.labelZoom = zoom;
      worldRef.current.toggleAttribute("data-compact-tables", !hallNavigation && camera.scale < 0.72);
      worldRef.current.style.transform = `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.scale})`;
    }
    if (animate || persist) setScaleLabel(camera.scale);
    if (persist && ADMIN_MAP_CAMERA.persistCamera) {
      window.localStorage.setItem(storageKey, JSON.stringify(camera));
    }
  }, [world, minScale, storageKey, hallNavigation]);

  const fitToBounds = React.useCallback((bounds, animate = true) => {
    const viewport = viewportSizeRef.current;
    const padding = hallNavigation ? 16 : viewport.width < 640 ? 22 : ADMIN_MAP_CAMERA.fitPadding;
    const availableWidth = Math.max(1, viewport.width - padding * 2);
    const availableHeight = Math.max(1, viewport.height - padding * 2);
    const scale = Math.min(
      ADMIN_MAP_CAMERA.maxScale,
      Math.max(minScale, Math.min(availableWidth / bounds.width, availableHeight / bounds.height))
    );
    applyCamera({
      x: (viewport.width - bounds.width * scale) / 2 - bounds.x * scale,
      y: (viewport.height - bounds.height * scale) / 2 - bounds.y * scale,
      scale,
    }, { animate });
  }, [applyCamera, minScale, hallNavigation]);

  const fitToMap = React.useCallback((animate = true) => {
    fitToBounds({ x: 0, y: 0, width: world.width, height: world.height }, animate);
  }, [fitToBounds, world.width, world.height]);

  const fitToCurrentView = React.useCallback((animate = true) => {
    if (hallNavigation && detailBoundsRef.current) {
      fitToBounds(detailBoundsRef.current, animate);
      return;
    }
    if (viewMode === "section" || (autoExpand && !hallNavigation && zones.length === 1)) {
      fitToBounds(getZone(activeZone), animate);
      return;
    }
    fitToMap(animate);
  }, [activeZone, fitToBounds, fitToMap, viewMode, getZone, hallNavigation, autoExpand, zones.length]);

  const focusZone = React.useCallback((zoneId) => {
    const zone = getZone(zoneId);
    onZoneChange?.(zone.id);
    setSelectedDetailId("");
    fitToBounds(zone, true);
  }, [fitToBounds, onZoneChange, getZone]);

  React.useEffect(() => {
    if (!focusKey || !Number.isFinite(focusX) || !Number.isFinite(focusY)) {
      appliedFocusRef.current = "";
      return;
    }
    const request = `${focusKey}:${focusX}:${focusY}:${focusScale || ""}`;
    // A mode change fits its new camera bounds without re-focusing an already
    // selected reservation. A new table click still carries a new focus key.
    if (hallNavigation && appliedFocusRef.current === request) return;
    appliedFocusRef.current = request;
    const viewport = viewportSizeRef.current;
    const isTablet = typeof window !== "undefined"
      && isTabletMapViewport(viewport, window.navigator);
    const preferredScale = isTablet
      ? ADMIN_MAP_CAMERA.tabletFocusScale
      : viewport.width < 700 ? 0.65 : 0.7;
    const scale = Math.min(
      ADMIN_MAP_CAMERA.maxScale,
      Math.max(minScale, focusScale || preferredScale)
    );
    applyCamera(
      focusCameraOnWorldPoint(
        { x: focusX, y: focusY },
        viewport,
        scale,
        minScale,
        ADMIN_MAP_CAMERA.maxScale
      ),
      { animate: true }
    );
  }, [applyCamera, focusKey, focusScale, focusX, focusY, minScale, hallNavigation]);

  const zoomAtCenter = React.useCallback((direction) => {
    const viewport = viewportSizeRef.current;
    applyCamera(zoomCameraAt(
      cameraRef.current,
      { x: viewport.width / 2, y: viewport.height / 2 },
      cameraRef.current.scale + direction * ADMIN_MAP_CAMERA.zoomStep,
      minScale,
      ADMIN_MAP_CAMERA.maxScale
    ), { animate: true });
  }, [applyCamera, minScale]);

  React.useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;

    const observer = new ResizeObserver(([entry]) => {
      const next = { width: entry.contentRect.width, height: entry.contentRect.height };
      const previous = viewportSizeRef.current;
      viewportSizeRef.current = next;
      if (!initializedRef.current) {
        initializedRef.current = true;
        if (!hallNavigation && readSavedCamera(storageKey)) applyCamera(cameraRef.current, { persist: false });
        else if (!hallNavigation && autoExpand && next.width <= 1366) fitToBounds(getZone(activeZone), false);
        else fitToCurrentView(false);
      } else if (hallNavigation) {
        fitToCurrentView(false);
      } else {
        applyCamera(preserveWorldCenter(cameraRef.current, previous, next), { persist: false });
      }
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [applyCamera, fitToCurrentView, storageKey, hallNavigation, autoExpand, activeZone, fitToBounds, getZone]);

  React.useLayoutEffect(() => {
    if (hallNavigation && initializedRef.current) fitToCurrentView(true);
  }, [activeDetailId, activeZone, hallNavigation, fitToCurrentView]);

  React.useEffect(() => {
    if (!initializedRef.current || hallNavigation || viewMode !== "section") return;
    fitToBounds(getZone(activeZone), true);
  }, [activeZone, fitToBounds, viewMode, getZone, hallNavigation]);

  React.useEffect(() => () => {
    window.cancelAnimationFrame(animationRef.current);
    window.clearTimeout(wheelEndTimerRef.current);
  }, []);

  React.useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== "Escape" || !isExpanded) return;
      if (document.fullscreenElement) {
        document.exitFullscreen?.().finally(closeExpanded);
        return;
      }
      closeExpanded();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeExpanded, isExpanded]);

  React.useEffect(() => {
    if (!isExpanded) return undefined;
    const previousOverflow = document.body.style.overflow;
    const previousOverscrollBehavior = document.body.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscrollBehavior;
    };
  }, [isExpanded]);

  React.useLayoutEffect(() => {
    if (!isExpanded || useNativeFullscreen) return undefined;
    const dialog = shellRef.current;
    if (!dialog) return undefined;

    try {
      if (!dialog.open && typeof dialog.showModal === "function") dialog.showModal();
      else if (!dialog.open) dialog.setAttribute("open", "");
    } catch {
      // Older WebKit versions still display an open dialog, even when the
      // modal top-layer API is unavailable.
      dialog.setAttribute("open", "");
    }

    return () => {
      if (dialog.open) dialog.close?.();
    };
  }, [isExpanded, useNativeFullscreen]);

  const scheduleCamera = React.useCallback((camera) => {
    cameraRef.current = camera;
    pendingCameraRef.current = camera;
    if (animationRef.current) return;

    animationRef.current = window.requestAnimationFrame(() => {
      animationRef.current = 0;
      const pendingCamera = pendingCameraRef.current;
      pendingCameraRef.current = null;
      if (pendingCamera) applyCamera(pendingCamera, { persist: false });
    });
  }, [applyCamera]);

  React.useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;

    const handleNativeWheel = (event) => {
      event.preventDefault();
      const isTrackpadPan =
        !event.ctrlKey &&
        !event.metaKey &&
        (Math.abs(event.deltaX) > 0 || (event.deltaMode === 0 && Math.abs(event.deltaY) < 50));

      let camera;
      if (isTrackpadPan) {
        camera = {
          ...cameraRef.current,
          x: cameraRef.current.x - event.deltaX,
          y: cameraRef.current.y - event.deltaY,
        };
      } else {
        const rect = viewport.getBoundingClientRect();
        const factor = Math.exp(-event.deltaY * 0.0015);
        camera = zoomCameraAt(
          cameraRef.current,
          { x: event.clientX - rect.left, y: event.clientY - rect.top },
          cameraRef.current.scale * factor,
          minScale,
          ADMIN_MAP_CAMERA.maxScale
        );
      }

      scheduleCamera(camera);
      window.clearTimeout(wheelEndTimerRef.current);
      wheelEndTimerRef.current = window.setTimeout(() => applyCamera(cameraRef.current), 120);
    };

    viewport.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", handleNativeWheel);
  }, [applyCamera, scheduleCamera, minScale]);

  const handlePointerDown = (event) => {
    const continuingTouchGesture = event.pointerType !== "mouse" && pointersRef.current.size > 0;
    if (!continuingTouchGesture && !shouldStartMapGesture({
      pointerType: event.pointerType,
      button: event.button,
      isInteractiveTarget: Boolean(event.target.closest(INTERACTIVE_MAP_SELECTOR)),
    })) return;
    const viewport = viewportRef.current;
    viewport.setPointerCapture?.(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    movedRef.current = false;

    const points = [...pointersRef.current.values()];
    if (points.length === 1) {
      gestureRef.current = {
        type: "pan",
        point: points[0],
        camera: { ...cameraRef.current },
      };
    } else if (points.length === 2) {
      const [a, b] = points;
      gestureRef.current = {
        type: "pinch",
        distance: Math.hypot(b.x - a.x, b.y - a.y),
        center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        camera: { ...cameraRef.current },
      };
    }
  };

  const handlePointerMove = (event) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointersRef.current.values()];
    const gesture = gestureRef.current;
    if (!gesture) return;

    if (points.length === 1 && gesture.type === "pan") {
      const dx = points[0].x - gesture.point.x;
      const dy = points[0].y - gesture.point.y;
      if (Math.hypot(dx, dy) > ADMIN_MAP_CAMERA.tapMoveThreshold) movedRef.current = true;
      scheduleCamera({ ...gesture.camera, x: gesture.camera.x + dx, y: gesture.camera.y + dy });
    } else if (points.length >= 2) {
      const [a, b] = points;
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const base = gesture.type === "pinch" ? gesture : {
        distance,
        center,
        camera: { ...cameraRef.current },
      };
      movedRef.current = true;
      const rect = viewportRef.current.getBoundingClientRect();
      scheduleCamera(pinchCamera(
        base.camera,
        { x: base.center.x - rect.left, y: base.center.y - rect.top },
        { x: center.x - rect.left, y: center.y - rect.top },
        distance / Math.max(1, base.distance),
        minScale,
        ADMIN_MAP_CAMERA.maxScale
      ));
    }
  };

  const finishPointer = (event) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size === 0) {
      gestureRef.current = null;
      applyCamera(cameraRef.current);
      return;
    }
    const point = [...pointersRef.current.values()][0];
    gestureRef.current = { type: "pan", point, camera: { ...cameraRef.current } };
  };

  const labels = language === "bg"
    ? { in: "Увеличи", out: "Намали", fit: "Покажи цялата карта", reset: "Към избраната зала", zone: "Премини към зона", fullscreen: "Отвори картата на цял екран", exitFullscreen: "Затвори цял екран" }
    : language === "ru"
    ? { in: "Увеличить", out: "Уменьшить", fit: "Показать всю карту", reset: "К выбранному залу", zone: "Перейти в зону", fullscreen: "Открыть карту на весь экран", exitFullscreen: "Выйти из полноэкранного режима" }
    : { in: "Zoom in", out: "Zoom out", fit: "Fit to map", reset: "Focus selected area", zone: "Jump to zone", fullscreen: "Open map fullscreen", exitFullscreen: "Exit fullscreen" };

  const toggleFullscreen = async () => {
    if (isExpanded) {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen?.();
        } finally {
          closeExpanded();
        }
      } else {
        closeExpanded();
      }
      return;
    }

    exitNotifiedRef.current = false;
    setIsExpanded(true);
    if (!useNativeFullscreen) return;
    try {
      await shellRef.current?.requestFullscreen?.({ navigationUI: "hide" });
    } catch {
      // iOS Safari and some PWA modes use the fixed-position fallback.
    }
  };

  const ShellElement = isExpanded && !useNativeFullscreen ? "dialog" : "div";

  const cameraControls = (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => zoomAtCenter(-1)} aria-label={labels.out} title={labels.out} className="ghost-button h-11 w-11 rounded-xl text-xl">−</button>
          <span className="hidden min-w-[58px] text-center text-xs font-semibold text-white/50 sm:block">{Math.round(scaleLabel * 100)}%</span>
          <button type="button" onClick={() => zoomAtCenter(1)} aria-label={labels.in} title={labels.in} className="ghost-button h-11 w-11 rounded-xl text-xl">+</button>
          <button type="button" onClick={() => fitToCurrentView(true)} aria-label={hallNavigation && viewMode === "section" ? (language === "bg" ? "Покажи избраната част" : language === "ru" ? "Показать выбранную часть" : "Fit selected section") : labels.fit} title={labels.fit} className="ghost-button min-h-[44px] rounded-xl px-3 text-xs font-semibold">{hallNavigation ? (language === "bg" ? "Побери" : language === "ru" ? "Целиком" : "Fit") : (language === "bg" ? "Цял план" : language === "ru" ? "Весь план" : "Full plan")}</button>
          {!hallNavigation && <button type="button" onClick={() => { window.localStorage.removeItem(storageKey); fitToBounds(getZone(activeZone), true); }} aria-label={labels.reset} title={labels.reset} className="ghost-button hidden min-h-[44px] rounded-xl px-3 text-xs font-semibold sm:block">{language === "bg" ? "Към залата" : language === "ru" ? "К залу" : "Focus area"}</button>}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isExpanded ? labels.exitFullscreen : labels.fullscreen}
            title={isExpanded ? labels.exitFullscreen : labels.fullscreen}
            className="luxury-button min-h-[44px] rounded-xl px-3 text-xs font-semibold sm:px-4"
          >
            {isExpanded
              ? language === "bg" ? "Затвори" : language === "ru" ? "Закрыть" : "Close"
              : language === "bg" ? "Цял екран" : language === "ru" ? "На весь экран" : "Fullscreen"}
          </button>
        </div>
  );

  return (
    <ShellElement
      ref={shellRef}
      data-admin-reservation-map-shell="true"
      className={
        isExpanded
          ? "fixed inset-0 z-[250] m-0 flex h-[100dvh] max-h-none w-screen max-w-none flex-col border-0 bg-[#090806] px-[max(10px,env(safe-area-inset-left))] pb-[max(10px,env(safe-area-inset-bottom))] pt-[max(10px,env(safe-area-inset-top))] text-white"
          : "relative"
      }
      style={isExpanded ? { touchAction: "auto", overscrollBehavior: "none" } : undefined}
    >
      {hallNavigation ? <CofeinAdminHallNavigation
        geometry={geometry}
        tables={hallTables}
        zones={zones}
        activeZone={activeZone}
        onZoneChange={onZoneChange}
        views={detailViews || []}
        activeViewId={activeDetailId}
        onViewChange={onDetailViewChange}
        language={language}
        controls={cameraControls}
        selectionSummary={selectionSummary}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
      /> : <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <select
          name="mapZone"
          value={activeZone}
          onChange={(event) => focusZone(event.target.value)}
          aria-label={labels.zone}
          title={labels.zone}
          className="min-h-[44px] min-w-0 flex-1 basis-[215px] rounded-2xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-semibold text-[#fff4df] outline-none sm:max-w-[280px]"
        >
          {zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
        </select>
        {cameraControls}
      </div>}
      {!hallNavigation && detailViews?.length > 0 && <div className="mb-3 flex shrink-0 gap-2 overflow-x-auto pb-1" role="group" aria-label={language === "bg" ? "Изгледи на картата" : "Map views"}>
        {detailViews.map(view => <button key={view.id} type="button" className="ghost-button min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-semibold aria-pressed:border-[#c9a56a] aria-pressed:bg-[#c9a56a]/20"
          aria-pressed={selectedDetailId === view.id} onClick={() => {
            setSelectedDetailId(view.id);
            if (view.zoneId) onZoneChange?.(view.zoneId);
            fitToBounds(view, true);
          }}>{view.label}</button>)}
      </div>}
      {isExpanded && expandedControls ? (
        <div className="mb-3 shrink-0">
          {expandedControls}
        </div>
      ) : null}
      {hud && <div className="shift-map-stats">{hud}</div>}
      <div
        ref={viewportRef}
        data-admin-swipe-lock="true"
        className={`admin-unified-map-viewport relative min-w-0 overflow-hidden rounded-[26px] border border-white/10 bg-[#0d0b09] shadow-inner shadow-black/60 ${surfaceClassName} ${
          isExpanded ? "min-h-0 flex-1" : "h-[clamp(560px,72vh,920px)]"
        }`}
        style={{
          contain: "layout paint style",
          touchAction: "none",
          overscrollBehavior: "contain",
          userSelect: "none",
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onDoubleClick={(event) => {
          const rect = viewportRef.current.getBoundingClientRect();
          applyCamera(zoomCameraAt(
            cameraRef.current,
            { x: event.clientX - rect.left, y: event.clientY - rect.top },
            cameraRef.current.scale + ADMIN_MAP_CAMERA.zoomStep * 2,
            minScale,
            ADMIN_MAP_CAMERA.maxScale
          ), { animate: true });
        }}
        onClickCapture={(event) => {
          if (movedRef.current) {
            event.preventDefault();
            event.stopPropagation();
            movedRef.current = false;
          }
        }}
        onClick={(event) => {
          if (event.target.closest(INTERACTIVE_MAP_SELECTOR)) return;
          onBackgroundClick?.();
        }}
      >
        <div
          ref={worldRef}
          data-admin-map-zone={hallNavigation ? activeZone : undefined}
          data-admin-map-view={hallNavigation ? activeDetailId : undefined}
          className="absolute left-0 top-0 will-change-transform"
          style={{
            contain: "layout style",
            width: world.width,
            height: world.height,
            transformOrigin: "0 0",
            "--hall-clip": hallNavigation && activeDetailView ? `inset(${activeDetailView.y}px ${Math.max(0, world.width - activeDetailView.x - activeDetailView.width)}px ${Math.max(0, world.height - activeDetailView.y - activeDetailView.height)}px ${activeDetailView.x}px)` : undefined,
          }}
        >
          {children}
        </div>
      </div>
      {overlay}
    </ShellElement>
  );
}
