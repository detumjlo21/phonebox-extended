const { test, expect } = require('@playwright/test');

test('extended display waits for an explicit tap, requests only a secondary display, and closes', async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await page.addInitScript(() => {
    localStorage.setItem('pb-demo-config', JSON.stringify({
      night: { enabled: false }, rules: [], shortcuts: [],
      cameras: { desktop: true, sources: [{ id: 'screen00001', kind: 'desktop', name: '', url: '', fps: 5 }] },
      pages: [{ id: 'ext', title: 'Extended display', enabled: true, widgets: [{
        id: 'screen', type: 'camera', x: 0, y: 0, w: 12, h: 6,
        options: { camera: 'screen00001', extendedDisplay: true, fit: 'contain', control: true }
      }] }]
    }));
    localStorage.setItem('pb-cam-display:ext/screen', '1');
    localStorage.setItem('pb-cam-pad', '1'); // an existing remote-control widget must not open the joystick
    window.__frames = [];
    window.Android = {
      haptic() {}, trackpad() {}, trackpadDrop() {},
      screenVideo: (_key, path) => { window.__frames.push(path); return 1; },
      screenVideoPlace() {}, screenVideoStop: () => { window.__stop = true; }
    };
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = (...args) => {
      const url = typeof args[0] === 'string' ? args[0] : args[0].url;
      if (/\/camera\?/.test(url)) window.__frames.push(url);
      return fetchOriginal(...args);
    };
  });
  await page.goto('/panel/');
  await expect(page.getByText('Tap to start extended display')).toBeVisible();
  expect(await page.evaluate(() => window.__frames)).toEqual([]);
  await page.locator('.w.cam-tap').click();
  const full = page.locator('.cam-big.cam-ctl.cam-extended');
  await expect(full).toBeVisible();
  await expect(full.locator('.cam-bar .cam-btn:visible')).toHaveCount(1);
  await expect(full.locator('.cam-close')).toBeVisible();
  await expect(full.locator('.cam-keys')).toHaveCount(0);
  await expect(full.locator('.cam-pad')).toBeHidden();
  const [view, movie] = await full.evaluate(el => [el, el.querySelector('.cam-video')].map(node => {
    const r = node.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }));
  expect(movie.width).toBeCloseTo(view.width, 0);
  expect(movie.height).toBeCloseTo(view.height, 0);
  expect(movie.x).toBeCloseTo(view.x, 0);
  expect(movie.y).toBeCloseTo(view.y, 0);
  await page.setViewportSize({ width: 820, height: 360 });
  await expect.poll(() => full.evaluate(el => Math.abs(el.clientHeight - el.querySelector('.cam-video').getBoundingClientRect().height))).toBeLessThan(1);
  await expect.poll(() => page.evaluate(() => window.__frames.length)).toBeGreaterThan(0);
  expect((await page.evaluate(() => window.__frames)).every(url => new URL(url, 'http://localhost').searchParams.get('display') === '2')).toBeTruthy();
  await page.locator('.cam-big .cam-close').click();
  await expect(page.locator('.cam-big')).toHaveCount(0);
  await expect(page.getByText('Tap to start extended display')).toBeVisible();
  expect(await page.evaluate(() => window.__stop)).toBeTruthy();
});
