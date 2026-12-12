"""End-to-end test of Jarvis v3 in a real browser: landing, signup/approval, onboarding,
dashboard (desktop + mobile), learning, audit, themes, data isolation."""
import asyncio, json, sys
from playwright.async_api import async_playwright

OUT = "/home/claude/video/v4"
URL = "http://localhost:5173"
results = []
n = 0


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        desk = await b.new_context(viewport={"width": 1280, "height": 820}, device_scale_factor=1)
        mob = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        A = await desk.new_page()
        M = await mob.new_page()
        errors = []
        for pg in (A, M):
            pg.on("pageerror", lambda e: errors.append(str(e)))

        async def shot(pg, name, title, check, full=False):
            global n
            ok = True
            try:
                if check:
                    await check()
            except Exception as e:
                ok = False
                print("FAIL", title, str(e)[:200])
            n += 1
            await pg.wait_for_timeout(300)
            path = f"{OUT}/{n:02d}_{name}.jpg"
            await pg.screenshot(path=path, type="jpeg", quality=90, full_page=full)
            results.append({"img": path, "title": title, "ok": ok, "mobile": pg is M})
            print("OK " if ok else "XX ", title)

        def see(pg, text, t=6000):
            return lambda: pg.get_by_text(text, exact=False).first.wait_for(timeout=t)

        # ---------- landing (desktop)
        await A.goto(URL)
        await A.wait_for_timeout(2600)
        await shot(A, "landing", "Landing page", see(A, "Your"), full=True)

        # ---------- admin signup -> onboarding
        await A.click("text=Sign up >> nth=0")
        await A.fill("input[autocomplete=name]", "Anas")
        await A.fill("input[type=email]", "anas@example.com")
        await A.fill("input[type=password]", "anas-strong-pass")
        await shot(A, "signup", "Signup form", None)
        await A.click("button[type=submit]")
        await shot(A, "onb1", "Onboarding 1: aap", see(A, "First, a little about you"))
        await A.click("text=Student + job")
        await A.fill("input[placeholder='e.g. Karachi']", "Karachi")
        await A.click("text=Next")
        await A.click("text=Next")
        await A.click("text=University")
        await A.click(".chip:has-text('Gym')")
        await shot(A, "onb3", "Onboarding 3: routine", see(A, "Your weekly routine"))
        await A.click("text=Next")
        await A.fill("input[placeholder='e.g. Finish my FYP on time']", "Finish FYP")
        await A.keyboard.press("Enter")
        for t in ["Django", "Python basics", "System design"]:
            await A.fill("input[placeholder='e.g. React, SQL, public speaking']", t)
            await A.keyboard.press("Enter")
        await shot(A, "onb4", "Onboarding 4: goals + learning", see(A, "System design"))
        await A.click("text=Next")
        await A.click(".swatch:has-text('Jarvis')")
        await shot(A, "onb5", "Onboarding 5: theme (Jarvis)", see(A, "Pick your theme"))
        await A.click("text=Get started")
        await shot(A, "dash_today", "Desktop dashboard: Aaj", see(A, "Get the mobile app"))

        # ---------- second user signs up (mobile) -> pending
        await M.goto(URL)
        await M.wait_for_timeout(2600)
        await shot(M, "m_landing", "Mobile landing", see(M, "Your"))
        await M.click("text=Sign up >> nth=0")
        await M.fill("input[autocomplete=name]", "Sara Ahmed")
        await M.fill("input[type=email]", "sara@example.com")
        await M.fill("input[type=password]", "sara-pass-123")
        await M.fill("input[placeholder*='Balance university']", "IELTS prep and my job")
        await M.click("button[type=submit]")
        await shot(M, "m_pending", "Signup ke baad: review mein", see(M, "under review"))
        await M.click("text=Go to login")
        await M.fill("input[type=email]", "sara@example.com")
        await M.fill("input[type=password]", "sara-pass-123")
        await M.click("button[type=submit]")
        await shot(M, "m_blocked", "Approve se pehle login band", see(M, "under review"))

        # ---------- admin sees request and approves
        await A.reload()
        await shot(A, "admin_banner", "Admin ko naye user ka banner", see(A, "waiting for approval", 8000))
        await A.click("text=Review")
        await shot(A, "admin_users", "Admin: Users screen", see(A, "IELTS prep"))
        await A.click(".prop button:has-text('Approve')")
        await shot(A, "admin_allowed", "Sara ko allow kiya", see(A, "approved"))

        # ---------- Sara logs in on mobile, onboards fast
        await M.click("button[type=submit]")
        await shot(M, "m_onb", "Sara: onboarding", see(M, "First, a little about you"))
        await M.click("text=Next"); await M.click("text=Next")
        await M.click("text=Office")
        await M.click("text=Next")
        await M.fill("input[placeholder='e.g. React, SQL, public speaking']", "IELTS speaking")
        await M.keyboard.press("Enter")
        await M.click("text=Next")
        await M.click(".swatch:has-text('Cyber')")
        await M.click("text=Get started")
        await shot(M, "m_today", "Sara: Aaj (Cyber theme)", see(M, "Today's steps"))

        # ---------- work cards (mobile)
        await M.wait_for_timeout(1500)
        await M.click("nav >> text=Work")
        await shot(M, "m_learning", "Work cards", see(M, "IELTS speaking"))
        await M.click(".lc >> nth=0")
        await shot(M, "m_roadmap", "Card ka roadmap", see(M, "Suggest again"))
        await M.locator(".road .check").nth(0).click()
        await M.wait_for_timeout(600)
        await M.locator(".road .check").nth(1).click()
        await M.wait_for_timeout(800)
        await shot(M, "m_roadmap_done", "2 steps done, 'Aaj' agle step par", see(M, "2 done"))
        await M.click("[aria-label=Close]")
        await M.click("text=Learn something")
        await M.fill(".sheet input[placeholder*='React hooks']", "Excel formulas")
        await M.click(".sheet-actions .btn.primary")
        await M.wait_for_timeout(1800)
        await M.click("[aria-label=Close]")
        await M.click("text=Order them")
        await shot(M, "m_arranged", "Tarteeb lagi", see(M, "Ordered by level"))

        # ---------- isolation check: Sara must not see Anas's routine/cards
        await M.click("nav >> text=Routine")
        await M.click("text=Mon")
        iso_ok = await M.get_by_text("University").count() == 0
        await shot(M, "m_routine", "Sara ki routine (Anas ki nahi)", None)
        results[-1]["ok"] = iso_ok
        print("isolation:", iso_ok)

        # ---------- audit (desktop admin): add tasks for today first
        await A.click(".side >> text=Today")
        await A.click(".side >> text=Talk to Jarvis")
        await A.fill("textarea", "aaj raat 8 baje ammi ko call")
        await A.keyboard.press("Enter")
        await A.locator(".prop >> text=Yes, do it").last.click()
        await A.wait_for_timeout(700)
        await A.click("[aria-label=Close]")
        await A.click(".side >> text=Audit")
        await shot(A, "audit", "Raat ka audit", see(A, "Tomorrow's top priority"))
        segs = A.locator(".au-item")
        cnt = await segs.count()
        choices = ["Done", "Partly", "Tomorrow", "Missed"]
        for i in range(cnt):
            await segs.nth(i).locator(f"button:has-text('{choices[i % 4]}')").click()
        await A.fill("textarea", "Django ke models aur migrations samjhe")
        await A.fill("input[placeholder='e.g. Send the proposal to the client']", "Write FYP chapter 2")
        await A.click(".moods >> text=4")
        await A.click("text=Save audit")
        await A.wait_for_timeout(1200)
        await shot(A, "audit_done", "Audit ka score + streak", see(A, "today's score"))

        # ---------- learning desktop + themes
        await A.click(".side >> text=Work")
        await shot(A, "dash_learning", "Desktop: Work (Jarvis theme)", see(A, "Python basics"))
        await A.click(".side >> text=Settings")
        for t in ["Ultron", "Techy", "Daylight", "Sage"]:
            await A.click(".set-row:has-text('Theme')")
            await A.click(f".swatch:has-text('{t}')")
            await A.wait_for_timeout(400)
            await A.click(".side >> text=Today")
            await shot(A, f"theme_{t.lower()}", f"Theme: {t}", None)
            await A.click(".side >> text=Settings")
        await A.click(".set-row:has-text('Android app')")
        await shot(A, "settings", "Settings", see(A, "Download the Android app"), full=True)

        # theme persists after reload
        await A.reload()
        theme = await A.evaluate("document.documentElement.dataset.theme")
        results.append({"img": None, "title": "Theme reload ke baad yaad", "ok": theme == "sage", "mobile": False})
        print("theme persisted:", theme)
        print("PAGE ERRORS:", errors)
        json.dump({"results": results, "errors": errors}, open(f"{OUT}/results.json", "w"), indent=1)
        await b.close()


asyncio.run(main())
