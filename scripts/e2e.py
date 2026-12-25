# End-to-end check against the production build: python3 scripts/e2e.py (with `npm run preview` running)
import sys, os
from playwright.sync_api import sync_playwright
URL = 'http://localhost:4173/'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'
os.makedirs(OUT, exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, timezone_id='Asia/Kolkata', accept_downloads=True)
    ctx.clock.install(time='2026-12-25T09:05:00+05:30')
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.on('dialog', lambda d: d.accept())
    page.goto(URL); page.wait_for_selector('.mission')
    page.evaluate('navigator.serviceWorker.ready')
    def capture(t):
        page.keyboard.press('Control+k'); page.fill('[aria-label="Capture text"]', t); page.keyboard.press('Enter')
        page.wait_for_selector('dialog', state='detached')
    for t in ['Complete quotation today 45 min #Business !urgent', 'DSA practice today 1h #Study', 'Review tomorrow plan 10 min today',
              'Gym today 40 min', 'College class 2pm-4pm', 'I promised Riya the drawings by tomorrow']:
        capture(t)
    page.get_by_role('button', name='Auto Plan').click()
    page.screenshot(path=f'{OUT}/plandiff.png')
    page.get_by_role('button', name='Apply plan').click(); page.wait_for_selector('dialog', state='detached')
    page.wait_for_timeout(300); page.screenshot(path=f'{OUT}/now.png', full_page=True)
    ctx.set_offline(True); page.reload(); page.wait_for_selector('.mission')
    assert page.get_by_text('Complete quotation').count() > 0, 'data lost after offline reload'
    for v in ['flow', 'atlas', 'assistant', 'library', 'settings']:
        page.goto(URL + '#' + v); page.wait_for_selector('.viewhead'); page.wait_for_timeout(150); page.screenshot(path=f'{OUT}/{v}.png')
    page.goto(URL + '#assistant'); page.fill('[aria-label="Message"]', 'What should I work on now?'); page.keyboard.press('Enter')
    page.wait_for_selector('.msg.assistant'); assert 'Complete quotation' in page.inner_text('.msg.assistant')
    page.fill('[aria-label="Message"]', 'Buy cement tomorrow'); page.keyboard.press('Enter')
    page.get_by_role('button', name='Approve').click(); page.wait_for_selector('text=applied')
    page.goto(URL + '#settings')
    with page.expect_download() as dl: page.get_by_role('button', name='Export backup').click()
    path = dl.value.path()
    page.set_input_files('input[type=file]', path); page.wait_for_selector('text=Restored and verified')
    page.goto(URL + '#now'); page.get_by_role('button', name='Focus').first.click(); page.clock.run_for(20000)
    page.screenshot(path=f'{OUT}/focus.png'); page.get_by_role('button', name='Complete task').click()
    page.wait_for_selector('dialog', state='detached')
    page.set_viewport_size({'width': 390, 'height': 844})
    for v in ['now', 'flow', 'atlas', 'assistant', 'library', 'settings']:
        page.goto(URL + '#' + v); page.wait_for_timeout(250)
        w = page.evaluate('document.documentElement.scrollWidth')
        if w > 390: errors.append(f'{v}: horizontal overflow {w}px on mobile')
        page.screenshot(path=f'{OUT}/m-{v}.png')
    b.close()
print('ERRORS:', errors if errors else 'none')
sys.exit(1 if errors else 0)
