import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright
URL = "http://localhost:5173"; OUT = "video/v6"; API = "http://localhost:8000"

def call(path, body=None, token=None, method=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None,
                                 method=method or ("POST" if body is not None else "GET"),
                                 headers={"content-type": "application/json", **({"authorization": f"Bearer {token}"} if token else {})})
    return json.load(urllib.request.urlopen(req))

async def main():
    tok = call("/api/auth/signup", {"email": "anas@example.com", "password": "password123", "name": "Anas"})["token"]
    call("/api/onboarding", {"name": "Anas", "wake_time": "06:00", "sleep_time": "23:59", "learning": ["React"],
                             "blocks": [{"days": ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"], "title": "Office", "start": "09:00", "end": "13:00", "category": "work"}]}, tok)
    res, errors = [], []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        M = await b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        M.on("pageerror", lambda e: errors.append(str(e)))
        await M.goto(URL); await M.evaluate(f"localStorage.setItem('{sys.argv[1]}', '{tok}')"); await M.reload()
        await M.wait_for_timeout(2500)
        n = 0
        async def step(name, ok, full=False):
            nonlocal n; n += 1
            await M.screenshot(path=f"{OUT}/{n:02d}_{name}.jpg", type="jpeg", quality=88, full_page=full)
            res.append((name, ok)); print("OK " if ok else "XX ", name)

        # add a task: needs time and length
        await M.click("[aria-label='Add a task']")
        await M.fill(".sheet input[placeholder*='React course']", "Call Ammi")
        await M.fill(".sheet input[aria-label=Time]", "23:30")
        disabled = await M.is_disabled(".sheet-actions .btn.primary")
        await step("task_sheet_needs_length", disabled and await M.is_visible("text=Add how long it takes to save."))
        await M.click(".sheet .chip:has-text('45 min')")
        await step("task_sheet_ready", not await M.is_disabled(".sheet-actions .btn.primary"))
        await M.click(".sheet-actions .btn.primary"); await M.wait_for_timeout(1200)
        await step("task_in_timeline", await M.is_visible(".blk:has-text('Call Ammi') >> text=45 min"))
        # tick, it stays; untick
        await M.click(".blk:has-text('Call Ammi') .check"); await M.wait_for_timeout(1200)
        on = await M.locator(".blk.done:has-text('Call Ammi') .check.on").count()
        await step("ticked_stays", on == 1)
        await M.click(".blk:has-text('Call Ammi') .check"); await M.wait_for_timeout(1200)
        await step("unticked", await M.locator(".blk.done:has-text('Call Ammi')").count() == 0)
        # learning step tick stays and can be undone
        before = await M.locator(".today-learn").count()
        await M.click(".today-learn .check"); await M.wait_for_timeout(1400)
        await step("learning_ticked_stays", await M.locator(".today-learn.done").count() == 1
                   and await M.locator(".today-learn").count() == before)
        await M.click(".today-learn.done .check"); await M.wait_for_timeout(1400)
        await step("learning_unticked", await M.locator(".today-learn.done").count() == 0)
        # edit length
        await M.click(".blk:has-text('Call Ammi') .body")
        await M.click(".sheet .chip:has-text('1 hour')")
        await M.click(".sheet-actions .btn.primary"); await M.wait_for_timeout(1200)
        await step("edited_length", await M.is_visible(".blk:has-text('Call Ammi') >> text=1 hour"))
        # settings list + AI section
        await M.click("nav >> text=Me"); await M.wait_for_timeout(800)
        await step("settings_list", await M.is_visible("text=Off: add your Groq key"), full=True)
        await M.click(".set-row:has-text('Voice and AI')"); await M.wait_for_timeout(400)
        await step("settings_ai", await M.is_visible("text=console.groq.com/keys"))
        await M.click(".set-back")
        await M.click(".set-row:has-text('Reminders')"); await M.wait_for_timeout(400)
        await step("settings_reminders", await M.is_visible("text=Save reminders"), full=True)
        # mic without a key -> key card instead of a dead end
        await M.click(".mic-fab"); await M.wait_for_timeout(800)
        await step("talk_key_card", await M.is_visible("text=Turn on voice"))
        await M.click("[aria-label=Close]")
        D = await b.new_page(viewport={"width": 1280, "height": 820})
        D.on("pageerror", lambda e: errors.append(str(e)))
        await D.goto(URL); await D.evaluate(f"localStorage.setItem('{sys.argv[1]}', '{tok}')"); await D.reload(); await D.wait_for_timeout(2000)
        await D.click(".side >> text=Settings"); await D.click(".set-row:has-text('Reminders')"); await D.wait_for_timeout(500)
        await D.screenshot(path=f"{OUT}/99_desktop_settings.jpg", type="jpeg", quality=88)
        await D.click(".side >> text=Today"); await D.wait_for_timeout(800)
        await D.click(".blk:has-text('Call Ammi') .body"); await D.wait_for_timeout(500)
        await D.screenshot(path=f"{OUT}/98_desktop_edit.jpg", type="jpeg", quality=88)
        print("PAGE ERRORS:", errors); print("passed", sum(ok for _, ok in res), "/", len(res))
        await b.close()
asyncio.run(main())
