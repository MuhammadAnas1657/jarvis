import asyncio, json, sys, urllib.request
from datetime import date, timedelta
from playwright.async_api import async_playwright
URL = "http://localhost:5173"; OUT = "video/v7"; API = "http://localhost:8000"
TODAY = date.today()

def call(path, body=None, token=None, method=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None,
                                 method=method or ("POST" if body is not None else "GET"),
                                 headers={"content-type": "application/json", **({"authorization": f"Bearer {token}"} if token else {})})
    return json.load(urllib.request.urlopen(req))

async def main():
    tok = call("/api/auth/signup", {"email": "anas@example.com", "password": "password123", "name": "Anas"})["token"]
    call("/api/onboarding", {"name": "Anas", "wake_time": "06:00", "sleep_time": "23:59", "learning": [],
                             "blocks": [{"days": ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],
                                         "title": "Office", "start": "09:00", "end": "17:00", "category": "office", "place": "office"}]}, tok)
    res, errors = [], []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        M = await b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        M.on("pageerror", lambda e: errors.append(str(e)))
        await M.goto(URL); await M.evaluate(f"localStorage.setItem('jarvis.session', '{tok}')"); await M.reload()
        await M.wait_for_timeout(2500)
        n = 0
        async def step(name, ok, full=False):
            nonlocal n; n += 1
            await M.screenshot(path=f"{OUT}/{n:02d}_{name}.jpg", type="jpeg", quality=88, full_page=full)
            res.append((name, ok)); print("OK " if ok else "XX ", name)

        # --- a topic: my own sub-topics + Jarvis's suggestions, with estimates and days
        await M.click("nav >> text=Work"); await M.wait_for_timeout(900)
        await M.click("text=New project"); await M.wait_for_timeout(500)
        await M.fill(".sheet input[placeholder*='Client dashboard']", "Thesis")
        await M.fill(".sheet textarea", "Read the Chapter 3 papers\nWrite the method section")
        await step("work_new_project", await M.is_visible("text=Suggest the steps"))
        await M.click("text=Suggest the steps"); await M.wait_for_timeout(1500)
        mine = await M.locator(".sug .road li", has_text="Read the Chapter 3 papers").count()
        sugg = await M.locator(".sug .step-meta", has_text="suggested").count()
        await step("work_suggested_steps", mine == 1 and sugg >= 1)
        await M.click(".sheet-actions .btn.primary"); await M.wait_for_timeout(2000)
        days = await M.locator(".road .step-meta").count()
        await step("work_roadmap_days", days >= 4 and await M.is_visible(".road .step-meta >> text=Today"), full=True)
        await M.click("[aria-label=Close]"); await M.wait_for_timeout(600)

        # --- steps land on Today
        await M.click("nav >> text=Today"); await M.wait_for_timeout(1200)
        await step("today_steps", await M.is_visible("h2:has-text(\"Today's steps\")"), full=True)

        # --- deadline is not the work day
        await M.click("[aria-label='Add a task']"); await M.wait_for_timeout(400)
        await M.fill(".sheet input[placeholder*='React course']", "Assignment")
        await M.fill(".sheet input[aria-label=Time]", "17:00")
        await M.click(".sheet .chip:has-text('1 hour')")
        await M.fill(".sheet input[aria-label=Deadline]", (TODAY + timedelta(days=5)).isoformat())
        await M.click(".sheet .chip:has-text('At the office')")
        await step("task_deadline", await M.is_visible("text=every day after until it's ticked"))
        await M.click(".sheet-actions .btn.primary"); await M.wait_for_timeout(1500)
        await step("task_with_deadline_on_day", await M.is_visible(".blk:has-text('Assignment') .dl-tag"))

        # --- office task shows inside the office block
        await M.click("[aria-label='Add a task']"); await M.wait_for_timeout(400)
        await M.fill(".sheet input[placeholder*='React course']", "Send the invoice")
        await M.click(".sheet .switch.small input")
        await M.click(".sheet .chip:has-text('45 min')")
        await M.click(".sheet .chip:has-text('At the office')")
        await M.click(".sheet-actions .btn.primary"); await M.wait_for_timeout(1500)
        await step("office_task_in_block", await M.is_visible(".blk:has-text('Office') .here-list >> text=Send the invoice"), full=True)

        # --- backlog
        await M.click("nav >> text=Work"); await M.wait_for_timeout(800)
        await M.click("text=Learn something"); await M.wait_for_timeout(500)
        await M.fill(".sheet input[placeholder*='React hooks']", "Rust")
        await M.click(".sheet .switch input")
        await M.click(".sheet-actions .btn.primary"); await M.wait_for_timeout(1800)
        await step("backlog_card", await M.is_visible("text=Saved for later — no days yet"))
        await M.click("[aria-label=Close]"); await M.wait_for_timeout(500)
        await M.click("nav >> text=Today"); await M.wait_for_timeout(1200)
        await step("today_backlog", await M.is_visible("h2:has-text('Saved for later')"), full=True)
        await M.click(".list li:has-text('Rust') .chip"); await M.wait_for_timeout(1000)
        await M.click(".lc:has-text('Rust')"); await M.wait_for_timeout(600)
        await M.click("text=Put it on my days"); await M.wait_for_timeout(1800)
        await step("backlog_scheduled", not await M.is_visible("text=Saved for later — no days yet"))

        D = await b.new_page(viewport={"width": 1280, "height": 900})
        D.on("pageerror", lambda e: errors.append(str(e)))
        await D.goto(URL); await D.evaluate(f"localStorage.setItem('jarvis.session', '{tok}')"); await D.reload(); await D.wait_for_timeout(2200)
        await D.screenshot(path=f"{OUT}/90_desktop_today.jpg", type="jpeg", quality=88)
        await D.click(".side >> text=Work"); await D.wait_for_timeout(1000)
        await D.screenshot(path=f"{OUT}/91_desktop_work.jpg", type="jpeg", quality=88)
        print("PAGE ERRORS:", errors); print("passed", sum(ok for _, ok in res), "/", len(res))
        await b.close()
asyncio.run(main())
