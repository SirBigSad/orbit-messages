# Screenshots of every screen against the fake engine. Run from the repo: python3 tests/shots.py
import subprocess, sys, time, os, io, math
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'tests', 'shots'); os.makedirs(out, exist_ok=True)
for f in os.listdir(out): os.remove(os.path.join(out, f))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)

def photo():
    im = Image.new('RGB', (480, 320), '#2B2119'); d = ImageDraw.Draw(im)
    d.polygon([(0, 250), (130, 140), (220, 220), (320, 110), (480, 230), (480, 320), (0, 320)], fill='#3A2A1C'); d.ellipse([360, 40, 410, 90], fill='#FF8A3D')
    b = io.BytesIO(); im.save(b, 'JPEG'); return b.getvalue()
IMG = photo()
errors = []
def hold(pg, sel, dx=0, dy=0, slide_to=None):
    b = pg.locator(sel).first.bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + min(b['height'], 40) / 2
    pg.mouse.move(x, y); pg.mouse.down(); pg.wait_for_timeout(600)
    if slide_to:
        t = pg.locator(slide_to).first.bounding_box()
        pg.mouse.move(t['x'] + t['width'] / 2, t['y'] + t['height'] / 2, steps=8); pg.wait_for_timeout(120)
    return x, y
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
        pg.screenshot(path=f'{out}/01-home.png')
        # spin the ring: drag along it from the top end toward the left end
        cx, cy = 330, 784
        def at(deg, r=212):
            t = math.radians(deg); return cx + r * math.cos(t), cy + r * math.sin(t)
        x0, y0 = at(262); pg.mouse.move(x0, y0); pg.mouse.down()
        for d in range(262, 196, -6):
            x, y = at(d); pg.mouse.move(x, y); pg.wait_for_timeout(16)
        pg.mouse.up(); pg.wait_for_timeout(400)
        pg.screenshot(path=f'{out}/02-home-spun.png')
        print('offset after spin:', pg.evaluate("document.querySelector('#ring .app[data-n=\"0\"]').style.opacity"))
        pg.click('.chip:has-text("Unread")'); pg.wait_for_timeout(400); pg.screenshot(path=f'{out}/03-home-unread.png')
        # hold a ring item and slide to Pin
        hold(pg, '#ring .app[data-n="0"]', slide_to='.pet:has-text("Pin")')
        pg.screenshot(path=f'{out}/04-hold-ring.png'); pg.mouse.up(); pg.wait_for_timeout(300)
        pg.screenshot(path=f'{out}/05-pinned-toast.png')
        pg.click('.row[data-id="c1"]'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/06-thread.png')
        pg.fill('#ta', 'On my way now'); pg.click('#sendb'); pg.wait_for_timeout(1100); pg.screenshot(path=f'{out}/07-sent.png')
        hold(pg, '.b[data-id="m4"]', slide_to='.pet:has-text("Reply")')
        pg.screenshot(path=f'{out}/08-hold-msg.png'); pg.mouse.up(); pg.wait_for_timeout(300)
        pg.screenshot(path=f'{out}/09-replying.png')
        pg.click('[data-act="back"]'); pg.wait_for_timeout(400)
        pg.click('.row[data-id="c3"]'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/10-group.png')
        pg.click('[data-act="back"]'); pg.wait_for_timeout(400)
        pg.click('.hub'); pg.wait_for_timeout(500); pg.screenshot(path=f'{out}/11-new.png')
        pg.fill('#fq', 'da'); pg.wait_for_timeout(200); pg.screenshot(path=f'{out}/12-new-da.png')
        pg.fill('#fq', ''); pg.wait_for_timeout(100); pg.click('#fgo'); pg.wait_for_timeout(400)
        pg.click('.gear[data-act="settings"]'); pg.wait_for_timeout(400); pg.screenshot(path=f'{out}/13-settings.png')
        pg.evaluate("document.getElementById('sheet').scrollTop = 600"); pg.wait_for_timeout(100); pg.screenshot(path=f'{out}/14-settings-2.png')
        pg.evaluate("document.getElementById('sheet').scrollTop = 0")
        pg.click('[data-act="colors"]'); pg.wait_for_timeout(400); pg.screenshot(path=f'{out}/15-colors.png')
        pg.click('[data-act="t-month"][data-m="4"]'); pg.wait_for_timeout(300); pg.screenshot(path=f'{out}/16-colors-preview.png')
        pg.click('#sheet [data-act="settings"]'); pg.wait_for_timeout(300)
        pg.click('[data-act="icons"][data-v="color"]'); pg.click('[data-act="side"][data-v="left"]'); pg.wait_for_timeout(200)
        pg.mouse.click(195, 30); pg.wait_for_timeout(400); pg.screenshot(path=f'{out}/17-home-left-colors.png')
        pg.close()
        pg = page(hash='#unlinked'); pg.screenshot(path=f'{out}/18-connect.png')
        pg.click('[data-act="login"]'); pg.wait_for_timeout(900); pg.screenshot(path=f'{out}/19-emoji.png')
        pg.close()
        pg = page(360, 740); pg.screenshot(path=f'{out}/20-home-small.png'); pg.close()
        br.close()
finally:
    srv.terminate()
print('errors:', errors if errors else 'none')
print(sorted(os.listdir(out)))
