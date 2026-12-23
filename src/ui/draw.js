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
export function drawInto(slot, code, title, onPick, fromAi) {
  return (chain = chain.then(async () => {
    const id = `loupe-pic-${++n}`;
    const font = getComputedStyle(document.body).fontFamily;
    const fg = hex('--ink', '#17262e'), line = hex('--ink-2', '#53656e'), bg = hex('--sheet', '#ffffff');
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: font, flowchart: { htmlLabels: true, curve: 'basis', padding: 10, nodeSpacing: 34, rankSpacing: 38, useMaxWidth: false, wrappingWidth: 230 }, themeVariables: { primaryColor: bg, primaryTextColor: fg, primaryBorderColor: line, lineColor: line, textColor: fg, edgeLabelBackground: bg, fontSize: '14px', fontFamily: font } });
    const fig = document.createElement('figure');
    fig.className = 'pic';
    try {
      const { svg } = await mermaid.render(id, code);
      fig.innerHTML = `<div class="canvas" tabindex="0" role="img" aria-label="${title}">${svg}</div><button class="link grow" data-do="big">Bigger</button>`;
      const s = fig.querySelector('svg');
      s.removeAttribute('height'); s.style.maxWidth = 'none';
      const w = s.viewBox.baseVal.width;
      s.style.width = `${Math.round(w)}px`;
      if (onPick && !fromAi) for (const g of fig.querySelectorAll('g.node')) { const m = /(?:^|-)(N\d+)(?:-|$)/.exec(g.id); if (m) { g.style.cursor = 'pointer'; g.addEventListener('click', () => onPick(m[1])); } }
    } catch (e) {
      document.getElementById(`d${id}`)?.remove();
      console.warn('Loupe could not draw this picture', e);
      fig.innerHTML = '<p class="quiet">This picture could not be drawn.</p>';
    }
    slot()?.replaceChildren(fig);
  }));
}
