"""Exercise the Android client bundle in Chromium with a fake native bridge.
This checks the client contract, not the OS, SQLite or Keystore.
"""
import json
import mimetypes
import pathlib
from playwright.sync_api import sync_playwright

assets=pathlib.Path("android/app/src/main/assets/public")
def serve(route):
    path=route.request.url.removeprefix("https://localhost/") or "index.html"
    if "/" in path or not (assets/path).is_file():
        return route.abort()
    route.fulfill(path=assets/path,content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/chromium",args=["--disable-gpu","--no-sandbox"])
    p=b.new_page(viewport={"width":360,"height":800})
    errors=[]
    p.on("pageerror",lambda err:errors.append(str(err)))
    p.route("**/*",serve)
    p.add_init_script("""
        Object.defineProperty(navigator,"onLine",{get:()=>false});
        window.Capacitor={isNativePlatform:()=>true,Plugins:{
          App:{addListener(){}},Haptics:{impact(){}},
          Vault:{
            read:async({slot}={})=>({value:localStorage.getItem('test-'+slot)}),
            save:async({value,slot})=>localStorage.setItem('test-'+slot,value),
            inbox:async()=>({items:[],apps:[]}),quickAdd:async()=>({add:false}),
            unlock:async()=>{if(!localStorage.getItem("grant"))throw Error("denied")}
          },
          CapacitorHttp:{request:async()=>{throw Error('offline')}}
        }};
    """)
    p.set_default_timeout(120000)
    p.goto("https://localhost/")
    p.wait_for_selector("#skip-setup")
    assert not p.is_visible("#login-form")
    assert not p.is_visible(".install")
    p.click("#continue-setup")
    p.fill('[name=nickname]',"Offline")
    p.click("#continue-setup")
    p.click("#continue-setup")
    p.fill('#first-steps [name=opening]',"800")
    p.click("#continue-setup")
    p.fill('#first-steps [name=budget]',"400")
    p.click("#continue-setup")
    p.fill('#first-steps [name=goal]',"Laptop")
    p.fill('#first-steps [name=target]',"1500")
    p.click("#continue-setup")
    p.wait_for_selector('#dashboard-title:has-text("Offline")')
    p.click("#add-mobile")
    p.fill("#transaction-amount","50")
    p.fill("#transaction-title","Groceries")
    p.click("#save-transaction")
    p.wait_for_selector('#recent-transactions [data-edit]')
    p.evaluate('localStorage.setItem("lock","on")')
    p.reload()
    p.wait_for_selector("#unlock")
    assert not p.is_visible("#app-shell")
    p.evaluate('localStorage.setItem("grant","yes")')
    p.click("#unlock")
    p.wait_for_selector("#recent-transactions [data-edit]")
    assert not p.is_visible("#onboarding")
    assert "750" in p.inner_text("#total-balance")
    assert "Laptop" in p.inner_text("#upcoming")
    assert "400" in p.inner_text("#budget-total")
    assert not errors,errors
    print("Bundled offline startup, optional setup, transaction, lock denial and restoration passed")
    b.close()
