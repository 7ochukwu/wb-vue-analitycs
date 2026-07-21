const toCoordinate = (value, priceToCoordinate, ratio) => {
  if (!Number.isFinite(value)) return null;
  const coordinate = priceToCoordinate(value);
  return Number.isFinite(coordinate) ? coordinate * ratio : null;
};

const drawLineSegments = (ctx, points, key, color, lineWidth) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let started = false;
  ctx.beginPath();
  for (const point of points) {
    const y = point[key];
    if (y === null) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(point.x, y);
      started = true;
    } else {
      ctx.lineTo(point.x, y);
    }
  }
  ctx.stroke();
};

const drawFillSegments = (ctx, points, fillTopColor, fillBottomColor) => {
  let segment = [];
  const flush = () => {
    if (segment.length < 2) {
      segment = [];
      return;
    }

    let topY = Infinity;
    let bottomY = -Infinity;
    for (const point of segment) {
      topY = Math.min(topY, point.upper);
      bottomY = Math.max(bottomY, point.lower);
    }
    if (!Number.isFinite(topY) || !Number.isFinite(bottomY) || bottomY <= topY) {
      segment = [];
      return;
    }

    const gradient = ctx.createLinearGradient(0, topY, 0, bottomY);
    gradient.addColorStop(0, fillTopColor);
    gradient.addColorStop(1, fillBottomColor);
    ctx.fillStyle = gradient;

    ctx.beginPath();
    ctx.moveTo(segment[0].x, segment[0].upper);
    for (let i = 1; i < segment.length; i += 1) {
      ctx.lineTo(segment[i].x, segment[i].upper);
    }
    for (let i = segment.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(segment[i].x, segment[i].lower);
    }
    ctx.closePath();
    ctx.fill();
    segment = [];
  };

  for (const point of points) {
    if (point.upper === null || point.lower === null) {
      flush();
      continue;
    }
    segment.push(point);
  }
  flush();
};

class BandSeriesRenderer {
  constructor() {
    this._data = null;
    this._options = null;
  }

  update(data, options) {
    this._data = data;
    this._options = options;
  }

  draw(target, priceToCoordinate) {
    target.useBitmapCoordinateSpace(scope => this._drawImpl(scope, priceToCoordinate));
  }

  _drawImpl(scope, priceToCoordinate) {
    const data = this._data;
    const options = this._options;
    if (!data || !options || !Array.isArray(data.bars) || data.bars.length === 0 || data.visibleRange === null) {
      return;
    }

    const ctx = scope.context;
    const hr = scope.horizontalPixelRatio;
    const vr = scope.verticalPixelRatio;

    const points = [];
    for (let i = data.visibleRange.from; i < data.visibleRange.to; i += 1) {
      const bar = data.bars[i];
      const original = bar?.originalData ?? {};
      points.push({
        x: bar.x * hr,
        upper: toCoordinate(original.upper, priceToCoordinate, vr),
        lower: toCoordinate(original.lower, priceToCoordinate, vr)
      });
    }

    if (points.length === 0) return;

    const lineWidth = Math.max(1, options.lineWidth * hr);

    ctx.save();
    drawFillSegments(ctx, points, options.fillTopColor, options.fillBottomColor);
    drawLineSegments(ctx, points, 'upper', options.upperLineColor, lineWidth);
    if (options.lowerLineVisible) {
      const lowerLineWidth = Math.max(1, options.lowerLineWidth * hr);
      drawLineSegments(ctx, points, 'lower', options.lowerLineColor, lowerLineWidth);
    } else {
      const fallbackPoints = points.map(point => (
        point.upper === null ? point : {...point, lower: null}
      ));
      drawLineSegments(ctx, fallbackPoints, 'lower', options.upperLineColor, lineWidth);
    }
    ctx.restore();
  }
}

export class BandSeries {
  constructor() {
    this._renderer = new BandSeriesRenderer();
  }

  priceValueBuilder(plotRow) {
    const upper = Number.isFinite(plotRow.upper) ? plotRow.upper : plotRow.lower;
    const lower = Number.isFinite(plotRow.lower) ? plotRow.lower : plotRow.upper;
    if (!Number.isFinite(upper) && !Number.isFinite(lower)) {
      return [0, 0, 0];
    }
    return [Math.min(0, lower), Math.max(0, upper), upper];
  }

  isWhitespace(data) {
    return !Number.isFinite(data?.upper) && !Number.isFinite(data?.lower);
  }

  renderer() {
    return this._renderer;
  }

  update(data, options) {
    this._renderer.update(data, options);
  }

  defaultOptions() {
    return {
      upperLineColor: '#6b7280',
      lowerLineColor: 'rgba(107, 114, 128, 0.45)',
      fillTopColor: 'rgba(107, 114, 128, 0.32)',
      fillBottomColor: 'rgba(107, 114, 128, 0.04)',
      lineWidth: 2,
      lowerLineVisible: false,
      lowerLineWidth: 1
    };
  }
}
