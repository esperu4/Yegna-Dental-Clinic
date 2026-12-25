/* global cancelAnimationFrame, document, DOMPoint, IntersectionObserver, requestAnimationFrame */
/**
 * The small tooth in the opening: it follows the cursor (or a tap), and the street and clouds lean a
 * little with it. It moves only while it is on screen. Returns a function that stops it.
 */
export function startFlit() {
  const hero = document.getElementById('top');
  const bug = document.getElementById('flit');
  if (!hero || !bug) return () => {};
  const svg = bug.ownerSVGElement;
  const street = svg.querySelectorAll('.pan')[1];
  const clouds = svg.querySelector('.drift');
  // Where it rests when nobody points.
  const home = { x: 850, y: 140 };
  let { x, y } = home;
  let aim = null;
  let lean = 0;
  let raf = 0;
  let seen = false;
  const go = (e) => {
    const m = svg.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    aim = {
      x: p.x + 38,
      y: p.y - 34,
      until: e.pointerType === 'touch' ? performance.now() + 3500 : Infinity,
    };
  };
  const leave = (e) => {
    if (e.pointerType !== 'touch') aim = null;
  };
  const loop = (ms) => {
    raf = 0;
    if (!seen) return;
    if (aim && ms > aim.until) aim = null;
    const t = ms / 1000;
    const to = aim || home;
    const dx = (to.x + Math.sin(t * 1.3) * 16 - x) * 0.05;
    x += dx;
    y += (Math.max(76, Math.min(420, to.y)) + Math.sin(t * 2.1) * 11 - y) * 0.05;
    lean += ((aim ? Math.max(-1, Math.min(1, (aim.x - 640) / 640)) : 0) - lean) * 0.05;
    const tip = Math.max(-28, Math.min(28, dx * 4));
    bug.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${tip.toFixed(1)}deg)`;
    if (street) street.style.translate = `${(-lean * 12).toFixed(1)}px 0`;
    if (clouds) clouds.style.translate = `${(lean * 30).toFixed(1)}px 0`;
    raf = requestAnimationFrame(loop);
  };
  const io = new IntersectionObserver((es) => {
    seen = es[es.length - 1].isIntersecting;
    if (seen && !raf) raf = requestAnimationFrame(loop);
  });
  io.observe(svg);
  hero.addEventListener('pointermove', go);
  hero.addEventListener('pointerdown', go);
  hero.addEventListener('pointerleave', leave);
  return () => {
    seen = false;
    cancelAnimationFrame(raf);
    io.disconnect();
    hero.removeEventListener('pointermove', go);
    hero.removeEventListener('pointerdown', go);
    hero.removeEventListener('pointerleave', leave);
  };
}
