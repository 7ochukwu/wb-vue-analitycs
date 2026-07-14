export const chartInteractionDefaults = {
  targetBarSpacing: 8,
  minBarSpacing: 2,
  minVisiblePoints: 4,
  maxVisiblePoints: 420,
  horizontalWheelScrollSpeed: 3.5,
  verticalWheelZoomSpeed: 0.002,
  priceScaleReserve: 120
};

const controllerGroups = new Map();

export const createChartInteractionOptions = ({
  timeScale = {},
  handleScroll = {},
  handleScale = {}
} = {}) => ({
  timeScale: {
    barSpacing: chartInteractionDefaults.targetBarSpacing,
    minBarSpacing: chartInteractionDefaults.minBarSpacing,
    lockVisibleTimeRangeOnResize: true,
    fixLeftEdge: true,
    fixRightEdge: true,
    rightBarStaysOnScroll: true,
    ...timeScale
  },
  handleScroll: {
    mouseWheel: false,
    pressedMouseMove: true,
    horzTouchDrag: true,
    vertTouchDrag: false,
    ...handleScroll
  },
  handleScale: {
    mouseWheel: false,
    pinch: false,
    axisPressedMouseMove: {
      time: true,
      price: false,
      ...(typeof handleScale.axisPressedMouseMove === 'object' ? handleScale.axisPressedMouseMove : {})
    },
    axisDoubleClickReset: false,
    ...handleScale,
    axisPressedMouseMove: typeof handleScale.axisPressedMouseMove === 'boolean'
      ? handleScale.axisPressedMouseMove
      : {
        time: true,
        price: false,
        ...(typeof handleScale.axisPressedMouseMove === 'object' ? handleScale.axisPressedMouseMove : {})
      }
  }
});

export const createLinkedChartInteractionController = (options = {}) => {
  const settings = {
    ...chartInteractionDefaults,
    ...options
  };
  const entries = [];
  const groupKey = settings.groupKey ? String(settings.groupKey) : '';
  let pointCount = Number(settings.pointCount) || 0;
  let syncing = false;

  const getContainerWidth = () => {
    const widths = entries
      .map(entry => Number(entry.container?.clientWidth))
      .filter(width => Number.isFinite(width) && width > 0);
    return widths.length ? Math.min(...widths) : Number.POSITIVE_INFINITY;
  };

  const getMaxVisiblePoints = () => {
    const containerWidth = getContainerWidth();
    if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
      return settings.maxVisiblePoints;
    }

    const plotWidth = Math.max(containerWidth - settings.priceScaleReserve, settings.minBarSpacing);
    const widthLimitedPoints = Math.floor(plotWidth / settings.minBarSpacing);
    return Math.max(
      settings.minVisiblePoints,
      Math.min(settings.maxVisiblePoints, widthLimitedPoints)
    );
  };

  const clampRange = (range) => {
    if (!range || pointCount <= 0) return null;

    const maxTo = pointCount - 1;
    if (maxTo <= 0) return {from: 0, to: 0};

    let from = Number(range.from);
    let to = Number(range.to);
    let span = to - from;
    if (!Number.isFinite(from) || !Number.isFinite(to) || span <= 0) {
      return {from: 0, to: Math.min(maxTo, settings.minVisiblePoints - 1)};
    }

    const minSpan = Math.min(maxTo, settings.minVisiblePoints - 1);
    if (span < minSpan) {
      const center = (from + to) / 2;
      from = center - minSpan / 2;
      to = center + minSpan / 2;
      span = minSpan;
    }

    const maxSpan = Math.min(maxTo, getMaxVisiblePoints() - 1);
    if (span > maxSpan) {
      const center = (from + to) / 2;
      from = center - maxSpan / 2;
      to = center + maxSpan / 2;
    }

    if (from < 0) {
      to -= from;
      from = 0;
    }
    if (to > maxTo) {
      from -= to - maxTo;
      to = maxTo;
    }

    return {
      from: Math.max(0, from),
      to: Math.min(maxTo, to)
    };
  };

  const applyRange = (range) => {
    const nextRange = clampRange(range);
    if (!nextRange) return;

    syncing = true;
    entries.forEach(({chart}) => {
      chart?.timeScale?.().setVisibleLogicalRange(nextRange);
    });
    syncing = false;
    return nextRange;
  };

  const receiveRange = (range) => {
    applyRange(range);
  };

  const broadcastRange = (range) => {
    if (!groupKey) return;

    const group = controllerGroups.get(groupKey);
    if (!group) return;

    group.forEach(controller => {
      if (controller !== api) {
        controller.receiveRange(range);
      }
    });
  };

  const setRange = (range, {broadcast = true} = {}) => {
    const nextRange = applyRange(range);
    if (nextRange && broadcast) {
      broadcastRange(nextRange);
    }
  };

  const normalizeWheelDelta = (event, axis = 'x') => {
    const unit = event.deltaMode === 1
      ? 16
      : event.deltaMode === 2
        ? Math.max(getContainerWidth(), 1)
        : 1;
    return (axis === 'y' ? event.deltaY : event.deltaX) * unit;
  };

  const pan = (sourceChart, deltaX) => {
    if (!sourceChart || !Number.isFinite(deltaX)) return;
    const range = sourceChart.timeScale().getVisibleLogicalRange();
    if (!range) return;

    const shift = (deltaX / settings.targetBarSpacing) * settings.horizontalWheelScrollSpeed;
    if (!Number.isFinite(shift) || Math.abs(shift) < 0.01) return;

    setRange({
      from: range.from + shift,
      to: range.to + shift
    });
  };

  const zoom = (sourceChart, event, deltaY) => {
    if (!sourceChart || !Number.isFinite(deltaY)) return;
    const range = sourceChart.timeScale().getVisibleLogicalRange();
    if (!range) return;

    const span = range.to - range.from;
    if (!Number.isFinite(span) || span <= 0) return;

    const rect = event.currentTarget?.getBoundingClientRect?.();
    const cursorX = rect ? event.clientX - rect.left : null;
    const cursorLogical = Number.isFinite(cursorX)
      ? sourceChart.timeScale().coordinateToLogical(cursorX)
      : null;
    const anchor = Number.isFinite(cursorLogical)
      ? cursorLogical
      : (range.from + range.to) / 2;
    const anchorRatio = Math.min(Math.max((anchor - range.from) / span, 0), 1);
    const zoomFactor = Math.min(
      Math.max(Math.exp(deltaY * settings.verticalWheelZoomSpeed), 0.75),
      1.35
    );
    const nextSpan = span * zoomFactor;

    setRange({
      from: anchor - nextSpan * anchorRatio,
      to: anchor + nextSpan * (1 - anchorRatio)
    });
  };

  const attach = ({chart, container}) => {
    if (!chart || !container) return null;

    const logicalRangeHandler = (range) => {
      if (syncing || !range) return;
      setRange(range);
    };
    const wheelHandler = (event) => {
      const isHorizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();

      if (isHorizontal) {
        pan(chart, normalizeWheelDelta(event, 'x'));
      } else {
        zoom(chart, event, normalizeWheelDelta(event, 'y'));
      }
    };

    chart.timeScale().subscribeVisibleLogicalRangeChange(logicalRangeHandler);
    container.addEventListener('wheel', wheelHandler, {passive: false, capture: true});

    const entry = {chart, container, logicalRangeHandler, wheelHandler};
    entries.push(entry);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(logicalRangeHandler);
      container.removeEventListener('wheel', wheelHandler, true);
      const index = entries.indexOf(entry);
      if (index >= 0) entries.splice(index, 1);
    };
  };

  const setPointCount = (nextPointCount) => {
    pointCount = Math.max(0, Number(nextPointCount) || 0);
  };

  const getInitialRange = (anchorIndex = pointCount - 1, forecastVisibleRatio = 0) => {
    if (pointCount <= 0) return null;

    const visiblePoints = Math.min(pointCount, getMaxVisiblePoints());
    const normalizedAnchorIndex = Math.min(Math.max(anchorIndex, 0), pointCount - 1);
    const forecastPadding = normalizedAnchorIndex < pointCount - 1
      ? Math.ceil(visiblePoints * forecastVisibleRatio)
      : 0;
    const to = Math.min(normalizedAnchorIndex + forecastPadding, pointCount - 1);
    const from = Math.max(0, to - visiblePoints + 1);

    return {from, to};
  };

  const detach = () => {
    [...entries].forEach(entry => {
      entry.chart?.timeScale?.().unsubscribeVisibleLogicalRangeChange(entry.logicalRangeHandler);
      entry.container?.removeEventListener?.('wheel', entry.wheelHandler, true);
    });
    entries.length = 0;
    syncing = false;
    if (groupKey) {
      const group = controllerGroups.get(groupKey);
      if (group) {
        group.delete(api);
        if (group.size === 0) {
          controllerGroups.delete(groupKey);
        }
      }
    }
  };

  const api = {
    attach,
    detach,
    setPointCount,
    setRange,
    receiveRange,
    getInitialRange,
    clampRange,
    getMaxVisiblePoints
  };

  if (groupKey) {
    const group = controllerGroups.get(groupKey) ?? new Set();
    group.add(api);
    controllerGroups.set(groupKey, group);
  }

  return api;
};
