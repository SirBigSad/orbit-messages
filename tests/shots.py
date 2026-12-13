# Screenshots of every screen against the fake engine. Run from the repo: python3 tests/shots.py
import subprocess, sys, time, os, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'tests', 'shots'); os.makedirs(out, exist_ok=True)
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)

def photo():
    im = Image.new('RGB', (480, 320), '#2B2119'); d = ImageDraw.Draw(im)
    d.polygon([(0, 250), (130, 140), (220, 220), (320, 110), (480, 230), (480, 320), (0, 320)], fill='#3A2A1C'); d.ellipse([360, 40, 410, 90], fill='#FF8A3D')
    b = io.BytesIO(); im.save(b, 'JPEG'); return b.getvalue()
IMG = photo()
errors = []
try:
    with sync_playwright() as p:
        br = p.chromium.launch()
        def page(w=390, h=844, hash=''):
            pg = br.new_page(viewport={'width': w, 'height': h}, device_scale_factor=2)
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and '404' not in m.text and errors.append(m.text))
            pg.route('**/media?*', lambda r: r.fulfill(status=200, content_type='image/jpeg', body=IMG))
            pg.goto('http://127.0.0.1:8765/tests/view.html' + hash)
            pg.evaluate('localStorage.clear()')
            pg.reload(); pg.wait_for_timeout(500)
            return pg
        pg = page()
        pg.screenshot(path=f'{out}/1-home.png')
        pg.click('.chip:has-text("Unread")'); pg.wait_for_timeout(150); pg.screenshot(path=f'{out}/1b-home-unread.png')
        pg.click('.row[data-id="c1"]'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/2-thread.png')
        pg.evaluate("__fake.ev('typing', {conv:'c1', on:true})"); pg.wait_for_timeout(150); pg.screenshot(path=f'{out}/2b-typing.png')
        pg.fill('#ta', 'On my way now'); pg.click('#sendb'); pg.wait_for_timeout(1200); pg.screenshot(path=f'{out}/2c-sent.png')
        # hold a message
        box = pg.locator('.b[data-id="m4"]').bounding_box()
        pg.mouse.move(box['x'] + 40, box['y'] + 20); pg.mouse.down(); pg.wait_for_timeout(600)
        pg.screenshot(path=f'{out}/3-hold.png'); pg.mouse.up(); pg.wait_for_timeout(100)
        pg.click('.pet[data-k="reply"]'); pg.wait_for_timeout(200); pg.screenshot(path=f'{out}/3b-replying.png')
        pg.click('[data-act="back"]'); pg.wait_for_timeout(200)
        pg.click('.row[data-id="c3"]'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/2d-group.png')
        pg.click('[data-act="back"]'); pg.wait_for_timeout(200)
        pg.click('.hub'); pg.wait_for_timeout(500); pg.fill('#fq', 'da'); pg.wait_for_timeout(200); pg.screenshot(path=f'{out}/4-new.png')
        pg.click('[data-act="back"]'); pg.wait_for_timeout(200)
        pg.click('.dockb[aria-label="Settings"]'); pg.wait_for_timeout(300); pg.screenshot(path=f'{out}/6-settings.png', full_page=True)
        pg.click('[data-act="side"][data-side="left"]'); pg.click('[data-act="back"]'); pg.wait_for_timeout(300); pg.screenshot(path=f'{out}/1c-home-left.png')
        pg.close()
        pg = page(hash='#unlinked'); pg.screenshot(path=f'{out}/5-connect.png')
        pg.click('[data-act="login"]'); pg.wait_for_timeout(900); pg.screenshot(path=f'{out}/5b-emoji.png')
        pg.close()
        pg = page(360, 740); pg.screenshot(path=f'{out}/1d-home-small.png'); pg.close()
        br.close()
finally:
    srv.terminate()
print('errors:', errors if errors else 'none')
print(sorted(os.listdir(out)))
