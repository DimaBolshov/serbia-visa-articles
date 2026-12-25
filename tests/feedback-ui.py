"""Optional real Chromium smoke test; run after building dist.
No remote requests or production writes: all browser requests are intercepted.
Requires Playwright for Python + installed Chromium (CHROMIUM_PATH optional).
"""
import json, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
built = Path(os.environ.get("FEEDBACK_TEST_DIST", root / "dist"))
article = next((built / "articles").glob("italy-*.html"))
origin = "https://visa-rus-serbia.pages.dev"
feedback, views = [], []
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"), args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 360, "height": 640}, is_mobile=True, has_touch=True)
    def serve(route):
        url=route.request.url
        if "/api/feedback" in url:
            feedback.append(route.request.post_data_json)
            route.fulfill(status=202, content_type="application/json", body='{"ok":true}')
        elif "/api/pageview" in url:
            views.append(route.request.post_data_json)
            route.fulfill(status=204, body="")
        elif "/assets/app.js" in url:
            route.fulfill(status=200, content_type="application/javascript", body=(root/"site/app.js").read_text())
        elif "/assets/style.css" in url:
            route.fulfill(status=200, content_type="text/css", body=(root/"site/style.css").read_text())
        elif "/articles/" in url:
            route.fulfill(status=200, content_type="text/html", body=article.read_text())
        elif url.startswith(origin+"/"):
            route.fulfill(status=200, content_type="text/html", body=(built/"index.html").read_text())
        else:
            route.abort()
    page.route("**/*",serve)
    page.goto(origin+"/articles/"+article.name+"?ignore=secret#visa-business")
    page.wait_for_function("document.documentElement.dataset.pageviewSent === 'true'")
    page.wait_for_timeout(200)
    assert views == [{"path":"/articles/"+article.name}],views
    trigger=page.get_by_role("button",name="Сообщить об ошибке")
    trigger.click()
    dlg=page.get_by_role("dialog",name="Сообщить об ошибке")
    assert dlg.is_visible()
    box=dlg.bounding_box()
    assert box["width"]<=360 and box["height"]<=640,box
    assert page.evaluate("document.activeElement.id")=="feedback-type"
    page.keyboard.press("Escape")
    assert not dlg.is_visible()
    assert trigger.evaluate("(el)=>document.activeElement===el")
    trigger.click()
    dlg.get_by_label("Что нужно исправить?").select_option("outdated")
    dlg.get_by_label("Что не так и как исправить?").fill("Тест, обновить официальный источник.")
    dlg.get_by_label("Ссылка на официальный источник").fill("https://example.org/")
    dlg.get_by_role("checkbox").check()
    dlg.get_by_role("button",name="Отправить сообщение").click()
    page.get_by_text("Спасибо! Сообщение отправлено на ручную проверку.").wait_for()
    assert len(feedback)==1,feedback
    data=feedback[0]
    assert data["path"]=="/articles/"+article.name and data["hash"]=="visa-business" and data["category"]=="business",data
    assert data["consent"] is True and data["source"]=="https://example.org/" and "secret" not in json.dumps(data)
    dlg.get_by_role("button",name="Закрыть форму").click()
    page.locator("[data-category='tourism']").click()
    page.wait_for_timeout(200)
    assert len(views)==1,views
    page.goto(origin+"/")
    assert trigger.is_visible()
    trigger.click()
    assert page.get_by_role("dialog").is_visible()
    browser.close()
print("PASS: mobile dialog, focus, escape, submit context, private payload, once-per-load views, home trigger")
