function tickStep(range) {
  const magnitude = 10 ** Math.floor(Math.log10(range / 4));
  const fraction = range / 4 / magnitude;
  return ([1, 2, 2.5, 5, 10].find((candidate) => fraction <= candidate) ?? 10) * magnitude;
}

export function createChart(canvas, { formatValue, includeZero = false }) {
  const context = canvas.getContext('2d');
  const tooltip = canvas.nextElementSibling;
  let data = [];
  let plotted = [];
  let highlighted = -1;

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height || !data.length) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.scale(scale, scale);
    context.font = '11px "Segoe UI", sans-serif';

    const values = data.map(({ value }) => value).filter(Number.isFinite);
    let minimum = Math.min(...values);
    let maximum = Math.max(...values);
    if (includeZero) {
      minimum = Math.min(minimum, 0);
      maximum = Math.max(maximum, 0);
    }
    if (minimum === maximum) {
      const padding = Math.abs(minimum) * 0.05 || 1;
      minimum -= padding;
      maximum += padding;
    }
    const step = tickStep(maximum - minimum);
    const firstTick = Math.floor(minimum / step);
    const lastTick = Math.ceil(maximum / step);
    const ticks = Array.from({ length: lastTick - firstTick + 1 }, (_, index) => {
      return (firstTick + index) * step;
    });
    const left = Math.max(...ticks.map((tick) => context.measureText(formatValue(tick)).width)) + 12;
    const right = width - 9;
    const top = 13;
    const bottom = height - 31;
    const toY = (value) => bottom - (value / step - firstTick) / (lastTick - firstTick) * (bottom - top);
    const firstTime = data[0].time;
    const timeSpan = data.at(-1).time - firstTime;
    const toX = (time) => timeSpan
      ? left + (time - firstTime) / timeSpan * (right - left)
      : (left + right) / 2;

    context.fillStyle = '#54627a';
    context.textBaseline = 'middle';
    context.textAlign = 'right';
    for (const tick of ticks) {
      const y = toY(tick);
      context.strokeStyle = tick === 0 ? '#aab8d0' : '#e5eaf3';
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.fillText(formatValue(tick), left - 8, y);
    }

    const labelCount = Math.min(data.length, Math.max(2, Math.floor((right - left) / 77) + 1));
    context.textAlign = 'center';
    for (let index = 0; index < labelCount; index++) {
      const point = data[labelCount === 1 ? 0 : Math.round(index * (data.length - 1) / (labelCount - 1))];
      const halfLabel = context.measureText(point.label).width / 2;
      const x = Math.min(width - halfLabel, Math.max(halfLabel, toX(point.time)));
      context.fillText(point.label, x, height - 13);
    }

    plotted = data.map((point) => ({
      ...point, x: toX(point.time), y: Number.isFinite(point.value) ? toY(point.value) : null,
    }));
    context.lineWidth = 2.3;
    context.strokeStyle = '#315bd1';
    context.beginPath();
    let previous = null;
    for (const point of plotted) {
      if (point.y !== null) {
        if (previous?.y != null) context.lineTo(point.x, point.y);
        else context.moveTo(point.x, point.y);
      }
      previous = point;
    }
    context.stroke();

    const selected = plotted[highlighted];
    const markers = plotted.length > 45 ? (selected ? [selected] : []) : plotted;
    context.fillStyle = '#315bd1';
    for (const point of markers) {
      if (point.y === null) continue;
      context.beginPath();
      context.arc(point.x, point.y, plotted.length <= 8 ? 4 : 2.6, 0, Math.PI * 2);
      context.fill();
    }
    if (selected) {
      context.strokeStyle = '#8498bf';
      context.lineWidth = 1;
      context.setLineDash([4, 4]);
      context.beginPath();
      context.moveTo(selected.x, top);
      context.lineTo(selected.x, bottom);
      context.stroke();
      context.setLineDash([]);
      tooltip.textContent = selected.description;
      tooltip.hidden = false;
      tooltip.style.left = Math.max(0, Math.min(width - tooltip.offsetWidth, selected.x + 8)) + 'px';
    } else {
      tooltip.hidden = true;
    }
  }

  canvas.addEventListener('pointermove', (event) => {
    if (!plotted.length) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    const nearest = plotted.reduce((best, point, index) => {
      return Math.abs(point.x - x) < Math.abs(plotted[best].x - x) ? index : best;
    }, 0);
    if (nearest !== highlighted) {
      highlighted = nearest;
      draw();
    }
  });
  function clearSelection() {
    highlighted = -1;
    tooltip.hidden = true;
    draw();
  }
  canvas.addEventListener('pointerleave', clearSelection);
  canvas.addEventListener('blur', clearSelection);
  canvas.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') clearSelection();
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !data.length) return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    highlighted = highlighted < 0 && delta < 0
      ? data.length - 1
      : Math.min(data.length - 1, Math.max(0, highlighted + delta));
    draw();
  });
  new ResizeObserver(draw).observe(canvas);

  return (points) => {
    data = points;
    plotted = [];
    clearSelection();
  };
}
