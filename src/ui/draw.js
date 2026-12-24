import mermaid from 'mermaid';

let n = 0, chain = Promise.resolve();
// Theme colors may come in any CSS form (VS Code uses rgba and color-mix); mermaid only reads hex.
function hex(v, fallback) {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.color = `var(${v}, ${fallback})`; // lets the browser settle light-dark() and nested variables
  const color = getComputedStyle(probe).color;
  probe.remove();
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  c.canvas.width = c.canvas.height = 1;
  c.fillStyle = fallback; c.fillStyle = color; c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** `slot` is a function because the page may be redrawn while the picture is being made. */
export function drawInto(slot, code, title, walk) {
  return (chain = chain.then(async () => {
    const id = `loupe-pic-${++n}`;
    const font = getComputedStyle(document.body).fontFamily;
    const fg = hex('--ink', '#17262e'), line = hex('--ink-2', '#53656e'), bg = hex('--sheet', '#ffffff');
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: font, flowchart: { htmlLabels: true, curve: 'basis', padding: 10, nodeSpacing: 34, rankSpacing: 38, useMaxWidth: false, wrappingWidth: 230 }, themeVariables: { primaryColor: bg, primaryTextColor: fg, primaryBorderColor: line, lineColor: line, textColor: fg, edgeLabelBackground: bg, fontSize: '14px', fontFamily: font } });
    const fig = document.createElement('figure');
    fig.className = 'pic';
    try {
      const { svg } = await mermaid.render(id, code);
      fig.innerHTML = `<div class="plate"><div class="canvas" tabindex="0" role="group" aria-label="${title}">${svg}</div><div class="zoom" role="group" aria-label="Zoom"><button data-z="-1" title="Smaller" aria-label="Smaller">\u2212</button><button data-z="0" title="Fit the picture in the window">Fit</button><button data-z="1" title="Larger (or hold Ctrl and turn the wheel)" aria-label="Larger">+</button><button data-do="big" class="grow" title="Full window">Expand</button></div></div>`;
      const s = fig.querySelector('svg');
      s.removeAttribute('height'); s.style.maxWidth = 'none';
      const w = s.viewBox.baseVal.width;
      s.style.width = `${Math.round(w)}px`;
      movable(fig, s, w, s.viewBox.baseVal.height);
    } catch (e) {
      document.getElementById(`d${id}`)?.remove();
      console.warn('Loupe could not draw this picture', e);
      fig.innerHTML = '<p class="quiet">This picture could not be drawn.</p>';
    }
    slot()?.replaceChildren(fig);
    if (walk && fig.querySelector('g.node')) walk.attach(fig);
  }));
}

/** Drag to move, Ctrl and wheel (or the buttons) to zoom around the mouse. */
function movable(fig, svg, w, h) {
  const c = fig.querySelector('.canvas'); let k = 1;
  const zoom = (to, x, y) => {
    const r = c.getBoundingClientRect(), s = svg.getBoundingClientRect(), px = x ?? r.left + r.width / 2, py = y ?? r.top + r.height / 2, fx = (px - s.left) / s.width, fy = (py - s.top) / s.height;
    k = Math.min(3, Math.max(.3, to)); svg.style.width = `${Math.round(w * k)}px`;
    const n = svg.getBoundingClientRect(); c.scrollLeft += n.left + n.width * fx - px; c.scrollTop += n.top + n.height * fy - py;
    fig.dispatchEvent(new Event('moved'));
  };
  c.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 240), e.clientX, e.clientY); }, { passive: false });
  c.addEventListener('dblclick', (e) => { if (!e.target.closest('g.node')) zoom(k * 1.4, e.clientX, e.clientY); });
  fig.querySelector('.zoom').addEventListener('click', (e) => { const z = e.target.closest('[data-z]')?.dataset.z; if (z === undefined) return; e.stopPropagation(); if (z === '0') { zoom(Math.min(1.6, (c.clientWidth - 60) / w, (c.clientHeight - 60) / h)); c.scrollTo(Math.max(0, (c.scrollWidth - c.clientWidth) / 2), 0); } else zoom(k * (z === '1' ? 1.25 : .8)); });
  let from = null, moved = false;
  c.addEventListener('pointerdown', (e) => { if (e.button || e.pointerType === 'touch') return; from = { x: e.clientX, y: e.clientY, l: c.scrollLeft, t: c.scrollTop }; moved = false; });
  c.addEventListener('pointermove', (e) => {
    if (!from) return; const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) { moved = true; c.setPointerCapture(e.pointerId); c.classList.add('dragging'); }
    c.scrollLeft = from.l - dx; c.scrollTop = from.t - dy; fig.dispatchEvent(new Event('moved'));
  });
  for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, () => { from = null; c.classList.remove('dragging'); });
  c.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true); // a drag is not a click
}
